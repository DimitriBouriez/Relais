import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import net from 'node:net'
import { createHash,randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { Workspace } from './workspace.mjs'
import { binaries,cleanEnv } from './tools.mjs'
import { imageLimits,maxText,readImages } from './images.mjs'
import { linkMedia,streamMedia,openTerminalHtml } from './media.mjs'
import { terminalLinks } from './terminal-links.mjs'

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
function outsideSource(target){
  if(!target)return
  let parent=path.resolve(target)
  while(!fs.existsSync(parent))parent=path.dirname(parent)
  const resolved=fs.realpathSync(parent)
  if(resolved===root||resolved.startsWith(root+path.sep))throw Error('Keep runtime files and private helpers outside the source directory')
}
const token=()=>randomBytes(32).toString('base64url')
const assets={
  '/locale.js':'public/locale.js',
  '/images.js':'public/images.js',
  '/media.js':'public/media.js',
  '/terminal-text.js':'public/terminal-text.js',
  '/terminal-reading.js':'public/terminal-reading.js',
  '/dialogs.js':'public/dialogs.js',
  '/remote.js':'public/remote.js',
  '/notifications.js':'public/notifications.js',
  '/push-worker.js':'public/push-worker.js',
  '/':'public/index.html','/app.js':'public/app.js','/terminal.js':'public/terminal.js','/ui.js':'public/ui.js','/style.css':'public/style.css','/logo.svg':'public/logo.svg',
  '/icons.svg':'node_modules/lucide-static/sprite.svg',
  '/inter.woff2':'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  '/mono.woff2':'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  '/mono-bold.woff2':'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff2',
  '/xterm.js':'node_modules/@xterm/xterm/lib/xterm.mjs','/fit.js':'node_modules/@xterm/addon-fit/lib/addon-fit.mjs',
  '/xterm.css':'node_modules/@xterm/xterm/css/xterm.css','/marked.js':'node_modules/marked/lib/marked.esm.js','/purify.js':'node_modules/dompurify/dist/purify.es.mjs'
}
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',woff2:'font/woff2'}
export function checkAssets(){
  for(const file of Object.values(assets)){
    if(!mime[file.split('.').pop()]||!fs.statSync(path.join(root,file)).isFile())throw Error('Ressource invalide : '+file)
  }
}
const day=24*3600*1000
const remoteLife=3600000
const cookie=req=>req.headers.cookie?.match(req.device?
  /(?:^|; *)__Host-relais=([a-zA-Z0-9_-]{43})(?:;|$)/:
  /(?:^|; *)relais_web=([a-zA-Z0-9_-]{43})(?:;|$)/)?.[1]
const info=(s)=>String(s||'').replace(/[\x00-\x1f|]/g,' ').slice(0,200)
export function localCfg(settings=process.env){
  const env=cleanEnv(settings)
  const home=fs.realpathSync(env.HOME||os.homedir())
  const bin=binaries(env)
  const port=Number(settings.RELAIS_PORT||47891)
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid RELAIS_PORT')
  const absolute=(name,fallback)=>{
    const value=settings[name]||fallback
    if(value&&(!path.isAbsolute(value)||/[\x00-\x1f]/.test(value)))throw Error('Expected an absolute path for '+name)
    return value
  }
  const agyHome=absolute('RELAIS_AGY_SECOND_HOME')
  const dsh=absolute('DSH_HOME',path.join(home,'.dsh'))
  const harness=absolute('RELAIS_DSH_BIN')
  if(harness){
    if(!fs.statSync(harness).isFile())throw Error('Check RELAIS_DSH_BIN')
    fs.accessSync(harness,fs.constants.X_OK)
    bin.dsh=harness
  }
  const second=absolute('RELAIS_AGY_SECOND_BIN')
  if(agyHome||second){
    if(!agyHome||!second||!fs.statSync(agyHome).isDirectory()||!fs.statSync(second).isFile())throw Error('Check both settings for the second profile')
    fs.accessSync(second,fs.constants.X_OK)
    bin.pro=second
  }
  // Only an explicit, non-secret subset of this object may cross the browser boundary.
  const cfg={home,env,bin,port,agyHome,agyLabel:settings.RELAIS_AGY_LABEL,secondLabel:settings.RELAIS_AGY_SECOND_LABEL,
    codex:absolute('CODEX_HOME'),cc:absolute('CLAUDE_CONFIG_DIR'),data:absolute('XDG_DATA_HOME'),dsh,
    projectRoot:absolute('RELAIS_PROJECTS_DIR'),desktop:absolute('RELAIS_DESKTOP_DIR'),
    secondImages:absolute('RELAIS_AGY_SECOND_IMAGES'),
    tailscale:settings.RELAIS_TAILSCALE==='1',
    keepLocalSession:settings.RELAIS_KEEP_LOCAL_SESSION==='1',
    openLocalHtml:settings.RELAIS_OPEN_LOCAL_HTML==='1',
    allowExtended:settings.RELAIS_ALLOW_EXTENDED==='1',
    preferExtended:settings.RELAIS_ALLOW_EXTENDED==='1'&&settings.RELAIS_PREFER_EXTENDED==='1',
    preferXhigh:settings.RELAIS_PREFER_XHIGH==='1',
    deepseekSummaries:settings.RELAIS_DEEPSEEK_SUMMARIES==='1',
    billingHelper:absolute('RELAIS_BILLING_HELPER'),deepseekHelper:absolute('RELAIS_DEEPSEEK_HELPER'),usageDir:absolute('RELAIS_USAGE_DIR'),
    state:absolute('RELAIS_STATE_DIR',path.join(env.XDG_STATE_HOME||path.join(home,'.local/state'),'relais-web')),
    runtime:absolute('RELAIS_RUNTIME_DIR',path.join(env.XDG_RUNTIME_DIR||path.join(home,'.cache'),'relais-web'))}
  for(const file of [cfg.state,cfg.runtime,cfg.secondImages,cfg.billingHelper,cfg.deepseekHelper,agyHome,second,dsh])outsideSource(file)
  return cfg
}
async function body(req,limit=12000){
  let bytes=0
  const chunks=[]
  for await (const chunk of req) {
    bytes+=chunk.length
    if(bytes>limit)throw Error('Demande trop longue.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
export function ensurePrivate(dir) {
  outsideSource(dir)
  fs.mkdirSync(dir,{mode:0o700,recursive:true})
  const st=fs.lstatSync(dir)
  if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)!==0)throw Error('Répertoire privé requis.')
}
export async function serve(cfg=localCfg()){
  process.umask(0o077)
  checkAssets()
  ensurePrivate(cfg.state);ensurePrivate(cfg.runtime)
  const logs=path.join(cfg.state,'logs')
  ensurePrivate(logs)
  const pendingWrites=new Set(),pendingRequests=new Set()
  fs.writeFileSync(path.join(logs,'.htaccess'),'Deny from all\n',{flag:fs.constants.O_WRONLY|fs.constants.O_TRUNC|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW,mode:0o600})
  // LOG PRODUCTION - ne pas supprimer
  function log(step,detail='',req) {
    const now=new Date(),date=new Date(now-now.getTimezoneOffset()*60000).toISOString()
    const line=[date.slice(11,19),req?.device?req.headers['x-forwarded-for']:req?.socket.remoteAddress||'local',req?.headers['user-agent']||'relais',step,detail].map(info).join(' | ')
    const write=fs.promises.appendFile(path.join(logs,date.slice(0,10)+'.log'),line+'\n',
      {mode:0o600,flag:fs.constants.O_APPEND|fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW})
      .catch(err=>console.error('Journal inaccessible',err.code)).finally(()=>pendingWrites.delete(write))
    pendingWrites.add(write)
  }
  const workspace=new Workspace(cfg,log)
  const tickets=new Map(), sessions=new Map(), wss=new WebSocketServer({noServer:true,maxPayload:maxText+imageLimits.bytes+1,perMessageDeflate:false})
  let host,origin,devices,privateServer,push
  const same=req=>!!req.device||req.headers.host===host&&req.socket.remoteAddress==='127.0.0.1'&&
    !Object.keys(req.headers).some(key=>key==='forwarded'||key.startsWith('x-forwarded-')||key.startsWith('tailscale-'))
  const source=req=>same(req)&&req.headers.origin===(req.device?.origin||origin)&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin')
  function sessionFor(req){
    const session=sessions.get(cookie(req))
    if(!session||session.until<=Date.now()||session.device?.id!==req.device?.id||
      session.device?.site!==req.device?.site||req.device&&!devices?.enrolled(req.device))return
    return session
  }
  const authorized=(req,proof)=>!!proof&&sessionFor(req)?.proof===proof
  const localLife=cfg.keepLocalSession===true?365*day:12*3600*1000
  function localCookie(res,sid,session){
    session.until=Date.now()+localLife
    res.setHeader('Set-Cookie','relais_web='+sid+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age='+localLife/1000)
  }
  function logout(id) {
    const session=sessions.get(id)
    if(!session)return
    session.closed=true
    for(const res of session.streams||[])res.destroy()
    devices?.cancel(session)
    clearTimeout(session.timer)
    for(const job of session.reviews?.values()||[])job.controller?.abort()
    sessions.delete(id)
    for(const ws of wss.clients)if(ws.sid===id)ws.close(4001,'Session fermée')
  }
  function disconnect(id){
    for(const [sid,s] of sessions)if(s.device?.id===id)logout(sid)
  }
  function openPrivateSession(req,res){
    const device=req.device
    if(!devices.enrolled(device))throw Error()
    disconnect(device.id)
    const sid=token(),proof=token(),until=Date.now()+remoteLife
    sessions.set(sid,{device,proof,until,timer:setTimeout(()=>logout(sid),remoteLife).unref()})
    res.setHeader('Set-Cookie','__Host-relais='+sid+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+remoteLife/1000)
    return {proof,until}
  }
  async function remoteRequest(req,b){
    const peer=req.device,extended=devices.extended(peer)
    if(b.op!=='confirmExtended')return workspace.remoteRpc(b,{extended})
    const owner=sessionFor(req)
    const refused=()=>{throw Error('Confirmation refusée. Vérifie les droits de cet appareil sur le PC.')}
    if(!extended||!owner)refused()
    // Keep the exact operation on the server. An assertion cannot authorize a
    // different folder, terminal or command, and cannot be used to log in.
    if(b.action==='begin'){
      const request=b.request
      if(request?.confirmFull!==true||!(request.op==='start'&&request.full===true||
        request.op==='permissions'&&request.mode==='full'))refused()
      return devices.begin(peer,{action:'login'},{owner,request})
    }
    if(b.action!=='finish')refused()
    const {request}=await devices.finish(peer,b.response,owner).catch(refused)
    if(!request||sessionFor(req)!==owner||!devices.extended(peer))refused()
    return workspace.remoteRpc(request,{extended,approved:true})
  }
  // A review authorizes no network calls by itself. Each paid part needs the
  // same paired browser, an explicit confirmation and the next sequence number.
  const blockSize=120000
  function offerReview(session,plan){
    const reviews=session.reviews??=new Map()
    for(const [id,job] of reviews)if(job.until<Date.now()&&!job.controller)reviews.delete(id)
    if(reviews.size>=8){
      const stale=[...reviews].find(([,job])=>!job.controller)
      if(!stale)throw Error('Un résumé est déjà en cours.')
      reviews.delete(stale[0])
    }
    plan.review=token()
    plan.blockSize=blockSize
    const size=plan.older.reduce((n,m)=>n+m.text.length+24,0)
    reviews.set(plan.review,{next:0,limit:Math.ceil(size/(blockSize*.8)),until:Date.now()+1800000})
  }
  async function summarize(req,res,b){
    const session=sessions.get(cookie(req))
    const job=session?.reviews?.get(b.review)
    const digest=s=>createHash('sha256').update(s).digest('hex')
    if(!job||job.until<Date.now()||b.confirm!==true||b.index!==job.next||
        !Number.isInteger(b.count)||b.count<1||b.count>job.limit||b.index>=b.count||
        (job.count&&job.count!==b.count)||typeof b.text!=='string'||!b.text.length||b.text.length>blockSize||
        typeof b.previous!=='string'||b.previous.length>22000||
        (job.next?job.previous!==digest(b.previous):b.previous!==''))
      throw Error('Vérifie le texte et confirme à nouveau le résumé.')
    if([...session.reviews.values()].some(j=>j.controller))throw Error('Un résumé est déjà en cours.')
    const controller=job.controller=new AbortController()
    const abort=()=>controller.abort()
    res.once('close',abort)
    try{
      const {summarizePart}=await import('./usage.mjs')
      const result=await summarizePart(cfg,b,controller.signal,log)
      if(controller.signal.aborted)throw Error('Connexion à DeepSeek interrompue.')
      // Only a digest is kept between requests. The browser holds the draft.
      job.previous=digest(result.summary)
      job.until=Date.now()+1800000
      job.count=b.count
      if(++job.next===b.count)session.reviews.delete(b.review)
      workspace.usageCache?.delete('deepseek')
      return result
    }finally{
      res.off('close',abort)
      delete job.controller
    }
  }
  function removeTicket(key){
    const t=tickets.get(key)
    if(t){tickets.delete(key);fs.rmSync(t.file,{force:true})}
  }
  const sweep=setInterval(()=>{
    devices?.sweep()
    if(devices&&[...sessions.values()].some(s=>s.device)){
      devices.network.current().then(net=>{
        for(const [sid,{device}] of sessions){
          if(device&&(net.site!==device.site||!net.peers.has(device.id)))logout(sid)
        }
      })
    }
    for(const [k,v] of tickets)if(v.until<Date.now())removeTicket(k)
    for(const [k,v] of sessions)if(v.until<Date.now())logout(k)
    for(const client of wss.clients){
      if(client.unanswered){client.terminate();continue}
      client.unanswered=true;client.ping()
    }
  },15000).unref()
  const limits={maxHeaderSize:8192,requestTimeout:10000,headersTimeout:8000}
  async function handle(req,res){
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
    const socketURL=req.device?'wss://'+req.device.host:'ws://'+host
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' blob:; media-src 'self'; connect-src 'self' "+socketURL+"; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'")
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()')
    if(!same(req))return send(403,{error:'Accès local uniquement.'})
    const file=req.method==='GET'&&/^\/api\/(media|file)\/([\w-]{32})$/.exec(req.url)
    if(file){
      const session=!req.headers.origin||source(req)?sessionFor(req):null
      const stream=streamMedia(req,res,session,file[2],file[1]==='file')
      pendingRequests.add(stream)
      try{await stream}finally{
        pendingRequests.delete(stream)
        log(file[1]==='file'?'fichier du terminal':'média',res.writableFinished?res.statusCode:'interrompu',req)
      }
      return
    }
    if(req.method==='GET'&&Object.hasOwn(assets,req.url)){
      const f=assets[req.url], type=mime[f.split('.').pop()]
      if(f.startsWith('node_modules/'))res.setHeader('Cache-Control','private, max-age=86400')
      fs.readFile(path.join(root,f),(err,data)=>{
        if(err)return send(404,{error:'Ressource indisponible.'})
        res.writeHead(200,{'Content-Type':type})
        res.end(data)
      })
      return
    }
    const pairing=req.url===(req.device?'/api/device':'/api/pair')
    if(req.method!=='POST'||!pairing&&!['/api/rpc','/api/summary'].includes(req.url))return send(404,{error:'Introuvable.'})
    if(!source(req)||req.headers['content-type']!=='application/json')return send(403,{error:'Origine non autorisée.'})
    if(!pairing&&!authorized(req,req.headers['x-relais']))return send(401,{error:'Navigateur verrouillé.'})
    let b
    const summary=req.url==='/api/summary'
    try { b=await body(req,summary?900000:12000); if(!b||Array.isArray(b)||typeof b!=='object')throw Error() }
    catch{return send(400,{error:'Requête invalide.'})}
    if(req.url==='/api/device'){
      try{
        const result=b.action==='finish'?await devices.finish(req.device,b.response):await devices.begin(req.device,b)
        const data=result.login?openPrivateSession(req,res):result
        log('accès distant',result.login?'connexion 200':result.paired&&b.action==='finish'?'association 200':'vérification 200',req)
        return send(200,data)
      }catch{
        log('accès distant','refus 403',req)
        return send(403,{error:'Vérification refusée. Réessaie depuis ton appareil.'})
      }
    }
    if(req.url==='/api/pair'){
      const ticket=tickets.get(b.ticket)
      if(!ticket||ticket.until<Date.now())return send(401,{error:'Lien de démarrage expiré.'})
      removeTicket(b.ticket)
      if(authorized(req,req.headers['x-relais']))return send(200,{proof:req.headers['x-relais']})
      if(cookie(req))logout(cookie(req))
      const sid=token(),session={proof:token()}
      localCookie(res,sid,session)
      sessions.set(sid,session)
      log('déverrouillage','200',req)
      return send(200,{proof:session.proof})
    }
    if(summary)b.op='summary'
    if(typeof b.op!=='string')return send(400,{error:'Action inconnue.'})
    if(!authorized(req,req.headers['x-relais']))return send(401,{error:'Navigateur verrouillé.'})
    if(b.op==='lock'){
      logout(cookie(req))
      res.setHeader('Set-Cookie',req.device?'__Host-relais=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0':
        'relais_web=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0')
      log('verrouillage','200',req)
      return send(200,true)
    }
    const manage=b.op==='devices'&&!req.device&&devices
    const request=manage?devices.manage(b,sessionFor(req)):summary?summarize(req,res,b):
      b.op==='push'&&req.device?push.manage(req.device,b):
      b.op==='openHtml'&&!req.device?openTerminalHtml(sessionFor(req),cfg,b.ref):
      req.device?remoteRequest(req,b):workspace.rpc(b)
    pendingRequests.add(request)
    try{
      const data=await request
      if(!authorized(req,req.headers['x-relais']))return send(401,{error:'Navigateur verrouillé.'})
      // Only a successful authenticated local request can renew the cookie, at most once a day.
      if(!req.device&&cfg.keepLocalSession===true){
        const session=sessionFor(req)
        if(session&&session.until-Date.now()<=localLife-day)localCookie(res,cookie(req),session)
      }
      if(b.op==='forkReview')offerReview(sessionFor(req),data)
      if(b.op==='messages')linkMedia(sessionFor(req),cfg,workspace.rows.get(workspace.resolve(b.id))?.folder,data.messages)
      if(b.op==='config'){
        if(devices&&!req.device)data.manageDevices=true
        if(cfg.openLocalHtml===true&&!req.device)data.openLocalHtml=true
        if(req.device)data.remoteUntil=sessionFor(req).until
      }
      if(req.device&&['config','state','refresh'].includes(b.op))data.pushEnabled=!!devices.enrolled(req.device)?.push
      if(manage){
        if(b.action!=='list')log('appareils',b.action==='extended'?(b.enabled?'droits étendus 200':'droits habituels 200'):b.action+' 200',req)
      }else if(!['state','messages'].includes(b.op))log('interface',b.op+' 200',req)
      send(200,data)
    } catch(e) {
      log('erreur','rpc '+(e.code||'400'),req)
      send(400,{error:e.code?'Action impossible. Vérifie le dossier et l’outil.':String(e.message).slice(0,180)})
    } finally {pendingRequests.delete(request)}
  }
  const server=http.createServer(limits,handle)
  function upgrade(req,socket,head){
    if(req.url!=='/api/socket'||!source(req)||!sessionFor(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return
    }
    wss.handleUpgrade(req,socket,head,ws=>{
      ws.sid=cookie(req)
      ws.remote=!!req.device
      ws.extended=ws.remote&&devices.extended(req.device)
      ws.on('error',()=>ws.terminate())
      ws.on('pong',()=>{ws.unanswered=false})
      const authTimeout=setTimeout(()=>ws.close(4001),4500)
      let term,proof
      ws.on('close',()=>clearTimeout(authTimeout))
      ws.on('message',async(buf,binary)=>{
        try {
          if(binary&&(!term||!authorized(req,proof)))return ws.close(4001)
          if(!binary&&buf.length>maxText)return ws.close(1009)
          const {b,files}=binary?readImages(buf):{b:JSON.parse(buf.toString())}
          if(!term){
            if(b.op!=='attach'||!authorized(req,b.proof))return ws.close(4001)
            proof=b.proof
            term=workspace.terms.get(b.key)
            if(!term||term.dead)return ws.close(4004)
            if(ws.remote&&!workspace.remoteAllowed(term,devices.extended(req.device)))return ws.close(4003,'Poste local requis')
            clearTimeout(authTimeout)
            if(b.links===true)ws.readLinks=offset=>terminalLinks(sessionFor(req),cfg,term,offset)
            term.subscribe(ws)
            log('terminal','connexion '+term.options.tool,req)
            return
          }
          if(!authorized(req,proof))return ws.close(4001)
          if(term.dead)return ws.close(4004)
          if(ws.remote&&!workspace.remoteAllowed(term,devices.extended(req.device)))return ws.close(4003,'Poste local requis')
          if(term.inserting&&!['view','resize'].includes(b.op))throw Error('Ajout des images en cours.')
          switch(b.op) {
            case 'links':
              if(term.owner===ws&&ws.readLinks&&Number.isInteger(b.offset)&&b.offset>=0&&b.offset<=1200)
                term.send(ws,{event:'links',offset:b.offset,links:ws.readLinks(b.offset)})
              break
            case 'view':term.view(ws,b.raw===true,b.cols,b.rows,b.automatic===true);break
            case 'resize':term.resize(ws,b.cols,b.rows);break
            case 'input':if(term.owner===ws)term.input(b.data,b.mouse===true);break
            case 'key':term.keypress(b.key);log('touche',term.options.tool,req);break
            case 'message':
              if(files)await term.attachImages(b.text,files,cfg,b.enter!==false)
              else await term.message(b.text,b.enter!==false)
              log('saisie',term.options.tool+(files?' images '+files.length:''),req)
              break
            case 'control':await term.control(b.action);log('menu',term.options.tool,req);break
            default:return ws.close(1008)
          }
          if(b.seq!=null)term.send(ws,{event:'ack',seq:b.seq})
        } catch(e) {
          if(binary)log('erreur','collage image',req)
          if(ws.readyState===1)ws.send(JSON.stringify({event:'error',error:e.code?'Impossible de préparer les fichiers.':e instanceof SyntaxError?'Demande invalide.':String(e.message).slice(0,140)}))
        }
      })
    })
  }
  server.on('upgrade',upgrade)
  await new Promise((ok,fail)=>server.once('error',fail).listen(cfg.port,'127.0.0.1',ok))
  host='127.0.0.1:'+server.address().port
  origin='http://'+host
  const pipe=path.join(cfg.runtime,'ouvrir.sock')
  if(fs.existsSync(pipe)){
    if(!fs.lstatSync(pipe).isSocket())throw Error('Invalid launcher socket')
    fs.unlinkSync(pipe)
  }
  for(const file of fs.readdirSync(cfg.runtime))if(/^ouvrir-[\w-]{16}\.html$/.test(file))fs.rmSync(path.join(cfg.runtime,file),{force:true})
  // Seul le compte local possède le droit de demander un lien à usage unique.
  const ipc=net.createServer(client=>{
    client.on('error',()=>client.destroy())
    try{
      if(tickets.size>=8)removeTicket(tickets.keys().next().value)
      const ticket=token(), file=path.join(cfg.runtime,'ouvrir-'+token().slice(0,16)+'.html')
      fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Relais</title><script>location.replace("'+origin+'/#ouvrir='+ticket+'")</script>',{mode:0o600,flag:'wx'})
      tickets.set(ticket,{file,until:Date.now()+45000})
      client.end(file+'\n')
    } catch {client.destroy()}
  })
  await new Promise((ok,fail)=>ipc.once('error',fail).listen(pipe,ok))
  fs.chmodSync(pipe,0o600)
  // Serve connects here over a separate private Unix socket. Never turn
  // the existing loopback listener into a proxy-aware or network listener.
  if(cfg.tailscale){
    try{
      const {Devices}=await import('./devices.mjs')
      const {Push}=await import('./push.mjs')
      devices=new Devices(cfg,disconnect)
      push=new Push(cfg,devices,log)
      const socket=devices.network.socket
      if(Buffer.byteLength(socket)>107)throw Error()
      const st=fs.lstatSync(socket,{throwIfNoEntry:false})
      if(st){
        if(!st.isSocket()||st.uid!==process.getuid())throw Error()
        fs.unlinkSync(socket)
      }
      async function fromServe(req){
        if(!devices||req.socket.remoteAddress!=null||req.headers.host!=='localhost')return false
        req.device=await devices.identify(req)
        return !!req.device
      }
      privateServer=http.createServer(limits,async(req,res)=>{
        try{
          if(await fromServe(req))return await handle(req,res)
        }catch{}
        log('accès distant','appareil refusé 403',req)
        res.writeHead(403,{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'})
        res.end('Relais - '+(req.headers['accept-language']?.startsWith('fr')?
          'Accès refusé. Associe cet appareil depuis Relais sur le PC.':
          'Access denied. Pair this device in Relais on your computer.'))
      })
      privateServer.on('upgrade',async(req,stream,head)=>{
        try{
          if(await fromServe(req)&&!stream.destroyed)return upgrade(req,stream,head)
        }catch{}
        stream.destroy()
      })
      await new Promise((ok,fail)=>privateServer.once('error',fail).listen(socket,ok))
      fs.chmodSync(socket,0o600)
      workspace.onQuestion=term=>{
        const job=push.notify(term,workspace).catch(()=>log('notification','indisponible'))
        pendingRequests.add(job)
        job.finally(()=>pendingRequests.delete(job))
      }
      log('accès distant','socket privé prêt')
    }catch{
      privateServer?.close()
      devices=null
      log('accès distant','initialisation refusée')
      console.error('Accès privé indisponible. Relais reste accessible en local.')
    }
  }
  log('prêt','boucle locale')
  const refresh=setInterval(()=>{if(workspace.terms.size)workspace.refresh().catch(()=>log('erreur','lecture'))},4000).unref()
  return {origin,pipe,workspace,close:async()=>{
    workspace.onQuestion=null
    clearInterval(sweep);clearInterval(refresh)
    for(const key of tickets.keys())removeTicket(key)
    for(const id of sessions.keys())logout(id)
    for(const client of wss.clients)client.terminate()
    privateServer?.close();privateServer?.closeAllConnections()
    ipc.close();wss.close();server.close();server.closeAllConnections()
    await Promise.allSettled([...pendingRequests])
    await workspace.close()
    await Promise.allSettled([...pendingWrites])
  }}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{
    const app=await serve()
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await app.close();process.exit(0)})
  }catch(e){console.error('Démarrage impossible :',e.code||e.message);process.exit(1)}
}
