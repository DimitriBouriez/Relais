// A disposable HTTPS endpoint, a fake Serve identity and Chromium's virtual
// authenticator. The resolver is pinned to loopback, even for the test RP.
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {createHash,createPublicKey,randomBytes,randomUUID} from 'node:crypto'
import {generateVAPIDKeys} from 'web-push'
import {setTimeout as delay} from 'node:timers/promises'
import {once} from 'node:events'
import fs from 'node:fs'
import {join} from 'node:path'
import http from 'node:http'
import https from 'node:https'
import {chromium} from 'playwright'
import {serve} from '../app/server.mjs'
import {ticket,privateFixture,display,showChat,preference,desktopOpens} from './fixture.mjs'

const f=privateFixture()
const key=join(f.cfg.home,'test.key'),cert=join(f.cfg.home,'test.pem')
execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes',
  '-days','1','-subj','/CN='+f.host,'-addext','subjectAltName=DNS:'+f.host,'-keyout',key,'-out',cert],{stdio:'ignore'})
const pin=createHash('sha256').update(createPublicKey(fs.readFileSync(cert)).export({type:'spki',format:'der'})).digest('base64')
const proxy=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)})
const clients=new Set()
proxy.on('connection',s=>{clients.add(s);s.on('close',()=>clients.delete(s))})
function forward(req){
  const headers={...req.headers,...f.headers}
  if(req.headers.origin)headers.origin=req.headers.origin
  else delete headers.origin
  return http.request({socketPath:f.socket,path:req.url,method:req.method,headers,agent:false})
}
proxy.on('request',(req,res)=>{
  const conn=forward(req)
  conn.on('error',()=>res.destroy())
  conn.on('response',out=>{res.writeHead(out.statusCode,out.headers);out.pipe(res)})
  req.pipe(conn)
})
proxy.on('upgrade',(req,socket,head)=>{
  const conn=forward(req)
  conn.on('error',()=>socket.destroy())
  conn.on('response',()=>socket.destroy())
  conn.on('upgrade',(res,up,chunk)=>{
    socket.write('HTTP/1.1 101 Switching Protocols\r\n')
    for(const [name,v] of Object.entries(res.headers))socket.write(name+': '+v+'\r\n')
    socket.write('\r\n')
    if(head.length)up.write(head)
    if(chunk.length)socket.write(chunk)
    up.on('error',()=>socket.destroy())
    socket.on('error',()=>up.destroy())
    socket.pipe(up).pipe(socket)
  })
  conn.end()
})
proxy.listen(0,'127.0.0.1')
await once(proxy,'listening')
const browser=await chromium.launch({args:['--no-proxy-server','--ignore-certificate-errors-spki-list='+pin,
  '--host-resolver-rules=MAP '+f.host+' 127.0.0.1:'+proxy.address().port+', MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
const desktop=await browser.newPage({locale:'fr-FR',viewport:{width:1280,height:840}})
const phone=await browser.newPage({locale:'fr-FR',viewport:{width:360,height:770},isMobile:true,hasTouch:true})
const errors=[]
for(const page of [phone,desktop]){
  page.setDefaultTimeout(7500)
  page.on('pageerror',e=>errors.push(e.message))
}
const cdp=await phone.context().newCDPSession(phone)
await cdp.send('WebAuthn.enable')
await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
  hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
const origin='https://'+f.host
const devicePanel='[data-act=devices]'
const act=()=>phone.locator('.unlockBody [type=submit]').click()
const visible=async(page,selector)=>page.locator(selector).first().waitFor()
const isPrivate=async()=>assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
const sent=[]
let expired=false
f.cfg.sendPush=async(_sub,data)=>{
  if(expired)throw Object.assign(Error('Retired subscription'),{statusCode:410})
  sent.push(JSON.parse(data))
  return {statusCode:201}
}
async function nextNotification(){
  for(let i=0;i<60&&!sent.length;i++)await delay(60)
  assert(sent.length,'Expected an alert')
  return sent.shift()
}
// A disposable poster and a short silent video. No host files or external URLs.
const poster=join(f.directory,'poster 1.png')
fs.writeFileSync(poster,await desktop.screenshot())
const clip=await desktop.evaluate(async()=>{
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  const stream=canvas.captureStream(12),recorder=new MediaRecorder(stream,{mimeType:'video/webm'})
  const blob=new Promise(resolve=>recorder.ondataavailable=e=>resolve(e.data))
  recorder.start()
  for(let i=0;i<5;i++){
    ctx.fillRect(i*30,0,20,20)
    await new Promise(resolve=>setTimeout(resolve,110))
  }
  recorder.stop()
  return [...new Uint8Array(await (await blob).arrayBuffer())]
})
fs.writeFileSync(join(f.directory,'tour.webm'),Buffer.from(clip))
const mediaText='[Affiche](file://'+encodeURI(poster)+') et ~/Projects/atlas/tour.webm\n\n[Visuel absent](file://'+f.directory+'/missing.png)'
fs.appendFileSync(f.folders[f.ids[0]],JSON.stringify({type:'response_item',payload:{
  type:'message',role:'assistant',content:[{type:'output_text',text:mediaText}]}})+'\n')
f.cfg.preferExtended=true
f.cfg.keepLocalSession=true
f.cfg.openLocalHtml=true
const openedFiles=desktopOpens(f.cfg)
let app=await serve(f.cfg)
async function openPC(){
  await desktop.goto(app.origin+'/#ouvrir='+await ticket(app))
  await desktop.locator(devicePanel).click()
  await visible(desktop,'.deviceBody')
}
try{
  await openPC()
  await desktop.locator('[data-add]').first().click()
  await visible(desktop,'canvas')
  const code=(await desktop.locator('.manualDevice strong').innerText()).replace(' ','')
  assert.match(code,/^\d{8}$/)
  const first=await phone.goto(origin)
  assert.equal(first.status(),200)
  await visible(phone,'.unlockBody input')
  await isPrivate()
  await phone.locator('.unlockBody input').fill(code)
  await act()
  await phone.getByRole('heading',{name:'Appareil associé'}).waitFor()
  assert.equal(await phone.locator('#shell').isVisible(),false)
  await act()
  await visible(phone,'a.record')
  await isPrivate()
  await phone.locator('.reveal').click()
  await visible(phone,'#linkLabel')
  assert(await phone.locator(devicePanel).isHidden())
  assert.equal(await phone.locator('#linkLabel').innerText(),'Tailscale')
  const cookie=(await phone.context().cookies()).find(c=>c.name==='__Host-relais')
  assert(cookie?.secure&&cookie.httpOnly&&cookie.sameSite==='Strict'&&cookie.path==='/')
  const remaining=cookie.expires-Date.now()/1000
  assert(remaining>3500&&remaining<=3602)
  const check=op=>phone.evaluate(async op=>{
    const r=await fetch('/api/rpc',{method:'POST',headers:{'Content-Type':'application/json',
      'X-Relais':JSON.parse(localStorage.getItem('relais.proof'))},body:JSON.stringify(op)})
    return r.status
  },op)
  assert.equal(await check({op:'devices',action:'list'}),400)
  assert.equal(await check({op:'start',tool:'codex',full:true,confirmFull:true}),400)
  assert(!fs.existsSync(join(f.cfg.state,'push-keys.json')))
  // Private Chromium profiles can deny the OS prompt. Simulate consent and the
  // push provider but keep Chromium's actual service worker registration.
  await phone.addInitScript(()=>Object.defineProperty(Notification,'permission',{value:'granted'}))
  await phone.evaluate(sub=>{
    Object.defineProperty(Notification,'permission',{get:()=>window.consent||'default'})
    Notification.requestPermission=async()=>window.consent='granted'
    PushManager.prototype.getSubscription=async()=>({unsubscribe:async()=>window.retired=true})
    PushManager.prototype.subscribe=async options=>{
      if(options.applicationServerKey?.length!==65||!options.userVisibleOnly)throw Error('Missing push options')
      return sub
    }
  },{endpoint:'https://fcm.googleapis.com/fcm/send/'+randomUUID(),
    keys:{p256dh:generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')}})
  await preference(phone,'notifications')
  assert(await phone.locator('[data-act=sound]').evaluate(el=>el.hidden))
  await isPrivate()
  assert.equal(await phone.evaluate(()=>Notification.permission),'default')
  await phone.locator('#dialog [type=submit]').click()
  await phone.locator('.bell.enabled,.formError:not([hidden])').first().waitFor({state:'attached'})
  assert.equal(await phone.locator('.formError').textContent(),'')
  assert.equal(await phone.evaluate(()=>Notification.permission),'granted')
  assert.equal(await phone.evaluate(()=>window.retired),true)
  assert.equal(phone.context().serviceWorkers().length,1)
  await preference(phone,'notifications')
  await phone.locator('#dialog footer .lightBtn').click()
  assert.deepEqual(await nextNotification(),{test:true})
  await phone.locator('#dialog header button').click()
  await visible(desktop,'[data-remove]')
  await desktop.locator('[data-act=cancel]').first().click()
  const downloads=[]
  phone.on('request',req=>{if(req.url().startsWith(origin+'/api/media/'))downloads.push(req.url())})
  await phone.locator('a.record').first().click()
  await visible(phone,'.mediaLink')
  await phone.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async text=>{window.copiedPath=text}
  }}))
  const paths=phone.locator('.mediaActions').getByRole('button',{name:'Copier le chemin'})
  assert.equal(await paths.count(),3)
  await paths.nth(1).tap()
  assert.equal(await phone.evaluate(()=>window.copiedPath),join(f.directory,'tour.webm'))
  await paths.first().press('Enter')
  assert.equal(await phone.evaluate(()=>window.copiedPath),poster)
  assert(!await phone.locator('#dialog').isVisible())
  await isPrivate()
  assert.equal(downloads.length,0)
  await phone.getByRole('button',{name:'Affiche',exact:true}).click()
  await visible(phone,'.mediaStage img')
  assert.equal(await phone.locator('.mediaStage img').evaluate(img=>img.naturalWidth),1280)
  assert(!downloads[0].includes('poster'))
  await phone.locator('[data-act=zoom]').click()
  assert(await phone.locator('.mediaStage').evaluate(el=>el.scrollWidth>el.clientWidth))
  await phone.locator('[data-act=next]').click()
  await visible(phone,'.mediaStage video')
  assert(await phone.locator('.mediaStage video').evaluate(el=>el.controls&&el.playsInline&&el.videoWidth>0))
  await phone.locator('.mediaFrame [data-act=copyPath]').click()
  assert.equal(await phone.evaluate(()=>window.copiedPath),join(f.directory,'tour.webm'))
  await isPrivate()
  await phone.locator('[data-act=next]').click()
  await phone.locator('.mediaStage p').filter({hasText:'indisponible'}).waitFor()
  await phone.keyboard.press('Escape')
  await phone.locator('.mediaFrame').waitFor({state:'detached'})
  await phone.locator('[data-act=send]').click()
  assert.equal(await phone.locator('[name=rights] option[value=full]').count(),0)
  await phone.locator('#dialog [type=submit]').click()
  await phone.waitForFunction(()=>document.querySelector('#plainScreen').textContent.includes('Terminal de test'))
  const thread=phone.url()
  assert(thread.startsWith(origin+'/#codex:'))
  assert.equal(app.workspace.terms.size,1)
  await phone.locator('.reveal').click()
  await phone.locator('[data-act=lock]').click()
  await phone.locator('#dialog [type=submit]').click()
  await visible(phone,'.unlockBody [type=submit]')
  assert.equal(app.workspace.terms.size,1)
  await phone.goto('about:blank')
  const {question}=await nextNotification()
  assert(question&&question===app.workspace.term(f.ids[0]).question)
  await phone.goto(origin+'/#question='+question)
  await visible(phone,'.unlockBody [type=submit]')
  assert(await phone.locator('#shell').isHidden())
  await act()
  await visible(phone,'#threadBar .threadTitle')
  assert.equal(phone.url(),thread)
  await phone.locator('.reveal').click()
  await phone.locator('[data-act=lock]').click()
  await phone.locator('#dialog [type=submit]').click()
  await visible(phone,'.unlockBody [type=submit]')
  const file=join(f.cfg.state,'devices.json')
  assert.equal(fs.statSync(file).mode&0o777,0o600)
  await app.close()
  app=await serve(f.cfg)
  await phone.reload()
  await act()
  await visible(phone,'#threadBar .threadTitle')
  assert.equal(phone.url(),thread)
  await phone.locator('.bell.enabled').waitFor({state:'attached'})
  await openPC()
  await visible(desktop,'[data-remove]')
  const t=await app.workspace.rpc({op:'start',tool:'codex',id:f.ids[0],full:true,confirmFull:true})
  await phone.waitForFunction(()=>document.querySelector('#actionHint').textContent.includes('Lecture seule sur cet appareil'))
  assert(await phone.locator('#compose').isHidden())
  assert.equal(await check({op:'stop',key:t.key,confirm:true}),400)
  assert.deepEqual(await nextNotification(),{pc:true})
  assert(await phone.locator('#questionCount').evaluate(el=>el.hidden))
  const elevated={op:'start',tool:'codex',id:f.ids[0],full:true,confirmFull:true}
  assert.equal(await check({op:'confirmExtended',action:'begin',request:elevated}),400)
  const changeDevice=async()=>{
    await desktop.locator('[data-extended]').click()
    await desktop.locator('[data-confirm]').click()
    await visible(phone,'.unlockBody [type=submit]')
    await act()
    await visible(phone,'#threadBar .threadTitle')
    assert.equal(phone.url(),thread)
  }
  await changeDevice()
  await showChat(phone)
  await visible(phone,'#compose .hotkey')
  await phone.locator('[data-act=new]:visible').first().click()
  await visible(phone,'#dialog [name=rights]')
  assert.equal(await phone.locator('#dialog [name=rights]').inputValue(),'full')
  assert.match(await phone.locator('#rightText').innerText(),/clé d’accès/)
  const cancelPasskey=()=>phone.evaluate(()=>{
    const real=navigator.credentials.get.bind(navigator.credentials)
    navigator.credentials.get=async()=>{
      navigator.credentials.get=real
      throw new DOMException('Canceled','NotAllowedError')
    }
  })
  await cancelPasskey()
  await phone.locator('#dialog [type=submit]').click()
  await visible(phone,'.formError:not([hidden])')
  assert.equal(app.workspace.terms.size,1)
  assert.equal(app.workspace.term(f.ids[0]).key,t.key)
  await phone.keyboard.press('Escape')
  assert.equal(await check({op:'devices',action:'extended',enabled:true,confirm:true}),400)
  assert.equal(await check({...elevated,approved:true,extended:true}),400)
  assert.equal(await check({op:'confirmExtended',action:'begin',request:{op:'stop',confirmFull:true}}),400)
  await phone.locator('#compose .hotkey').click()
  await phone.waitForFunction(()=>document.querySelector('#plainScreen').textContent.includes('Question 1 sur 2'))
  const current=app.workspace.term(f.ids[0])
  assert.equal(current.key,t.key)
  await display(current,'Prêt\n./tour.webm')
  const videoTab=phone.context().waitForEvent('page',{timeout:7500})
  await phone.locator('#plainScreen .terminalLink').tap()
  const movie=await videoTab
  await movie.waitForFunction(()=>document.querySelector('video')?.videoWidth>0,null,{timeout:7500})
  assert(movie.url().startsWith(origin+'/api/file/'))
  await movie.close()
  fs.writeFileSync(join(f.directory,'page.htm'),'<!doctype html><title>Aperçu</title><script>document.title="Original"</script>')
  await display(current,'Prêt\n./page.htm')
  const htmlLink=phone.locator('#plainScreen .terminalLink').filter({hasText:'page.htm'})
  const ref=(await htmlLink.getAttribute('href')).split('/').pop()
  assert.equal(await check({op:'openHtml',ref}),400)
  const htmlTab=phone.context().waitForEvent('page',{timeout:7500})
  await htmlLink.tap()
  const preview=await htmlTab
  await preview.waitForLoadState()
  assert.equal(await preview.title(),'Aperçu')
  assert.deepEqual(openedFiles(),[])
  await preview.close()
  await display(current,'Waiting for input')
  assert.deepEqual(await nextNotification(),{question:current.question})
  await display(current,'Prêt')
  const idle=join(f.cfg.home,'idle')
  fs.writeFileSync(idle,'')
  const approvals=[]
  phone.on('response',res=>{
    if(!res.ok()||!res.url().endsWith('/api/rpc'))return
    const data=res.request().postDataJSON()
    if(data.op==='confirmExtended'&&data.action==='finish')approvals.push(data)
  })
  const changeMode=async mode=>{
    await phone.setViewportSize({width:360,height:587})
    await phone.locator('.accessPick').click()
    const option=phone.locator('input[name=access][value='+mode+']')
    await option.check()
    await option.evaluate(input=>{
      const box=input.closest('label').getBoundingClientRect(),body=input.closest('.formBody').getBoundingClientRect()
      if(box.top<body.top-1||box.bottom>body.bottom+1)throw Error('Permission details clipped')
    })
    await phone.locator('#dialog [type=submit]').click()
    await phone.locator('#dialog').waitFor({state:'hidden'})
    assert.equal(app.workspace.term(f.ids[0]).info().access,mode)
  }
  await changeMode('normal')
  await showChat(phone)
  assert.equal(approvals.length,0)
  const standard=app.workspace.term(f.ids[0])
  assert.equal(await check({op:'permissions',key:standard.key,from:'normal',mode:'full',confirmFull:true,confirmRestart:true}),400)
  await changeMode('full')
  await phone.setViewportSize({width:360,height:770})
  assert.equal(approvals.length,1)
  assert.equal(await check(approvals[0]),400)
  assert.equal(await check({op:'stop',key:app.workspace.term(f.ids[0]).key,confirm:true}),200)
  await phone.locator('#compose .resumeBtn').click()
  assert.equal(await phone.locator('select[name=rights]').inputValue(),'normal')
  await phone.locator('select[name=rights]').selectOption('full')
  assert.match(await phone.locator('#rightText').innerText(),/clé d’accès/)
  await cancelPasskey()
  await phone.locator('#dialog [type=submit]').click()
  await visible(phone,'.formError:not([hidden])')
  assert.equal(app.workspace.terms.size,0)
  await phone.locator('#dialog [type=submit]').click()
  await phone.locator('#dialog').waitFor({state:'hidden'})
  assert.equal(approvals.length,2)
  assert(app.workspace.term(f.ids[0]).options.full)
  await changeDevice()
  await phone.waitForFunction(()=>document.querySelector('#actionHint').textContent.includes('Lecture seule sur cet appareil'))
  assert(await phone.locator('#compose').isHidden())
  assert.equal(await check(approvals[1]),400)
  fs.unlinkSync(idle)
  await app.workspace.rpc({op:'start',tool:'codex',id:f.ids[5]})
  await phone.goto(origin+'/#'+f.ids[5])
  await phone.waitForFunction(()=>document.querySelector('#plainScreen').textContent.includes('Terminal de test'))
  await phone.locator('#termSelect:enabled').tap()
  assert.match(await phone.locator('#copyText').inputValue(),/Terminal de test/)
  const normal=app.workspace.term(f.ids[5])
  assert.deepEqual(await nextNotification(),{question:normal.question})
  await display(normal,'Prêt')
  expired=true
  assert.equal(await check({op:'push',action:'test',confirm:true}),400)
  await phone.locator('.bell.enabled').waitFor({state:'detached'})
  expired=false
  await desktop.locator('[data-remove]').click()
  await desktop.locator('[data-confirm]').click()
  await visible(phone,'#gate')
  assert.equal(await phone.locator('#messages').innerText(),'')
  assert.equal(await phone.locator('#copyText').inputValue(),'')
  assert.equal(await phone.locator('.xterm-screen').count(),0)
  assert.equal(await phone.evaluate(()=>localStorage.getItem('relais.proof')),null)
  assert.equal((await phone.reload()).status(),403)
  assert.equal(app.workspace.terms.size,2)
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),[])
  await display(normal,'Waiting for input')
  assert(normal.question)
  await delay(1600)
  assert.deepEqual(sent,[])
  assert.deepEqual(errors,[])
  console.log('Private HTTPS, media, passkeys, permissions, WSS, push, restart and revocation verified.')
}finally{
  await browser.close()
  for(const s of clients)s.destroy()
  proxy.close()
  await app.close()
  f.remove()
}
