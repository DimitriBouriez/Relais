import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import net from 'node:net'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { Workspace } from './workspace.mjs'
import { binaries,cleanEnv } from './tools.mjs'
import { imageLimits,maxText,readImages } from './images.mjs'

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
  '/dialogs.js':'public/dialogs.js',
  '/':'public/index.html','/app.js':'public/app.js','/terminal.js':'public/terminal.js','/ui.js':'public/ui.js','/style.css':'public/style.css','/logo.svg':'public/logo.svg',
  '/icons.svg':'node_modules/lucide-static/sprite.svg',
  '/inter.woff2':'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  '/mono.woff2':'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  '/xterm.js':'node_modules/@xterm/xterm/lib/xterm.mjs','/fit.js':'node_modules/@xterm/addon-fit/lib/addon-fit.mjs',
  '/xterm.css':'node_modules/@xterm/xterm/css/xterm.css','/marked.js':'node_modules/marked/lib/marked.esm.js','/purify.js':'node_modules/dompurify/dist/purify.es.mjs'
}
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',woff2:'font/woff2'}
export function checkAssets(){
  for(const file of Object.values(assets)){
    if(!mime[file.split('.').pop()]||!fs.statSync(path.join(root,file)).isFile())throw Error('Ressource invalide : '+file)
  }
}
const expiry=12*3600*1000
const cookie=req=>req.headers.cookie?.match(/(?:^|; *)relais_web=([a-zA-Z0-9_-]{43})(?:;|$)/)?.[1]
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
    allowExtended:settings.RELAIS_ALLOW_EXTENDED==='1',
    billingHelper:absolute('RELAIS_BILLING_HELPER'),usageDir:absolute('RELAIS_USAGE_DIR'),
    state:absolute('RELAIS_STATE_DIR',path.join(env.XDG_STATE_HOME||path.join(home,'.local/state'),'relais-web')),
    runtime:absolute('RELAIS_RUNTIME_DIR',path.join(env.XDG_RUNTIME_DIR||path.join(home,'.cache'),'relais-web'))}
  for(const file of [cfg.state,cfg.runtime,cfg.secondImages,cfg.billingHelper,agyHome,second,dsh])outsideSource(file)
  return cfg
}
async function body(req){
  let bytes=0
  const chunks=[]
  for await (const chunk of req) {
    bytes+=chunk.length
    if(bytes>12000)throw Error('Demande trop longue.')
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
    const line=[date.slice(11,19),req?.socket.remoteAddress||'local',req?.headers['user-agent']||'relais',step,detail].map(info).join(' | ')
    const write=fs.promises.appendFile(path.join(logs,date.slice(0,10)+'.log'),line+'\n',
      {mode:0o600,flag:fs.constants.O_APPEND|fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW})
      .catch(err=>console.error('Journal inaccessible',err.code)).finally(()=>pendingWrites.delete(write))
    pendingWrites.add(write)
  }
  const workspace=new Workspace(cfg,log)
  const tickets=new Map(), sessions=new Map(), wss=new WebSocketServer({noServer:true,maxPayload:maxText+imageLimits.bytes+1,perMessageDeflate:false})
  let host,origin
  const same=req=>req.headers.host===host&&req.socket.remoteAddress==='127.0.0.1'&&
    !Object.keys(req.headers).some(key=>key==='forwarded'||key.startsWith('x-forwarded-'))
  const source=req=>same(req)&&req.headers.origin===origin&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin')
  function authorized(req,proof) {
    const session=sessions.get(cookie(req))
    if(!session||session.until<Date.now()||session.proof!==proof)return false
    return true
  }
  function logout(id) {
    sessions.delete(id)
    for(const ws of wss.clients)if(ws.sid===id)ws.close(4001,'Session fermée')
  }
  function removeTicket(key){
    const t=tickets.get(key)
    if(t){tickets.delete(key);fs.rmSync(t.file,{force:true})}
  }
  const sweep=setInterval(()=>{
    for(const [k,v] of tickets)if(v.until<Date.now())removeTicket(k)
    for(const [k,v] of sessions)if(v.until<Date.now())logout(k)
    for(const client of wss.clients){
      if(client.unanswered){client.terminate();continue}
      client.unanswered=true;client.ping()
    }
  },15000).unref()
  const server=http.createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:8000},async(req,res)=>{
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' blob:; connect-src 'self' ws://"+host+"; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'")
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()')
    if(!same(req))return send(403,{error:'Accès local uniquement.'})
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
    if(req.method!=='POST'||!['/api/pair','/api/rpc'].includes(req.url))return send(404,{error:'Introuvable.'})
    if(!source(req)||req.headers['content-type']!=='application/json')return send(403,{error:'Origine non autorisée.'})
    if(req.url!=='/api/pair'&&!authorized(req,req.headers['x-relais']))return send(401,{error:'Navigateur verrouillé.'})
    let b
    try { b=await body(req); if(!b||Array.isArray(b)||typeof b!=='object')throw Error() }
    catch{return send(400,{error:'Requête invalide.'})}
    if(req.url==='/api/pair'){
      const ticket=tickets.get(b.ticket)
      if(!ticket||ticket.until<Date.now())return send(401,{error:'Lien de démarrage expiré.'})
      removeTicket(b.ticket)
      if(authorized(req,req.headers['x-relais']))return send(200,{proof:req.headers['x-relais']})
      if(cookie(req))logout(cookie(req))
      const sid=token(),proof=token()
      sessions.set(sid,{until:Date.now()+expiry,proof})
      res.setHeader('Set-Cookie','relais_web='+sid+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age='+expiry/1000)
      log('déverrouillage','200',req)
      return send(200,{proof})
    }
    if(typeof b.op!=='string')return send(400,{error:'Action inconnue.'})
    if(b.op==='lock'){
      logout(cookie(req))
      res.setHeader('Set-Cookie','relais_web=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0')
      log('verrouillage','200',req)
      return send(200,true)
    }
    const request=workspace.rpc(b)
    pendingRequests.add(request)
    try{
      const data=await request
      if(!['state','messages'].includes(b.op))log('interface',b.op+' 200',req)
      send(200,data)
    } catch(e) {
      log('erreur','rpc '+(e.code||'400'),req)
      send(400,{error:e.code?'Action impossible. Vérifie le dossier et l’outil.':String(e.message).slice(0,180)})
    } finally {pendingRequests.delete(request)}
  })
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/api/socket'||!source(req)||!(sessions.get(cookie(req))?.until>Date.now())) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return
    }
    wss.handleUpgrade(req,socket,head,ws=>{
      ws.sid=cookie(req)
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
            clearTimeout(authTimeout)
            term.subscribe(ws)
            log('terminal','connexion '+term.options.tool,req)
            return
          }
          if(!authorized(req,proof))return ws.close(4001)
          if(term.dead)return ws.close(4004)
          if(term.inserting&&!['view','resize'].includes(b.op))throw Error('Ajout des images en cours.')
          switch(b.op) {
            case 'view':term.view(ws,b.raw===true,b.cols,b.rows);break
            case 'resize':term.resize(ws,b.cols,b.rows);break
            case 'input':if(term.owner===ws)term.input(b.data);break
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
  })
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
  log('prêt','boucle locale')
  const refresh=setInterval(()=>{if(workspace.terms.size)workspace.refresh().catch(()=>log('erreur','lecture'))},4000).unref()
  return {origin,pipe,workspace,close:async()=>{
    clearInterval(sweep);clearInterval(refresh)
    for(const key of tickets.keys())removeTicket(key)
    for(const client of wss.clients)client.terminate()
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
