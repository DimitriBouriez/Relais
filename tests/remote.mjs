// A disposable HTTPS endpoint, a fake Serve identity and Chromium's virtual
// authenticator. The resolver is pinned to loopback, even for the test RP.
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {createHash,createPublicKey} from 'node:crypto'
import {once} from 'node:events'
import fs from 'node:fs'
import {join} from 'node:path'
import http from 'node:http'
import https from 'node:https'
import {chromium} from 'playwright'
import {serve} from '../app/server.mjs'
import {ticket,privateFixture} from './fixture.mjs'

const f=privateFixture()
const key=join(f.cfg.home,'test.key'),cert=join(f.cfg.home,'test.pem')
execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes',
  '-days','1','-subj','/CN='+f.host,'-addext','subjectAltName=DNS:'+f.host,'-keyout',key,'-out',cert],{stdio:'ignore'})
const pin=createHash('sha256').update(createPublicKey(fs.readFileSync(cert)).export({type:'spki',format:'der'})).digest('base64')
const proxy=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)})
const clients=new Set()
proxy.on('connection',s=>{clients.add(s);s.on('close',()=>clients.delete(s))})
function forward(req){
  const headers={...req.headers,...f.headers,origin:req.headers.origin||'null'}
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
  assert(await phone.locator(devicePanel).isHidden())
  assert.equal(await phone.locator('#linkLabel').innerText(),'Tailscale')
  const cookie=(await phone.context().cookies()).find(c=>c.name==='__Host-relais')
  assert(cookie?.secure&&cookie.httpOnly&&cookie.sameSite==='Strict'&&cookie.path==='/')
  const check=op=>phone.evaluate(async op=>{
    const r=await fetch('/api/rpc',{method:'POST',headers:{'Content-Type':'application/json',
      'X-Relais':JSON.parse(localStorage.getItem('relais.proof'))},body:JSON.stringify(op)})
    return r.status
  },op)
  assert.equal(await check({op:'devices',action:'list'}),400)
  assert.equal(await check({op:'start',tool:'codex',full:true,confirmFull:true}),400)
  await visible(desktop,'[data-remove]')
  await desktop.locator('[data-act=cancel]').first().click()
  await phone.locator('a.record').first().click()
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
  const file=join(f.cfg.state,'devices.json')
  assert.equal(fs.statSync(file).mode&0o777,0o600)
  await app.close()
  app=await serve(f.cfg)
  await phone.reload()
  await act()
  await visible(phone,'#threadBar .threadTitle')
  assert.equal(phone.url(),thread)
  await openPC()
  await visible(desktop,'[data-remove]')
  const t=await app.workspace.rpc({op:'start',tool:'codex',id:f.ids[0],full:true,confirmFull:true})
  await phone.waitForFunction(()=>document.querySelector('#actionHint').textContent.includes('réservés au PC'))
  assert(await phone.locator('#compose').isHidden())
  assert.equal(await check({op:'stop',key:t.key,confirm:true}),400)
  await app.workspace.rpc({op:'start',tool:'codex',id:f.ids[5]})
  await phone.goto(origin+'/#'+f.ids[5])
  await phone.waitForFunction(()=>document.querySelector('#plainScreen').textContent.includes('Terminal de test'))
  await desktop.locator('[data-remove]').click()
  await desktop.locator('[data-confirm]').click()
  await visible(phone,'#gate')
  assert.equal(await phone.locator('#messages').innerText(),'')
  assert.equal(await phone.evaluate(()=>localStorage.getItem('relais.proof')),null)
  assert.equal((await phone.reload()).status(),403)
  assert.equal(app.workspace.terms.size,2)
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),[])
  assert.deepEqual(errors,[])
  console.log('Private HTTPS, passkey registration, WSS, lock, restart and device revocation verified.')
}finally{
  await browser.close()
  for(const s of clients)s.destroy()
  proxy.close()
  await app.close()
  f.remove()
}
