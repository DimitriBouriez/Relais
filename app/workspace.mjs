import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { Term } from './terminal.mjs'
import { imageLimits } from './images.mjs'
import { profiles, projects, listModels, validate, prepare, switchOpenModel, tools, permissionModes, codexRequest } from './tools.mjs'

const sha=s=>createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0,20)
const clean=s=>String(s||'').replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim()
const norm=s=>clean(s).normalize('NFC').replace(/^(?:\[image (?:jointe|#?\d+)\]\s*)+/i,'[Image jointe] ').trim()

function indexer(cfg) {
  const {home,desktop,codex,data,cc,agyHome,dsh}=cfg
  const secondName=cfg.bin.pro?path.basename(cfg.bin.pro):null
  const worker=new Worker(new URL('./history.mjs',import.meta.url),{env:{},execArgv:[],workerData:{type:'history',home,desktop,codex,data,cc,agyHome,secondName,dsh}})
  let sequence=0
  const tasks=new Map()
  worker.on('message',({job,result,error})=>{
    const task=tasks.get(job)
    if(!task)return
    tasks.delete(job)
    if(error) task.reject(Error('Lecture de l’historique impossible.'))
    else task.resolve(result)
  })
  let stopped=false
  worker.on('error',error=>{
    stopped=true
    console.error('Arrêt de la lecture des historiques',error.code||error.name)
    for(const task of tasks.values())task.reject(Error('Index arrêté.'))
    tasks.clear()
  })
  function query(command,...args){
    if(stopped)return Promise.reject(Error('Index arrêté.'))
    return new Promise((resolve,reject)=>{
      const job=++sequence
      tasks.set(job,{resolve,reject})
      worker.postMessage({job,command,args})
    })
  }
  return {query,close:()=>worker.terminate()}
}
function openRollouts(pid) {
  const found=new Set()
  const dir='/proc/'+pid+'/fd/'
  try {
    for(const entry of fs.readdirSync(dir)) {
      try {
        const id=fs.readlinkSync(dir+entry).match(/\/rollout-[^/]*?([a-f0-9-]{36})(?:_[a-f0-9-]{36})?\.jsonl$/i)?.[1]
        if(!id)continue
        // Une simple consultation de l'historique ouvre aussi le journal en lecture.
        const flags=fs.readFileSync('/proc/'+pid+'/fdinfo/'+entry,'utf8').match(/^flags:\s*([0-7]+)/m)
        if(flags&&(parseInt(flags[1],8)&3)!==fs.constants.O_RDONLY)found.add('codex:'+id)
      }catch{}
    }
  }catch{}
  return found
}
function outside(terms) {
  const active=new Map(), own=new Set([...terms.values()].map(s=>String(s.proc.pid)))
  for(const pid of fs.readdirSync('/proc')){
    if(!/^\d+$/.test(pid)||own.has(pid))continue
    try {
      const file='/proc/'+pid
      if(fs.statSync(file).uid!==process.getuid())continue
      const type=fs.readFileSync(file+'/comm','utf8').trim()
      const tool={codex:'codex',claude:'cc',agy:'agy','opencode.exe':'opencode',opencode:'opencode'}[type]
      if(!tool)continue
      const tty=fs.readlinkSync(file+'/fd/0').match(/^\/dev\/(pts\/\d+|tty\d*)$/)?.[1]
      if(!tty)continue
      const argv=fs.readFileSync(file+'/cmdline','utf8').split('\0')
      const terminal={pid:Number(pid),tty}
      if(tool==='codex'){
        // Le service partagé peut conserver plusieurs journaux après la fermeture d'un fil.
        if(argv.includes('app-server'))continue
        const writers=openRollouts(pid)
        if(writers.size===1){active.set([...writers][0],terminal);continue}
      }
      const switches={codex:['resume'],cc:['--resume','--session-id','-r'],agy:['--resume','--conversation','-r'],opencode:['--session','-s']}
      const arg=argv.findIndex(v=>switches[tool].includes(v.split('=')[0]))
      if(arg<0)continue
      const id=argv[arg].split('=')[1]||argv[arg+1]
      if(/^(?:[0-9a-f-]{36}|ses_[\w-]{8,90})$/i.test(id))active.set(tool+':'+id,terminal)
    }catch{}
  }
  return active
}
function idle(t){
  if(t.sampleTimer)t.inspect()
  return t.state==='idle'&&!t.inserting&&!t.submitting&&!t.trust&&!t.work&&!t.attention&&
    !t.switchingModel&&Date.now()-(t.lastInput||0)>=2300
}
function requireIdle(t){
  if(!t||t.dead||t.closing)throw Error('Le terminal est fermé.')
  if(t.owner)throw Error('Quitte le direct dans les autres onglets avant de changer les droits.')
  if(!idle(t))throw Error('Attends que le terminal soit au repos pour changer les droits.')
}

export class Workspace {
  constructor(config,log) {
    this.cfg=config
    this.log=log
    this.index=indexer(config)
    this.terms=new Map()
    this.starting=new Set()
    this.rows=new Map()
    this.exit=new Map()
    this.modelCache=new Map()
    this.errors=[]
    this.file=path.join(config.state,'choix.json')
    this.meta={aliases:{},titles:{},stars:{},sources:{}}
    if(fs.existsSync(this.file))Object.assign(this.meta,JSON.parse(fs.readFileSync(this.file,'utf8')))
    this.cfg.profiles=profiles(config)
    this.refreshTime=0
  }
  save(){
    const tmp=this.file+'.'+process.pid+'.tmp'
    fs.writeFileSync(tmp,JSON.stringify(this.meta),{flag:'wx',mode:0o600})
    fs.renameSync(tmp,this.file)
  }
  resolve(id){return this.meta.aliases[id]||id}
  term(id){return [...this.terms.values()].find(t=>t.id===id||t.ref===id)}
  async refresh(force=false){
    if(this.current)return this.current
    if(!force&&Date.now()-this.refreshTime<1500)return
    this.current=this.index.query('scan').then(async({rows,errors})=>{
      this.errors=errors
      this.external=outside(this.terms)
      this.rows=new Map(rows.map(r=>[r.id,r]))
      await this.bind(rows)
      this.refreshTime=Date.now()
    }).finally(()=>{this.current=null})
    return this.current
  }
  candidates(t,rows=[...this.rows.values()]) {
    if(!t||t.dead||t.ref)return []
    return rows.filter(r=>!t.previous.has(r.id)&&r.tool===t.options.tool&&r.pro===t.options.pro&&!r.background&&
      path.resolve(r.folder)===path.resolve(t.options.folder)&&r.at>=t.started-4000&&!this.term(r.id)&&!this.external.has(r.id))
  }
  adopt(t,row) {
    if(!t||t.dead||t.ref||!row||this.term(row.id))return false
    t.ref=row.id
    t.previous.clear()
    t.first=null
    this.meta.aliases[t.id]=row.id
    for(const map of [this.meta.sources,this.meta.titles,this.meta.stars])if(map[t.id]) {
      map[row.id]=map[t.id];delete map[t.id]
    }
    t.title=this.meta.titles[row.id]||row.title
    this.save()
    t.status()
    return true
  }
  // Le descripteur du journal identifie un processus même en saisie directe.
  // À défaut, exiger un premier message complet et unique dans les deux sens.
  async bind(rows){
    for(const t of this.terms.values()) {
      if(t.ref)continue
      const options=this.candidates(t,rows)
      if(!options.length)continue
      if(t.options.tool==='codex') {
        const owned=openRollouts(t.proc.pid)
        const matched=options.filter(row=>owned.has(row.id))
        if(matched.length===1&&this.adopt(t,matched[0]))continue
      }
      if(!t.first||options.length>10)continue
      const first=norm(t.first)
      if([...this.terms.values()].some(u=>u!==t&&!u.ref&&u.options.tool===t.options.tool&&
        u.options.folder===t.options.folder&&u.options.pro===t.options.pro&&norm(u.first)===first))continue
      const found=[]
      for(const row of options) {
        const {messages,before}=await this.index.query('messages',row.id,null,60)
        if(!before&&norm(messages.find(m=>m.role==='user')?.text)===first)found.push(row)
      }
      if(found.length===1)this.adopt(t,found[0])
    }
  }
  async state(last){
    await this.refresh()
    const live=[...this.terms.values()].map(t=>t.info())
    const rows=[...this.rows.values()].map(r=>{
      const other=this.external.get(r.id)
      return {...r,external:!!other,externalPid:other?.pid,externalTty:other?.tty,
        star:!!this.meta.stars[r.id],title:this.meta.titles[r.id]||r.title,source:this.meta.sources[r.id]}
    })
    const known=new Map(rows.map(r=>[r.id,r]))
    for(const term of live){
      const r=known.get(term.id)
      if(!r)rows.unshift({id:term.id,tool:term.tool,folder:term.folder,pro:term.pro,model:term.model,effort:term.effort,
        full:term.full,at:term.started,source:term.source,title:this.meta.titles[term.id]||term.title||'Nouvelle conversation',star:!!this.meta.stars[term.id]})
    }
    const version=sha([rows,this.errors,this.meta.aliases])
    const changes={version,live,errors:this.errors,exit:[...this.exit.values()].slice(-12),ccFolder:this.meta.ccFolder}
    if(version===last)return changes
    return {...changes,rows,aliases:this.meta.aliases}
  }
  async start(body,replacing=null){
    await this.refresh(!!replacing)
    const id=body.id?this.resolve(body.id):null
    if(id&&this.starting.has(id))throw Error('Ce fil est déjà en cours de démarrage.')
    if(!replacing&&id&&this.term(id))return this.term(id).info()
    const row=id?this.rows.get(id):undefined
    if(replacing&&(!row||row.unavailable||id!==replacing.ref||this.term(id)!==replacing))
      throw Error('Le fil doit être enregistré pour relancer ce terminal.')
    if(id&&!row)throw Error('Conversation introuvable. Actualise la liste.')
    if(id){
      // Revalider juste avant le lancement, même si le catalogue est encore en cache.
      this.external=outside(this.terms)
      const other=this.external.get(id)
      if(other)throw Error('Ce fil est ouvert dans le terminal '+other.tty+' (PID '+other.pid+').')
    }
    const source=body.source?this.resolve(body.source):null
    if(source&&(!this.rows.has(source)||id))throw Error('Fil de départ introuvable.')
    let profile=this.cfg.profiles[body.tool]
    if(body.tool==='dsh'&&!row&&profile.installed&&(body.model||body.effort))
      profile={...profile,models:await this.rpc({op:'models',tool:'dsh'})}
    const opts=validate(body,profile,row,this.cfg)
    if(!replacing&&this.terms.size+this.starting.size>=24)throw Error('Arrête un terminal avant d’en ouvrir un autre.')
    if(replacing)opts.access=body.access
    const reservation=id||Symbol()
    this.starting.add(reservation)
    try{
      const history=new Set(this.rows.keys())
      let target=row
      if(body.fork){
        const origin=this.rows.get(source)
        const unavailable='Copie Codex indisponible. Choisis le brouillon pour continuer.'
        if(!origin||id||origin.tool!=='codex'||opts.tool!=='codex'||opts.folder!==fs.realpathSync(origin.folder))throw Error(unavailable)
        const turn=await this.index.query('fork',source,body.fork.key,true)
        if(!turn||turn!==body.fork.turn)throw Error('Le message de départ a changé. Sélectionne-le à nouveau.')
        const thread=source.slice(6)
        const copy=await codexRequest(this.cfg,{thread,turn,folder:opts.folder,model:opts.model})
        const next=copy?.thread?.id
        if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(next)||copy.thread.forkedFromId!==thread||history.has('codex:'+next))throw Error(unavailable)
        target={id:'codex:'+next}
        this.log('fork','codex')
      }
      const launch=await prepare(opts,target,this.cfg)
      if(replacing){
        // Check again after the scan and prepare the exact resume command before stopping.
        if(opts.folder!==replacing.options.folder||opts.model!==replacing.options.model||opts.effort!==replacing.options.effort)
          throw Error('Les réglages du terminal ont changé. Rouvre le sélecteur.')
        try{fs.accessSync(launch.exe,fs.constants.X_OK)}catch{throw Error('Outil indisponible.')}
        requireIdle(replacing)
        const ended=once(replacing,'end')
        replacing.stop()
        await ended
        if(outside(this.terms).has(id))throw Error('Ce fil a été repris dans un autre terminal.')
      }
      if(launch.dsh){
        // DSH pins permissions in the session. Verify them before accepting any prompt.
        try{
          if(this.current)await this.current
          await this.refresh(true)
          const saved=this.rows.get('dsh:'+launch.native)
          if(launch.dsh.dead||saved?.dshMode!==opts.dshMode||saved.folder!==opts.folder)
            throw Error('Impossible de confirmer les droits du fil DSH. Vérifie son profil et actualise la liste.')
        }catch(error){
          launch.dsh.stop()
          this.log('lancement','dsh vérification des droits impossible')
          throw error
        }
      }
      const title=clean(body.title).slice(0,100)||this.meta.titles[id]||row?.title||''
      const term=new Term({launch,options:opts,env:this.cfg.env,id,title,source:source||this.meta.sources[id],previous:history})
      this.terms.set(term.key,term)
      term.on('question',()=>this.onQuestion?.(term))
      if(!id&&title)this.meta.titles[term.id]=title
      if(source)this.meta.sources[term.id]=source
      // Remember the working directory, never a trust decision or a permission.
      const remember=!id&&!source&&opts.tool==='cc'&&opts.folder!==this.cfg.home&&opts.folder!==this.meta.ccFolder
      if(remember)this.meta.ccFolder=opts.folder
      if(!id&&(title||source||remember))this.save()
      term.once('end',()=>{
        this.terms.delete(term.key)
        this.exit.set(term.key,{key:term.key,id:term.ref||term.id,code:term.exitCode,stopped:!!term.closing,trust:term.trust,
          restartFailed:!!opts.access&&!term.lastInput&&!!term.exitCode})
        if(this.exit.size>30)this.exit.delete(this.exit.keys().next().value)
        this.refreshTime=0
        this.log('sortie',term.options.tool+' '+term.exitCode)
      })
      this.log('lancement',opts.tool+(opts.pro?' pro':'')+(opts.full?' permissions étendues':opts.dshMode==='read-only'?' lecture seule':' standard')+(id?' reprise':' nouveau'))
      this.refreshTime=0
      return term.info()
    }finally{this.starting.delete(reservation)}
  }
  async permissions(b){
    const t=this.terms.get(b.key)
    requireIdle(t)
    if(t.changingRights)throw Error('Changement de droits en cours.')
    const {tool}=t.options,full=b.mode==='full'
    if(t.info().access!==b.from||b.mode===b.from)throw Error('Les droits ont changé. Rouvre le sélecteur.')
    if(full&&(!this.cfg.allowExtended||b.confirmFull!==true))throw Error('Les droits étendus doivent être activés et confirmés.')
    if(!permissionModes(tool,this.cfg.allowExtended).includes(b.mode))throw Error('Ce mode est indisponible pour cet outil.')
    if(!t.dsh){
      if(b.confirmRestart!==true)throw Error('Confirme la relance de ce terminal.')
      if(!t.ref)throw Error('Le fil doit être enregistré pour relancer ce terminal.')
      const live=await this.start({...t.options,id:t.ref,access:b.mode,full,confirmFull:b.confirmFull},t)
      this.log('droits',tool+' '+b.from+' -> '+b.mode)
      return live
    }
    const mode=full?'danger-full-access':b.mode==='read'?'read-only':'workspace-write'
    // DSH keeps the process. Detach restricted viewers before elevation.
    t.changingRights=true
    if(full)for(const client of t.clients)if(client.remote&&!client.extended)client.close(4003,'Poste local requis')
    try{
      await t.dsh.setPermissions(t.options.dshMode,mode)
      t.options.dshMode=mode
      t.options.full=full
    }finally{t.changingRights=false}
    this.refreshTime=0
    t.status()
    this.log('droits',tool+' '+b.from+' -> '+b.mode)
    return t.info()
  }
  remoteAllowed(t,extended=false){
    if(!t||t.dead||t.closing||t.changingRights)return false
    const o=t.options
    if(o.full||o.dshMode==='danger-full-access')return extended===true&&this.cfg.allowExtended===true&&o.full===true
    return permissionModes(o.tool,false).includes(o.access||'normal')
  }
  async remoteRpc(b,{extended=false,approved=false}={}){
    const allowed=extended===true&&this.cfg.allowExtended===true
    const confirmed=allowed&&approved===true&&b.confirmFull===true
    const reject=()=>{throw Error('Action réservée au poste local.')}
    switch(b.op){
      case 'config':case 'state':case 'usage':case 'refresh':case 'models':case 'messages':case 'set':
      case 'fork':case 'forkReview':case 'metrics':break
      case 'start':{
        const existing=b.id&&this.term(this.resolve(b.id))
        if(b.access||(b.full||b.confirmFull)&&!(b.full===true&&confirmed)||
          existing&&!this.remoteAllowed(existing,allowed))reject()
        break
      }
      case 'permissions':case 'candidates':case 'link':case 'stop':
      case 'dshOptions':case 'dshPermission':case 'dshDecision':case 'model':{
        const t=this.terms.get(b.key)
        if(!this.remoteAllowed(t,allowed))reject()
        if(b.op==='permissions'&&!(b.mode==='full'&&confirmed)&&!permissionModes(t.options.tool,false).includes(b.mode))reject()
        break
      }
      default:reject()
    }
    const result=await this.rpc(b)
    if(b.op==='start'&&!this.remoteAllowed(this.terms.get(result.key),allowed))reject()
    if(b.op==='config'){
      result.allowExtended=allowed
      result.preferExtended=allowed&&result.preferExtended
    }
    if(b.op==='config'||b.op==='refresh'){
      result.profiles=Object.fromEntries(Object.entries(result.profiles).map(([k,p])=>
        [k,{...p,access:allowed?[...permissionModes(k,false),'full']:permissionModes(k,false)}]))
    }
    if(b.op==='state'||b.op==='refresh'){
      result.localOnly=[]
      result.live=result.live.filter(t=>{
        if(this.remoteAllowed(this.terms.get(t.key),allowed))return true
        result.localOnly.push(t.id)
        return false
      })
    }
    return result
  }
  async rpc(b){
    switch(b.op) {
      case 'config':
        this.cfg.profiles=profiles(this.cfg)
        return {home:this.cfg.home,projects:projects(this.cfg.home,this.cfg.projectRoot),profiles:this.cfg.profiles,imageLimits,
          allowExtended:!!this.cfg.allowExtended,desktop:!!this.cfg.desktop,billing:!!this.cfg.billingHelper,
          preferExtended:!!this.cfg.allowExtended&&!!this.cfg.preferExtended,preferXhigh:!!this.cfg.preferXhigh,
          deepseekBalance:!!this.cfg.deepseekHelper&&!!this.cfg.bin.dsh,
          deepseekSummaries:!!this.cfg.deepseekHelper&&!!this.cfg.deepseekSummaries}
      case 'state':return this.state(b.version)
      case 'usage':return (await import('./usage.mjs')).readUsage(this,b.source,b.refresh===true)
      case 'metrics':{
        const id=this.resolve(b.id)
        if(!this.rows.has(id))return {}
        return this.index.query('metrics',id)
      }
      case 'refresh':
        this.cfg.profiles=profiles(this.cfg)
        this.modelCache.clear()
        await this.refresh(true)
        return {...await this.state(),profiles:this.cfg.profiles}
      case 'models': {
        if(!tools.includes(b.tool))throw Error('Outil inconnu.')
        const pro=b.pro??false
        if(typeof pro!=='boolean'||pro&&(b.tool!=='agy'||!this.cfg.bin.pro))throw Error('Profil invalide.')
        const key=pro?'pro':b.tool
        if(!this.modelCache.has(key))this.modelCache.set(key,listModels(b.tool,this.cfg,pro))
        const pending=this.modelCache.get(key)
        try{return await pending}
        catch{
          if(this.modelCache.get(key)===pending)this.modelCache.delete(key)
          throw Error('Liste native indisponible. Les modèles déjà connus restent accessibles.')
        }
      }
      case 'forkReview':
      case 'fork':{
        const id=this.resolve(b.id)
        const review=b.op==='forkReview'
        if(review&&(!this.cfg.deepseekHelper||!this.cfg.deepseekSummaries))throw Error('Résumé DeepSeek indisponible.')
        const result=this.rows.has(id)&&await this.index.query('fork',id,b.key,false,review,b.handoff===true)
        if(result?.tooLarge)throw Error('Historique trop volumineux. Choisis un message plus ancien.')
        if(!result)throw Error(b.handoff===true?'Le fil a changé. Relance le passage de relais.':'Le message de départ a changé. Sélectionne-le à nouveau.')
        return result
      }
      case 'messages':{
        const id=this.resolve(b.id)
        if(!this.rows.has(id))return {messages:[],before:null}
        if(b.before!=null&&(!Number.isSafeInteger(b.before)||b.before<0))throw Error('Page inconnue.')
        return this.index.query('messages',id,b.before??null,55)
      }
      case 'set':{
        const id=this.resolve(b.id)
        if(!this.rows.has(id)&&!this.term(id))throw Error('Fil indisponible.')
        if(typeof b.star==='boolean'){if(b.star)this.meta.stars[id]=true;else delete this.meta.stars[id]}
        if(typeof b.title==='string'){
          const title=clean(b.title).slice(0,100)
          if(title)this.meta.titles[id]=title;else delete this.meta.titles[id]
        }
        this.save();return true
      }
      case 'start':return this.start(b)
      case 'permissions':return this.permissions(b)
      case 'candidates':
      case 'link':{
        await this.refresh(true)
        const t=this.terms.get(b.key)
        if(!t||t.ref)throw Error('Le fil est déjà rattaché ou ce terminal est fermé.')
        const rows=this.candidates(t)
        if(b.op==='candidates')return rows
        if(!this.adopt(t,rows.find(r=>r.id===b.id)))throw Error('Ce fil ne correspond plus au terminal.')
        this.log('rattachement',t.options.tool)
        return true
      }
      case 'stop':{
        const t=this.terms.get(b.key)
        if(!t||b.confirm!==true)throw Error('Arrêt non confirmé.')
        // The terminal can start another turn between the browser's last poll and this request.
        if(b.onlyIfIdle){
          if(t.owner&&(!t.owner.viewId||b.viewId!==t.owner.viewId))return false
          if(t.dead||t.closing||t.changingRights||!t.ref||t.hasInput||!idle(t))return false
        }
        t.stop()
        return true
      }
      case 'dshOptions':
      case 'dshPermission':
      case 'dshDecision':{
        const dsh=this.terms.get(b.key)?.dsh
        if(!dsh||dsh.closing)throw Error('Le terminal est fermé.')
        if(b.op==='dshOptions')return dsh.catalog()
        if(b.op==='dshPermission')return dsh.permission(b.request)
        dsh.decide(b.request,b.allow)
        this.log('autorisation',b.allow?'dsh accord unique':'dsh refus')
        return true
      }
      case 'model':{
        const t=this.terms.get(b.key)
        if(t?.dsh){
          await t.dsh.configure(b.model,b.effort)
          this.log('modèle','dsh')
          return true
        }
        if(!t||t.closing||t.options.tool!=='opencode')throw Error('Ouvre le sélecteur natif du terminal.')
        if(t.switchingModel)throw Error('Le changement de modèle est en cours.')
        const opts=validate({...t.options,confirmFull:t.options.full,model:b.model,effort:b.effort},this.cfg.profiles.opencode,null,this.cfg)
        t.switchingModel=true
        try{await switchOpenModel(this.cfg,t.options.folder,t.ref.split(':')[1],opts.model,opts.effort)}
        finally{t.switchingModel=false}
        t.options.model=opts.model;t.options.effort=opts.effort
        this.log('modèle','opencode')
        return true
      }
      default:throw Error('Action inconnue.')
    }
  }
  async close(){
    const exits=[...this.terms.values()].map(t=>new Promise(done=>{
      t.once('end',done)
      t.stop()
    }))
    await Promise.all([this.index.close(),...exits])
  }
}
