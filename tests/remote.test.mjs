import test from 'node:test'
import {strict as assert} from 'node:assert'
import http from 'node:http'
import fs from 'node:fs'
import {join} from 'node:path'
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

test('Remote clients cannot create, control or switch to elevated terminals',async t=>{
  const {workspace:w,ids}=await setup(t)
  const remote=b=>w.remoteRpc(b)
  const config=await remote({op:'config'})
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
  const change={op:'permissions',key,from:'normal',mode:'full',confirmFull:true}
  await assert.rejects(w.remoteRpc(change),/réservée/)
  assert(!closed)
  await w.rpc(change)
  assert.deepEqual(closed,{code:4003,mode:'workspace-write',allowed:false})
  assert.deepEqual((await w.remoteRpc({op:'state'})).localOnly,[id])
  await assert.rejects(w.remoteRpc({op:'stop',key,confirm:true}),/réservée/)
  await w.rpc({...change,from:'full',mode:'normal',confirmFull:false})
  assert.equal((await w.remoteRpc({op:'state'})).live[0].key,key)
})
