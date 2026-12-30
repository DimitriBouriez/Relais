import test from 'node:test'
import {strict as assert} from 'node:assert'
import http from 'node:http'
import fs from 'node:fs'
import {join} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {generateRequestDetails,generateVAPIDKeys} from 'web-push'
import {Push} from '../app/push.mjs'
import {localCfg,serve} from '../app/server.mjs'
import {network,identify} from '../app/tailnet.mjs'
import {Devices} from '../app/devices.mjs'
import {fixture,privateFixture,ticket,withDsh} from './fixture.mjs'

async function setup(t,tools=f=>f){
  const f=tools(privateFixture())
  const a=await serve(f.cfg)
  t.after(async()=>{await a.close();f.remove()})
  const headers={Origin:a.origin,'Content-Type':'application/json'}
  const local=(b,path='rpc')=>fetch(a.origin+'/api/'+path,{method:'POST',headers,body:JSON.stringify(b)})
  const p=await local({ticket:await ticket(a)},'pair')
  headers.Cookie=p.headers.get('set-cookie').split(';')[0]
  headers['X-Relais']=(await p.json()).proof
  async function admin(action,options={}){
    const res=await local({op:'devices',action,...options})
    assert.equal(res.status,200)
    return res.json()
  }
  function remote(b,options={},path='/api/device'){
    return new Promise((ok,fail)=>{
      const req=http.request({socketPath:f.socket,method:b?'POST':'GET',path,headers:{...f.headers,...options}},res=>{
        let data=''
        res.on('data',d=>data+=d)
        res.on('end',()=>ok({status:res.statusCode,headers:res.headers,data}))
      })
      req.on('error',fail)
      req.end(b?JSON.stringify(b):null)
    })
  }
  return {...f,...a,local,admin,remote,auth:headers}
}

test('Remote access is opt-in and does not change the local listener',async t=>{
  const f=fixture()
  assert.equal(localCfg({HOME:f.cfg.home}).tailscale,false)
  assert.equal(localCfg({HOME:f.cfg.home,RELAIS_TAILSCALE:'true'}).tailscale,false)
  assert.equal(localCfg({HOME:f.cfg.home,RELAIS_TAILSCALE:'1'}).tailscale,true)
  const a=await serve(f.cfg)
  t.after(async()=>{await a.close();f.remove()})
  assert(!fs.existsSync(join(f.cfg.runtime,'private.sock')))
  assert.match(a.origin,/^http:\/\/127\.0\.0\.1:/)
  assert.equal((await fetch(a.origin,{headers:{'Tailscale-User-Login':'owner@example.org'}})).status,403)
})

test('Only the dedicated Serve mount, same owner and exact node address match',t=>{
  const f=privateFixture()
  t.after(f.remove)
  const read=()=>network(f.status,f.route,f.socket)
  const sender=(headers={},socket={})=>identify(read(),{headers:{...f.headers,...headers},socket})
  assert.equal(sender().id,'phone')
  assert.equal(sender({'x-forwarded-for':f.phone.TailscaleIPs[1]}).id,'phone')
  assert(!sender({}, {remoteAddress:'127.0.0.1'}))
  for(const headers of [{host:f.host},{'x-forwarded-for':'100.64.0.2, 100.64.0.3'},{'x-forwarded-proto':'http'},
      {'tailscale-user-login':'other@example.org'},{'x-forwarded-host':'other.example.ts.net'},
      {'tailscale-funnel-request':'?1'},{forwarded:'for=unknown'}])assert(!sender(headers))
  f.phone.UserID=2
  assert(!sender())
  f.phone.UserID=1
  f.phone.Tags=['tag:test']
  assert(!sender())
  delete f.phone.Tags
  f.route.AllowFunnel={[f.host+':443']:true}
  assert.equal(read().error,'funnel')
  delete f.route.AllowFunnel
  f.route.Web[f.host+':443'].Handlers['/other']={Text:'demo'}
  assert.equal(read().error,'route')
  f.status.Self.Online=false
  assert.equal(read().error,'offline')
})

test('Pairing codes are local-only, cancelable, device-bound and rate limited',async t=>{
  const a=await setup(t)
  assert.equal((await a.local({op:'push',action:'key'})).status,400)
  assert(!fs.existsSync(join(a.cfg.state,'push-keys.json')))
  assert.equal(fs.statSync(a.socket).mode&0o777,0o600)
  const own=await a.local({op:'config'})
  assert((await own.json()).manageDevices)
  assert.equal((await a.local({action:'status'},'device')).status,404)
  assert.equal((await a.remote(null,{},'/')).status,403)
  const grant=await a.admin('invite',{id:'phone'})
  assert.match(grant.code,/^\d{8}$/)
  assert(grant.pixels.length>16)
  const result=await a.admin('list')
  assert.equal(result.active,grant.ref)
  assert(!('code' in result)&&!('pixels' in result))
  const read=await a.remote(null,{},'/')
  assert.equal(read.status,200)
  assert(read.headers['content-security-policy'].includes('wss://'+a.host))
  const req={action:'register',code:grant.code}
  assert.equal((await a.remote(req,{'x-forwarded-for':a.laptop.TailscaleIPs[0]})).status,403)
  assert.equal((await a.remote(req,{origin:a.origin})).status,403)
  assert.equal((await a.remote(req,{},'/api/pair')).status,404)
  const stolen={cookie:a.auth.Cookie,'x-relais':a.auth['X-Relais']}
  assert.equal((await a.remote({op:'push',action:'key'},stolen,'/api/rpc')).status,401)
  assert.equal((await a.remote({op:'state'},stolen,'/api/rpc')).status,401)
  const start=await a.remote(req)
  assert.equal(start.status,200)
  const {options}=JSON.parse(start.data)
  assert.equal(options.rp.id,a.host)
  assert.equal(options.authenticatorSelection.userVerification,'required')
  await a.admin('cancel',{ref:grant.ref})
  assert.equal((await a.remote(req)).status,403)
  const next=await a.admin('invite',{id:'phone'})
  for(let i=0;i<5;i++)assert.equal((await a.remote({action:'register',code:'wrong'})).status,403)
  assert.equal((await a.remote({...req,code:next.code})).status,403)
  assert.equal((await a.admin('list')).active,undefined)
  assert.equal(fs.existsSync(join(a.cfg.state,'devices.json')),false)
})

test('Push is opt-in per paired device, sends no transcript and expires independently of login',async t=>{
  const f=privateFixture()
  t.after(f.remove)
  const site=network(f.status,f.route,f.socket).site
  const phone={site,id:'phone',user:'demo',credential:'token',publicKey:'demo',counter:0}
  const laptop={...phone,id:'laptop'}
  const devices=new Devices(f.cfg,()=>{})
  const deliveries=[],logs=[]
  f.cfg.sendPush=async(sub,data,opts)=>{
    const request=generateRequestDetails(sub,data,opts)
    deliveries.push({data:JSON.parse(data),encrypted:!request.body.includes(data),ttl:opts.TTL})
    return {statusCode:201}
  }
  const push=new Push(f.cfg,devices,(...e)=>logs.push(e))
  const term={title:'Test title',id:'example',question:randomUUID()}
  const scope={remoteAllowed:()=>true}
  await assert.rejects(push.manage(phone,{action:'key'}))
  devices.save([phone,laptop])
  await push.notify(term,scope)
  assert(!fs.existsSync(push.file))
  const keys=await push.manage(phone,{action:'key'})
  assert.deepEqual(Object.keys(keys),['publicKey'])
  assert.equal(fs.statSync(push.file).mode&0o777,0o600)
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/'+randomUUID(),
    keys:{p256dh:generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')}}
  const enable={...keys,confirm:true,action:'enable',subscription:sub}
  await assert.rejects(push.manage(phone,{...enable,confirm:false}))
  await assert.rejects(push.manage(phone,{...enable,publicKey:'stale'}))
  for(const endpoint of ['https://example.org/'+randomUUID(),sub.endpoint+'/more',sub.endpoint+'?extra=1'])
    await assert.rejects(push.manage(phone,{...enable,subscription:{...sub,endpoint}}))
  await assert.rejects(push.manage(phone,{...enable,subscription:{...sub,keys:{}}}))
  await push.manage(phone,{...enable,subscription:{...sub,extra:'drop'}})
  assert.deepEqual(new Devices(f.cfg,()=>{}).enrolled(phone).push,sub)
  await assert.rejects(push.manage(laptop,enable))
  await assert.rejects(push.manage(laptop,{action:'test',confirm:true}))
  assert(!JSON.stringify(await devices.manage({action:'list'})).includes(sub.endpoint))
  await push.notify(term,scope)
  await push.notify(term,{remoteAllowed:()=>false})
  assert.deepEqual(deliveries,[
    {data:{question:term.question},encrypted:true,ttl:180},
    {data:{pc:true},encrypted:true,ttl:180}
  ])
  f.phone.Expired=true
  await push.notify(term,scope)
  delete f.phone.Expired
  const pending=push.notify(term,scope)
  term.question=randomUUID()
  await pending
  assert.equal(deliveries.length,2)
  await push.manage(laptop,{...enable,subscription:{...sub,endpoint:'https://fcm.googleapis.com/fcm/send/'+randomUUID()}})
  devices.save(devices.records.map(r=>({...r,extended:r.id==='phone'})))
  await push.notify(term,{remoteAllowed:(t,extended)=>t===term&&extended})
  assert.deepEqual(deliveries.slice(2).map(d=>d.data),[{question:term.question},{pc:true}])
  await push.manage(laptop,{action:'disable',confirm:true})
  push.send=async()=>{throw Object.assign(Error(sub.endpoint),{statusCode:410})}
  await assert.rejects(push.manage(phone,{action:'test',confirm:true}),/Envoi impossible/)
  assert(!devices.enrolled(phone).push)
  assert(!JSON.stringify(logs).includes(sub.endpoint))
  await push.manage(phone,enable)
  await push.manage(phone,{action:'disable',confirm:true})
  assert(!devices.enrolled(phone).push)
  fs.writeFileSync(push.file,'invalid data')
  await assert.rejects(push.manage(phone,{action:'key'}),/Clés de notification/)
})

test('A notification opens only Relais, with a temporary marker for accessible questions',async()=>{
  const handlers={},opened=[],alerts=[],messages=[]
  const origin='https://demo.example.org'
  const tabs=[{url:'https://other.example.org/'}]
  const self={location:{origin},navigator:{language:'fr-FR'},
    addEventListener:(name,fn)=>handlers[name]=fn,
    registration:{showNotification:(title,options)=>alerts.push({title,...options})},
    clients:{matchAll:async()=>tabs,openWindow:path=>opened.push(path)}}
  runInNewContext(fs.readFileSync(new URL('../public/push-worker.js',import.meta.url),'utf8'),{self,URL})
  const click=async payload=>{
    let task
    const waitUntil=p=>task=p
    handlers.push({data:{json:()=>payload},waitUntil})
    await task
    const notification=alerts.pop()
    assert.equal(notification.title,'Relais')
    notification.close=()=>{}
    handlers.notificationclick({notification,waitUntil})
    await task
    return notification
  }
  const question=randomUUID()
  const restricted=await click({pc:true,question})
  assert.equal(restricted.body,'Réponse attendue sur le PC')
  assert(!JSON.stringify(restricted).includes(question))
  assert.equal((await click({question})).body,'Un terminal attend ta réponse.')
  await click({question:'https://other.example.org/'})
  assert.deepEqual(opened,['/','/#question='+question,'/'])
  tabs.push({url:origin+'/',focus:()=>messages.push('focus'),postMessage:m=>messages.push(m.question)})
  await click({question})
  await click({pc:true})
  assert.deepEqual(messages,['focus',question,'focus'])
})

test('Locking the issuing browser cancels the invitation and outstanding registration',async t=>{
  const a=await setup(t)
  const grant=await a.admin('invite',{id:'phone'})
  assert.equal((await a.remote({action:'register',code:grant.code})).status,200)
  assert.equal((await a.local({op:'lock'})).status,200)
  assert.equal((await a.remote({action:'status'})).status,403)
  assert.equal((await a.remote({action:'finish'})).status,403)
  assert.equal(fs.existsSync(join(a.cfg.state,'devices.json')),false)
})

test('Expired invitations and invalid private files fail closed',async t=>{
  const a=privateFixture()
  t.after(a.remove)
  const d=new Devices(a.cfg,()=>{})
  const invitation=await d.manage({action:'invite',id:'phone'})
  const peer=await d.identify({headers:a.headers,socket:{}})
  d.invite.until=Date.now()-1
  await assert.rejects(d.begin(peer,{action:'register',code:invitation.code}))
  assert.equal(await d.identify({headers:a.headers,socket:{}}),null)
  fs.symlinkSync(join(a.cfg.home,'absent'),join(a.cfg.state,'devices.json'))
  assert.throws(()=>new Devices(a.cfg,()=>{}))
})

test('Extended access is local, opt-in and specific to the enrolled device',async t=>{
  const f=privateFixture()
  t.after(f.remove)
  const site=network(f.status,f.route,f.socket).site,closed=[]
  const phone={site,id:'phone',added:100,user:'test',credential:'token',publicKey:'demo',counter:0}
  const laptop={...phone,id:'laptop'}
  const devices=new Devices(f.cfg,id=>closed.push(id))
  devices.save([phone,laptop])
  const grant={action:'extended',id:phone.id,added:phone.added,enabled:true,confirm:true}
  const disabled=new Devices({...f.cfg,allowExtended:false},()=>{})
  await assert.rejects(disabled.manage(grant))
  for(const change of [{added:1000},{confirm:false},{enabled:1},{id:'missing'}])
    await assert.rejects(devices.manage({...grant,...change}))
  assert(!devices.extended(phone))
  await devices.manage(grant)
  assert.deepEqual(closed,['phone'])
  assert(new Devices(f.cfg,()=>{}).extended(phone))
  assert(!new Devices({...f.cfg,allowExtended:false},()=>{}).extended(phone))
  assert(!devices.extended(laptop))
  assert(!devices.extended({...phone,site:'different'}))
  assert((await devices.manage({action:'list'})).records[0].extended)
  const owner={}
  await devices.begin({...phone,host:f.host},{action:'login'},{owner,request:{}})
  assert(devices.pending.has('phone'))
  devices.cancel(owner)
  assert(!devices.pending.has('phone'))
  f.status.Self.Online=false
  await devices.manage({...grant,enabled:false})
  assert.deepEqual(closed,['phone','phone'])
  assert(!devices.extended(phone))
  await assert.rejects(devices.manage(grant))
})

test('Ordinary remote clients cannot create, control or switch to elevated terminals',async t=>{
  const {workspace:w,ids}=await setup(t)
  assert.equal((await w.rpc({op:'config'})).preferExtended,false)
  assert.equal((await w.remoteRpc({op:'config'},{extended:true})).preferExtended,false)
  w.cfg.preferExtended=true
  assert.equal((await w.rpc({op:'config'})).preferExtended,true)
  const remote=b=>w.remoteRpc(b)
  const config=await remote({op:'config'})
  assert.equal(config.preferExtended,false)
  assert.equal((await w.remoteRpc({op:'config'},{extended:true})).preferExtended,true)
  assert.equal(config.allowExtended,false)
  assert(!config.profiles.codex.access.includes('auto'))
  assert((await w.rpc({op:'config'})).profiles.codex.access.includes('auto'))
  assert(!(await remote({op:'refresh'})).profiles.agy.access.includes('edits'))
  const start={op:'start',tool:'codex',id:ids[0]}
  await assert.rejects(remote({op:'devices',action:'invite'}))
  await assert.rejects(remote({...start,full:true,confirmFull:true}))
  const local=await w.rpc({...start,full:true,confirmFull:true})
  const state=await remote({op:'state'})
  assert.equal(state.live.length,0)
  assert(state.localOnly.includes(local.id))
  assert.equal((await w.rpc({op:'state'})).live.length,1)
  await assert.rejects(remote(start))
  for(const op of ['stop','link','permissions','model','dshDecision','dshPermission'])
    await assert.rejects(remote({op,key:local.key,confirm:true}),/réservée/)
  const standard=await remote({...start,id:ids[5]})
  for(const mode of ['edits','auto','full'])await assert.rejects(remote({op:'permissions',key:standard.key,mode,confirmFull:true}),/réservée/)
  assert.equal((await remote({op:'state'})).live.length,1)
  assert.equal((await w.rpc({op:'state'})).live.length,2)
  const extra={extended:true},allowed=b=>w.remoteRpc(b,extra)
  assert.equal((await allowed({op:'state'})).live.length,2)
  assert((await allowed({op:'config'})).profiles.codex.access.includes('full'))
  assert(!(await allowed({op:'refresh'})).profiles.codex.access.includes('auto'))
  await assert.rejects(remote({...start,extended:true,approved:true}))
  await assert.rejects(allowed({...start,full:true,confirmFull:true,approved:true}))
  for(const mode of ['edits','auto','full'])await assert.rejects(allowed({
    op:'permissions',key:standard.key,from:'normal',mode,confirmFull:true,confirmRestart:true,approved:true
  }),/réservée/)
  assert.equal((await allowed(start)).key,local.key)
})

test('DSH detaches remote viewers before switching the same process to extended permissions',async t=>{
  const {workspace:w,directory}=await setup(t,withDsh)
  const {id,key}=await w.remoteRpc({op:'start',tool:'dsh',folder:directory})
  const term=w.term(id)
  let closed
  const client={remote:true,close(code){
    closed={code,mode:term.options.dshMode,allowed:w.remoteAllowed(term)}
    term.clients.delete(client)
  }}
  term.clients.add(client)
  const privileged={remote:true,extended:true,close(){assert.fail('wrong viewer detached')},readyState:0}
  term.clients.add(privileged)
  const change={op:'permissions',key,from:'normal',mode:'full',confirmFull:true}
  await assert.rejects(w.remoteRpc(change),/réservée/)
  assert(!closed)
  await w.remoteRpc(change,{extended:true,approved:true})
  assert.deepEqual(closed,{code:4003,mode:'workspace-write',allowed:false})
  assert.deepEqual((await w.remoteRpc({op:'state'})).localOnly,[id])
  assert.equal((await w.remoteRpc({op:'state'},{extended:true})).live[0].access,'full')
  await assert.rejects(w.remoteRpc({op:'stop',key,confirm:true}),/réservée/)
  await w.remoteRpc({...change,from:'full',mode:'normal',confirmFull:false},{extended:true})
  term.clients.delete(privileged)
  assert.equal((await w.remoteRpc({op:'state'})).live[0].key,key)
})
