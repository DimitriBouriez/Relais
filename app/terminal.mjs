import pty from 'node-pty'
import headless from '@xterm/headless'
import serialize from '@xterm/addon-serialize'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { isDeepStrictEqual } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { storeImages } from './images.mjs'

export const KEYS=Object.freeze({
  shiftLeft:'\x1b[1;2D', shiftRight:'\x1b[1;2C', shiftTab:'\x1b[Z',
  shiftEnter:'\x1b[13;2u', left:'\x1b[D', right:'\x1b[C', up:'\x1b[A', down:'\x1b[B',
  tab:'\t', enter:'\r', escape:'\x1b', space:' ', backspace:'\x7f', interrupt:'\x03',
  home:'\x1b[H',end:'\x1b[F',pageUp:'\x1b[5~',pageDown:'\x1b[6~',variant:'\x14'
})
const strip=t=>t.replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F]/g,'')
export const promptHint=(screen,tool)=> {
  if(tool==='cc'){
    // Sur un écran très court, seul le choix courant reste visible avec le dossier en bas.
    const compact=/\n\s*Trusting:[^\n]+$/i
    const menu=screen.trimEnd().replace(compact,'').toLowerCase().replace(/\s+/g,'')
    if(/enterto(?:confirm|select)(?:[·\u2022|]?esctocancel)?$/.test(menu)){
      const yes=menu.includes('yes,itrustthisfolder'),no=menu.includes('no,exit')
      if(yes&&no||compact.test(screen.trimEnd())&&(yes||no))return {waiting:true,attention:false,trust:true}
    }
  }
  const attention=/(?:shift|maj)\s*(?:\+|[- ])?\s*(?:←|left|gauche)|(?:←|left)\s*\+\s*shift/i.test(screen)
  const waiting=attention||/requires (?:your )?(?:attention|approval)|awaiting (?:user|approval|input)|waiting for (?:you|input)|question \d+ (?:of|sur)|\b(?:1|2)\/\d+ questions?|do you (?:trust|want to (?:allow|proceed))|yes,\s*(?:proceed|allow)|press enter to (?:confirm|continue|select)|(?:esc|échapp?) (?:to |pour )?(?:cancel|annuler).*enter|(?:enter|entrée) (?:to |pour )?(?:select|valider|confirmer)|press [1-9] to|allow once|confirm approval|autoriser (?:cette|la)|en attente de (?:réponse|validation)/i.test(screen)
  const hint={waiting,attention}
  if(!tool)return hint
  // Le pied du terminal reste affiché pendant les appels longs, même en silence.
  // Ne jamais prendre un simple rafraîchissement de l'écran pour une tâche.
  const footer=screen.split('\n').slice(-14)
  const stop=/(?:^|\s{2,}|[·\u2022│(⏹\[]\s*)(?:esc(?:ape)?|échap|ctrl\s*\+\s*c|\^c)\]?\s+(?:again\s+)?(?:(?:to|pour)\s+)?(?:interrupt|stop|interrompre|arrêter)\b/i
  const spinner=/^\s*(?:[│┃]\s*)*(?:[✻✳✽✶✢✦✧⏺·\u2022\u2801-\u28ff]\s*)?(?:thinking|reasoning|working|generating|réflexion|traitement|exécution)(?:\.{3}|…|\s+\()/i
  const progress=footer.findLast(s=>spinner.test(s)||tool==='cc'&&/^\s*[✻✳✽✶✢·]\s+\S.{0,48}…/.test(s))
  const control=footer.findLast(s=>stop.test(s)||tool==='opencode'&&/^\s*[⬝■□▪▫◼◻\u2800-\u28ff\s]*esc\s+(?:again\s+)?(?:to\s+)?interrupt\b/i.test(s))
  const persistent=tool==='codex'&&footer.slice(-3).join('\n').match(/∞\s*Persistent\s*\([\dhms ]+\)/i)?.[0]
  if(!control&&!progress&&!persistent)return hint
  const duration=/\b(?:(\d+)\s*h\s*)?(?:(\d+)\s*m(?:in)?\s*)?(\d+)\s*s\b/i
  const clock=control?.match(duration)||progress?.match(duration)||persistent&&persistent.match(duration)
  const seconds=clock?Number(clock[1]||0)*3600+Number(clock[2]||0)*60+Number(clock[3]):null
  if(seconds!==null&&Number.isSafeInteger(seconds)&&seconds<31536000)hint.seconds=seconds
  hint.work=/\b(thinking|reasoning|réflexion)\b/i.test(progress||control)?'thinking':'working'
  return hint
}

export class Term extends EventEmitter {
  constructor({launch,options,env,id,title,source,previous}) {
    super()
    this.key=randomUUID()
    this.options=options
    this.id=id||'draft:'+this.key
    this.ref=launch.native?options.tool+':'+launch.native:null
    if(this.ref)this.id=this.ref
    this.title=title
    this.source=source
    this.previous=previous
    this.started=this.changed=Date.now()
    this.state='starting'
    this.dead=false
    this.clients=new Set()
    this.screen=''
    if(launch.dsh){
      this.proc=this.dsh=launch.dsh
      const update=()=>{
        if(this.dead)return
        this.changed=Date.now()
        this.screen=this.dsh.screen
        this.state=this.dsh.info().state
        this.status()
      }
      this.dsh.on('change',update)
      this.dsh.once('exit',result=>this.finish(result))
      update()
      return
    }
    this.buffer=new headless.Terminal({allowProposedApi:true,cols:110,rows:30,scrollback:1200,
      logLevel:'off',allowWindowManipulation:false})
    this.serializer=new serialize.SerializeAddon()
    this.buffer.loadAddon(this.serializer)
    this.buffer.parser.registerOscHandler(8,()=>{this.hasOscLinks=true;return false})
    // Le sérialiseur conserve le suivi de la souris, mais oublie son encodage.
    // Observer les séquences du PTY, même quand elles arrivent en plusieurs morceaux.
    this.mouseMode=''
    for(const final of ['h','l']){
      this.buffer.parser.registerCsiHandler({prefix:'?',final},params=>{
        for(const code of params)if(code===1006||code===1016)this.mouseMode=final==='h'?'\x1b[?'+code+'h':''
        return false
      })
    }
    this.buffer.parser.registerEscHandler({final:'c'},()=>{this.mouseMode='';return false})
    this.proc=pty.spawn(launch.exe,launch.args,{
      name:'xterm-256color',cols:this.buffer.cols,rows:this.buffer.rows,cwd:options.folder,
      env:{...env,PWD:options.folder},encoding:'utf8',handleFlowControl:false
    })
    // Le terminal existe même si tous les navigateurs sont fermés.
    this.buffer.onData(data=>{if(!this.dead&&!this.owner)this.proc.write(data)})
    this.proc.onData(data=>{
      if(this.dead)return
      this.lastOutput=Date.now()
      this.buffer.write(data,()=>{
        if(this.dead)return
        for(const client of this.clients)if(client.raw)this.send(client,{event:'data',value:data})
        if(!this.sampleTimer)this.sampleTimer=setTimeout(()=>this.inspect(),140)
      })
    })
    this.proc.onExit(result=>this.finish(result))
  }
  finish({exitCode,signal}){
    this.dead=true
    this.exitCode=exitCode
    this.signal=signal
    clearTimeout(this.sampleTimer)
    clearTimeout(this.idleTimer)
    clearTimeout(this.stopTimer)
    clearTimeout(this.questionTimer)
    this.broadcast({event:'exit',exitCode,signal,trust:this.trust})
    for(const client of this.clients)client.close(1000,'Terminé')
    this.buffer?.dispose()
    this.emit('end')
  }
  info(){
    return {key:this.key,id:this.ref||this.id,initial:this.id,...this.options,title:this.title,started:this.started,
      access:this.options.full?'full':this.options.dshMode==='read-only'?'read':this.options.access||'normal',
      direct:!!this.owner,hasInput:!!this.hasInput,question:this.question??null,
      at:this.changed,state:this.state,attention:this.attention,trust:this.trust,source:this.source,linked:!!this.ref,
      work:this.work??null,since:this.since??null,...this.dsh?.info()}
  }
  inspect() {
    clearTimeout(this.sampleTimer)
    this.sampleTimer=null
    if(this.dead)return
    const b=this.buffer.buffer.active
    const lines=[]
    for(let i=0;i<this.buffer.rows;i++)lines.push(b.getLine(b.baseY+i)?.translateToString(true)||'')
    const visible=lines.join('\n').trimEnd()
    if(visible===this.screen){
      // OSC 8 destinations can change or disappear without changing a label.
      // Refresh those links without restarting the terminal's activity timer.
      if(this.hasOscLinks)for(const client of this.clients){
        if(!client.readLinks)continue
        const links=client.readLinks(0)
        if(!isDeepStrictEqual(links,client.lastLinks))
          this.send(client,{event:'screen',lines:visible,live:this.info(),links})
      }
      return
    }
    this.screen=visible
    this.changed=Date.now()
    const {attention,waiting,work,seconds,trust}=promptHint(visible.split('\n').slice(-18).join('\n'),this.options.tool)
    this.attention=attention
    this.trust=!!trust
    // Une mise en page intermédiaire peut masquer la ligne pendant une fraction de seconde.
    if(!work&&!waiting&&this.work){
      if(!this.idleTimer)this.idleTimer=setTimeout(()=>{
        this.idleTimer=null
        if(this.dead)return
        this.work=this.since=undefined
        this.state='idle'
        this.status()
      },750)
      this.state='working'
      this.status()
      return
    }
    this.work=work
    if(work){
      // Garder le compteur de l'outil au changement de fil ou après reconnexion.
      const start=this.changed-(seconds??0)*1000
      if(!this.since||seconds!=null&&Math.abs(start-this.since)>1500)this.since=start
    }else this.since=undefined
    this.state=waiting?'waiting':work?'working':'active'
    clearTimeout(this.idleTimer)
    this.idleTimer=null
    if(!waiting&&!work)this.idleTimer=setTimeout(()=>{
      if(!this.dead){this.state='idle';this.status()}
    },2300)
    this.status()
  }
  status(){
    // DSH can immediately replace one pending approval with the next.
    const pending=this.state==='waiting'?(this.dsh?.info().dsh.request||true):null
    if(this.pending!==pending){
      this.pending=pending
      this.question=pending?randomUUID():undefined
      clearTimeout(this.questionTimer)
      if(pending)this.questionTimer=setTimeout(()=>{
        if(!this.closing&&!this.dead&&this.state==='waiting')this.emit('question')
      },1400).unref()
    }
    this.broadcast({event:'screen',lines:this.screen,live:this.info()})
    this.emit('change')
  }
  send(client,obj){
    if(client.readyState!==1)return
    if(client.bufferedAmount>4*1024*1024){client.close(1013,'Reconnexion nécessaire');return}
    if(obj.event==='screen'&&client.readLinks){
      client.lastLinks=obj.links??client.readLinks(0)
      obj={...obj,links:client.lastLinks}
    }
    client.send(JSON.stringify(obj))
  }
  broadcast(obj){for(const client of this.clients)this.send(client,obj)}
  subscribe(client){
    this.clients.add(client)
    this.send(client,{event:'screen',lines:this.screen,live:this.info()})
    client.on('close',()=>{this.clients.delete(client);this.release(client)})
  }
  release(client){
    client.raw=false
    if(this.owner!==client)return
    this.owner=null
    if(!this.dead)this.status()
  }
  view(client,raw,cols,rows,automatic=false){
    if(this.dsh)return
    if(!raw)return this.release(client)
    if(this.owner&&this.owner!==client) {
      // Seul un clic explicite peut déplacer le terminal d'un écran à l'autre.
      if(automatic)return this.send(client,{event:'detached'})
      this.owner.raw=false
      this.send(this.owner,{event:'detached'})
    }
    this.owner=client
    this.resize(client,cols,rows)
    client.raw=true
    // Only the current viewer gets this ID. Never put it in shared terminal state.
    client.viewId=randomUUID()
    this.send(client,{event:'replay',viewId:client.viewId,value:this.serializer.serialize({scrollback:500})+this.mouseMode,cols:this.buffer.cols,rows:this.buffer.rows})
    this.status()
  }
  resize(client,cols,rows){
    if(this.owner!==client||!Number.isInteger(cols)||!Number.isInteger(rows))return
    const c=Math.min(300,Math.max(28,cols)), r=Math.min(120,Math.max(8,rows))
    if(this.buffer.cols===c&&this.buffer.rows===r)return
    this.buffer.resize(c,r)
    this.proc.resize(c,r)
  }
  input(data,mouse=false){
    if(this.dsh)return
    if(!this.dead&&!this.closing&&typeof data==='string'&&data.length<=150000){
      // L'ancien protocole de souris code chaque coordonnée sur un seul octet.
      if(mouse&&!/^\x1b\[M[\x20-\xff][\x21-\xff]{2}$/.test(data))return
      // Remember possible unsent text after the idle timer expires, without storing it.
      if(data==='\r'||data==='\x03'||data==='\x15')this.hasInput=false
      else if(!mouse&&(data.startsWith('\x1b[200~')||/^[^\x00-\x1f\x7f]/.test(data)))this.hasInput=true
      if(data!=='\x1b[I'&&data!=='\x1b[O')this.lastInput=Date.now()
      this.proc.write(mouse?Buffer.from(data,'latin1'):data)
    }
  }
  keypress(key){
    if(!Object.hasOwn(KEYS,key))throw Error('Touche non reconnue.')
    if(this.dsh){
      if(key==='interrupt'||key==='escape')this.dsh.cancel()
      return
    }
    const arrow=['up','down','right','left'].includes(key)
    this.input(arrow&&this.buffer.modes.applicationCursorKeysMode?KEYS[key].replace('[','O'):KEYS[key])
  }
  checkReady(){
    if(this.dead||this.closing)throw Error('Le terminal est fermé.')
    // The browser can already show a fresh prompt before the next screen sample.
    if(this.sampleTimer)this.inspect()
    if(this.trust)throw Error('Réponds d’abord à la question affichée.')
  }
  checkMessage(input,attached=false) {
    this.checkReady()
    if(this.submitting)throw Error('Un message est déjà en cours de saisie.')
    if(typeof input!=='string'||input.length>120000)throw Error('Le texte dépasse 120 000 caractères.')
    const text=strip(input.replace(/\r\n?/g,'\n'))
    if(!text.trim()&&!attached)throw Error('Texte vide.')
    if(this.dsh)return {text}
    const paste=this.buffer.modes.bracketedPasteMode
    if(attached&&this.state==='waiting')throw Error('Réponds à la question du terminal avant d’envoyer les images.')
    if(attached&&!paste)throw Error('Le terminal n’est pas encore prêt à recevoir une image.')
    if(!paste&&text.includes('\n'))throw Error('Le terminal ne reçoit pas encore de texte multiligne. Ouvre son panneau et vérifie l’étape en attente.')
    if(!this.screen)throw Error('Le terminal démarre. Ton texte a été conservé.')
    return {text,paste}
  }
  message(input,enter=true,attached=false) {
    const {text,paste}=this.checkMessage(input,attached)
    if(this.dsh){
      if(!enter)throw Error('Envoi DSH non confirmé.')
      return this.dsh.prompt(text)
    }
    const command=!attached&&/^\/[a-z][\w-]*(?:[ \t][^\n]*)?$/i.test(text)
    if(text.trim())this.input(paste&&!command?'\x1b[200~'+(attached?' ':'')+text+'\x1b[201~':text)
    if(!this.ref&&!this.first&&enter&&!command) {
      this.first=((attached&&this.options.tool==='codex'?'[Image jointe] ':'')+text).replace(/\s+/g,' ').trim()||'[Image jointe]'
      if(!this.title)this.title=this.first.slice(0,70)
    }
    if(enter)return this.submit(text)
  }
  async submit(text){
    // Une confirmation peut apparaître entre le collage et la touche Entrée.
    this.submitting=true
    try{
      await delay(Math.min(520,115+Math.ceil(text.length/240)))
      this.checkReady()
      this.input('\r')
    }finally{this.submitting=false}
  }
  async attachImages(input,files,cfg,enter=true) {
    const {text}=this.checkMessage(input,true)
    if(this.dsh){
      if(!enter)throw Error('Envoi DSH non confirmé.')
      return this.dsh.prompt(text,files)
    }
    if(this.inserting)throw Error('Un envoi est déjà en cours.')
    this.inserting=true
    try{
      const paths=storeImages(this,files,cfg)
      const marks=()=>this.screen.match(/\[image\s*#?\d+\]|📎\s*\d+/gi)?.join('|')||''
      for(const file of paths){
        const before=marks()
        this.input('\x1b[200~'+file+'\x1b[201~')
        // Attendre l'accusé visuel de l'outil avant le texte et surtout avant Entrée.
        const end=Date.now()+4500
        while(!this.dead&&!this.closing&&marks()===before&&Date.now()<end)await delay(60)
        if(this.dead||this.closing||marks()===before)throw Error('Image non confirmée. Aucune validation envoyée. Vérifie le terminal avant de réessayer.')
      }
      await this.message(input,enter,true)
    }finally{this.inserting=false}
  }
  control(action) {
    if(this.dsh)throw Error('Utilise les réglages de la session DSH ouverte.')
    if(this.state==='waiting')throw Error('Réponds d’abord à la question affichée.')
    const {tool}=this.options
    const cmd=tool==='opencode'?'/models':'/model'
    if(action==='model'||action==='effort'&&tool==='codex')return this.message(cmd)
    else if(action==='effort'&&tool==='opencode')this.keypress('variant')
    else if(action==='effort')return this.message('/effort')
    else throw Error('Commande inconnue.')
  }
  stop(){
    if(this.dead||this.closing)return
    this.closing=true
    if(this.dsh)return this.dsh.stop()
    this.proc.kill('SIGHUP')
    this.stopTimer=setTimeout(()=>{if(!this.dead)this.proc.kill('SIGKILL')},3500)
  }
}
