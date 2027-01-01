import test from 'node:test'
import {strict as assert} from 'node:assert'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'
import {localCfg,serve,ensurePrivate} from '../app/server.mjs'
import {readUsage} from '../app/usage.mjs'
import {fixture,withDsh,ticket} from './fixture.mjs'

const run=promisify(execFile)

test('Only explicit desktop and CLI settings can reach an agent',t=>{
  const f=fixture()
  t.after(f.remove)
  const hidden=randomUUID()
  const cfg=localCfg({HOME:f.cfg.home,PATH:'relative:.:/usr/bin:/bin:/tmp/example/node_modules/.bin',
    XDG_RUNTIME_DIR:f.cfg.runtime,RELAIS_AGY_LABEL:'Example',EXAMPLE_API_KEY:hidden,
    RELAIS_BILLING_HELPER:join(f.cfg.home,'private-helper'),RELAIS_DEEPSEEK_HELPER:join(f.cfg.home,'balance'),RELAIS_UNKNOWN:hidden})
  assert.equal(cfg.env.PATH,'/usr/bin:/bin')
  assert.equal(cfg.runtime,join(f.cfg.runtime,'relais-web'))
  assert.equal(cfg.state,join(f.cfg.home,'.local/state/relais-web'))
  assert.equal(cfg.allowExtended,false)
  assert.equal(cfg.preferExtended,false)
  assert.equal(cfg.preferXhigh,false)
  assert.equal(cfg.keepLocalSession,false)
  assert.equal(cfg.openLocalHtml,false)
  assert.equal(localCfg({HOME:f.cfg.home,RELAIS_OPEN_LOCAL_HTML:'true'}).openLocalHtml,false)
  assert.equal(localCfg({HOME:f.cfg.home,RELAIS_OPEN_LOCAL_HTML:'1'}).openLocalHtml,true)
  assert.equal(localCfg({HOME:f.cfg.home,RELAIS_KEEP_LOCAL_SESSION:'true'}).keepLocalSession,false)
  const prefs={HOME:f.cfg.home,RELAIS_PREFER_EXTENDED:'1',RELAIS_PREFER_XHIGH:'1'}
  assert.equal(localCfg(prefs).preferExtended,false)
  const optedIn=localCfg({...prefs,RELAIS_ALLOW_EXTENDED:'1',RELAIS_KEEP_LOCAL_SESSION:'1'})
  assert.equal(optedIn.keepLocalSession,true)
  assert.equal(optedIn.preferExtended,true)
  assert.equal(optedIn.preferXhigh,true)
  assert(!Object.keys(optedIn.env).some(k=>k.startsWith('RELAIS_')))
  assert.equal(cfg.desktop,undefined)
  assert.equal(cfg.projectRoot,undefined)
  assert.equal(cfg.env.HOME,f.cfg.home)
  assert.equal(JSON.stringify(cfg.env).includes(hidden),false)
  assert.equal(Object.keys(cfg.env).some(k=>k.startsWith('RELAIS_')),false)
})

test('Only paired local browsers can renew an opted-in session and locking revokes it',async t=>{
  const day=86400000,clock=Date.now
  let elapsed=0
  t.mock.method(Date,'now',()=>clock()+elapsed)
  for(const keepLocalSession of [false,true]){
    const f=fixture()
    f.cfg.keepLocalSession=keepLocalSession
    let app=await serve(f.cfg)
    const post=(body,headers={},path='rpc')=>fetch(app.origin+'/api/'+path,{method:'POST',
      headers:{Origin:app.origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
    try{
      const state={op:'state'}
      assert.equal((await post(state)).status,401)
      const pair=await post({ticket:await ticket(app)},{},'pair')
      const set=pair.headers.get('set-cookie')
      assert(set.endsWith('HttpOnly; SameSite=Strict; Max-Age='+(keepLocalSession?31536000:43200)))
      const headers={Cookie:set.split(';')[0],'X-Relais':(await pair.json()).proof}
      elapsed+=day/3
      const early=await post(state,headers)
      assert.equal(early.status,200)
      assert(!early.headers.has('set-cookie'))
      elapsed+=day
      const invalid=await post(state,{Cookie:headers.Cookie})
      assert.equal(invalid.status,401)
      assert(!invalid.headers.has('set-cookie'))
      const next=await post(state,headers)
      assert.equal(next.status,keepLocalSession?200:401)
      if(!keepLocalSession)continue
      assert.equal(next.headers.get('set-cookie'),set)
      elapsed+=364*day
      assert.equal((await post(state,headers)).status,200)
      assert.equal((await post({op:'lock'},headers)).status,200)
      assert.equal((await post(state,headers)).status,401)
      const fresh=await post({ticket:await ticket(app)},{},'pair')
      const prior={Cookie:fresh.headers.get('set-cookie').split(';')[0],'X-Relais':(await fresh.json()).proof}
      await app.close()
      app=await serve(f.cfg)
      assert.equal((await post(state,prior)).status,401)
    }finally{await app.close();f.remove()}
  }
})

test('Runtime files must stay private and outside the source checkout',t=>{
  const f=fixture()
  t.after(f.remove)
  const dir=join(f.cfg.home,'shared')
  fs.mkdirSync(dir)
  fs.chmodSync(dir,0o755)
  assert.throws(()=>ensurePrivate(dir))
  const link=join(f.cfg.home,'source-link')
  fs.symlinkSync(resolve('app'),link)
  for(const name of ['RELAIS_RUNTIME_DIR','RELAIS_STATE_DIR','RELAIS_AGY_SECOND_IMAGES','RELAIS_BILLING_HELPER','RELAIS_DEEPSEEK_HELPER']){
    assert.throws(()=>localCfg({HOME:f.cfg.home,[name]:join(link,'new')}),/outside the source/)
  }
  assert.throws(()=>localCfg({HOME:f.cfg.home,RELAIS_STATE_DIR:'./local'}),/absolute path/)
  assert.throws(()=>localCfg({HOME:f.cfg.home,RELAIS_PORT:'0'}))
})

test('The configuration response and preferences exclude credentials and history',async t=>{
  const f=fixture()
  const value=randomUUID()
  const helper=join(f.cfg.home,'external-helper')
  fs.writeFileSync(join(f.cfg.home,'.claude/settings.json'),JSON.stringify({env:{EXAMPLE_API_KEY:value},model:'opus'}))
  const app=await serve({...f.cfg,billingHelper:helper})
  t.after(async()=>{await app.close();f.remove()})
  const w=app.workspace,config=await w.rpc({op:'config'})
  assert.equal(config.billing,true)
  assert.equal(config.profiles.cc.model,'opus')
  for(const marker of [helper,value,f.cfg.state,f.cfg.runtime,f.cfg.bin.codex]){
    assert.equal(JSON.stringify(config).includes(marker),false)
  }
  const state=await w.rpc({op:'state'})
  const item=state.rows.find(r=>r.id===f.ids[0])
  await w.rpc({op:'set',id:item.id,star:true})
  const prefs=fs.readFileSync(w.file,'utf8')
  assert.equal(JSON.parse(prefs).stars[item.id],true)
  assert.equal(fs.statSync(w.file).mode&0o077,0)
  assert.equal(prefs.includes(item.title),false)
  assert.equal(prefs.includes(value),false)
})

test('Billing stays opt-in and only the fixed provider receives a temporary test value',async t=>{
  const f=fixture()
  t.after(f.remove)
  const helper=join(f.cfg.home,'helper')
  const seen=[]
  const marker=randomUUID()
  fs.writeFileSync(helper,'#!/bin/sh\nprintf "%s" "'+marker+'"\n',{mode:0o700})
  const fake=t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.equal(new URL(url).origin,'https://api.baseten.co')
    assert.equal(new URL(url).pathname,'/v1/billing/usage_summary')
    assert.equal(request.redirect,'error')
    assert.equal(request.headers.Authorization,'Bearer '+marker)
    assert.equal(url.includes(marker),false)
    return Response.json({model_apis_usage:{total:1,subtotal:1,credits_used:0}})
  })
  const check=()=>readUsage({cfg:f.cfg,log:(...args)=>seen.push(args)},'baseten')
  assert.equal((await check()).error,'disabled')
  assert.equal(fake.mock.calls.length,0)
  f.cfg.billingHelper=helper
  fs.chmodSync(helper,0o755)
  assert.equal((await check()).error,'key')
  fs.chmodSync(helper,0o700)
  const usage=await check()
  assert.equal(usage.data?.total,1)
  assert.equal(fake.mock.calls.length,1)
  assert.equal(JSON.stringify([usage,seen]).includes(marker),false)
})

test('DeepSeek only reads the configured account balance and keeps credentials out of the browser and logs',async t=>{
  const f=withDsh(fixture())
  const marker=randomUUID(),helper=join(f.cfg.home,'balance-helper')
  const app=await serve(f.cfg)
  t.after(async()=>{await app.close();f.remove()})
  const w=app.workspace,log=[]
  w.log=(...args)=>log.push(args)
  const fake=t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.equal(url,'https://api.deepseek.com/user/balance')
    assert.equal(request.method||'GET','GET')
    assert.equal(request.redirect,'error')
    assert.equal(request.headers.Authorization,'Bearer '+marker)
    return Response.json({is_available:true,account:marker,balance_infos:[
      {currency:'USD',total_balance:'8.75',topped_up_balance:'8.00',granted_balance:'0.75',owner:marker}]})
  })
  const check=()=>w.rpc({op:'usage',source:'deepseek',helper,url:'https://example.org/'})
  assert.equal((await w.rpc({op:'config'})).deepseekBalance,false)
  assert.equal((await check()).error,'disabled')
  f.cfg.deepseekHelper=helper
  fs.writeFileSync(helper,'#!/bin/sh\nprintf "%s" "'+marker+'"\n',{mode:0o700})
  fs.chmodSync(helper,0o755)
  w.usageCache.clear()
  assert.equal((await check()).error,'key')
  assert.equal(fake.mock.calls.length,0)
  fs.chmodSync(helper,0o700)
  const config=await w.rpc({op:'config'})
  assert.equal(config.deepseekBalance,true)
  w.usageCache.clear()
  const [a,b]=await Promise.all([check(),check()])
  assert.deepEqual(a.data,{available:true,balances:[{currency:'USD',total:'8.75',paid:'8.00',granted:'0.75'}]})
  assert.deepEqual(a,b)
  assert.equal(fake.mock.calls.length,1)
  const visible=JSON.stringify([config,log,a])
  assert(!visible.includes(marker)&&!visible.includes(helper))
  assert(!JSON.stringify(log).includes('8.75'))
  fake.mock.mockImplementation(async()=>new Response(marker,{status:401}))
  w.usageCache.get('deepseek').checked=0
  const invalid=await check()
  assert.equal(invalid.error,'http401')
  assert.equal(invalid.data,undefined)
  assert(!JSON.stringify([invalid,log]).includes(marker))
})

test('A summary requires a local review and explicit confirmation for Flash Low, rejects repeats and never logs content',async t=>{
  const f=fixture(),originFetch=globalThis.fetch
  const id=f.ids[0],keyMarker=randomUUID(),privateText=randomUUID(),reply=randomUUID()
  const msg=text=>JSON.stringify({type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}})+'\n'
  fs.appendFileSync(f.folders[id],msg('Early '+privateText+'a'.repeat(136000))+msg('Local tail')+msg('After selection'))
  f.cfg.deepseekHelper=join(f.cfg.home,'credit')
  fs.writeFileSync(f.cfg.deepseekHelper,'#!/bin/sh\nprintf "%s" "'+keyMarker+'"\n',{mode:0o700})
  const app=await serve(f.cfg)
  let closed=false
  t.after(async()=>{if(!closed)await app.close();f.remove()})
  const calls=[]
  const fake=t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push({url,options,body:JSON.parse(options.body)})
    return Response.json({choices:[{finish_reason:'stop',message:{content:reply,reasoning_content:'hidden material'}}]})
  })
  const post=async(path,data,auth={})=>originFetch(app.origin+'/api/'+path,{method:'POST',
    headers:{origin:app.origin,'content-type':'application/json',...auth},body:JSON.stringify(data)})
  const pair=async()=>{
    const r=await post('pair',{ticket:await ticket(app)})
    return {cookie:r.headers.get('set-cookie').split(';')[0],'x-relais':(await r.json()).proof}
  }
  const auth=await pair(),other=await pair()
  const rpc=data=>post('rpc',data,auth)
  await app.workspace.rpc({op:'state'})
  const {messages}=await app.workspace.rpc({op:'messages',id})
  const key=messages.at(-2).key
  const prep={op:'forkReview',id,key}
  const config=async()=>(await rpc({op:'config'})).json()
  assert.equal((await config()).deepseekSummaries,false)
  assert.equal((await rpc(prep)).status,400)
  f.cfg.deepseekSummaries=true
  assert.equal((await config()).deepseekSummaries,true)
  assert.equal((await rpc({...prep,key:messages[0].key})).status,400)
  assert.equal((await rpc({op:'fork',id,key})).status,200)
  const plan=await (await rpc(prep)).json()
  assert(plan.older.some(m=>m.text.includes(privateText)))
  assert.equal(plan.recent[0].text,'Local tail')
  assert(!JSON.stringify(plan).includes('After selection'))
  assert(!JSON.stringify(plan).includes(keyMarker))
  const b={review:plan.review,index:0,count:2,text:'Reviewed '+('a'.repeat(100000)),previous:'',confirm:true,
    model:'other',url:'https://example.invalid/',reasoning_effort:'max'}
  const send=extra=>post('summary',{...b,...extra},auth)
  assert.equal((await post('summary',b)).status,401)
  assert.equal((await post('summary',b,other)).status,400)
  assert.equal((await rpc({...b,op:'summary'})).status,400)
  assert.equal((await send({confirm:false})).status,400)
  assert.equal((await send({index:1})).status,400)
  assert.equal((await send({text:'a'.repeat(plan.blockSize+1)})).status,400)
  assert.equal((await send({count:50})).status,400)
  assert.equal((await send({text:keyMarker})).status,400)
  assert.equal(calls.length,0)
  const r=await (await send({})).json()
  assert.deepEqual(r,{summary:reply})
  assert.equal(calls.length,1)
  const c=calls[0]
  assert.equal(c.url,'https://api.deepseek.com/chat/completions')
  assert.equal(c.options.redirect,'error')
  assert.equal(c.options.headers.Authorization,'Bearer '+keyMarker)
  assert.equal(c.body.model,'deepseek-flash')
  assert.equal(c.body.reasoning_effort,'low')
  assert.equal(c.body.thinking.type,'enabled')
  assert(!c.body.tools)
  assert(!c.options.body.includes(privateText)&&!c.options.body.includes('Local tail')&&!c.options.body.includes('After selection'))
  assert(c.body.messages.at(-1).content.endsWith(b.text))
  assert.equal((await send({})).status,400)
  assert.equal((await send({index:1,previous:'wrong'})).status,400)
  assert.equal(calls.length,1)
  const last={index:1,previous:reply,text:'End of reviewed text'}
  const result=await (await send(last)).json()
  assert.equal(calls.length,2)
  assert.equal(result.summary,reply)
  assert(calls[1].body.messages.at(-1).content.includes(reply))
  assert(!calls[1].options.body.includes('hidden material'))
  assert.equal((await send(last)).status,400)
  const retry=await (await rpc(prep)).json()
  fake.mock.mockImplementation(async()=>Response.json({choices:[{finish_reason:'length',message:{content:'partial'}}]}))
  const err=await send({review:retry.review})
  assert.equal(err.status,400)
  assert.match((await err.json()).error,/incomplet/)
  fake.mock.mockImplementation(async()=>new Response(keyMarker,{status:402}))
  assert.equal((await (await send({review:retry.review})).json()).error,'Solde insuffisant')
  assert.equal(app.workspace.terms.size,0)
  await app.close()
  closed=true
  const logs=join(f.cfg.state,'logs')
  const log=fs.readdirSync(logs).filter(p=>p.endsWith('.log')).map(p=>fs.readFileSync(join(logs,p),'utf8')).join('')
  assert(log.includes('deepseek-flash 200')&&log.includes('deepseek-flash 402'))
  for(const s of [keyMarker,privateText,reply,b.text,last.text,plan.review])assert(!log.includes(s))
})

test('The launcher gives the desktop a private file, never a pairing ticket',async t=>{
  const f=fixture()
  const app=await serve(f.cfg)
  t.after(async()=>{await app.close();f.remove()})
  const gio=join(f.cfg.home,'bin','gio')
  fs.writeFileSync(gio,'#!/bin/sh\nprintf "%s" "$2" > "$HOME/launch-url"\n',{mode:0o700})
  const {stdout,stderr}=await run(process.execPath,['bin/relais.mjs','--open'],{env:{
    HOME:f.cfg.home,PATH:join(f.cfg.home,'bin')+':/usr/bin:/bin',RELAIS_RUNTIME_DIR:f.cfg.runtime
  }})
  const url=fs.readFileSync(join(f.cfg.home,'launch-url'),'utf8')
  assert.equal(new URL(url).protocol,'file:')
  assert.equal(fs.statSync(new URL(url)).mode&0o077,0)
  assert.match(fs.readFileSync(new URL(url),'utf8'),/#ouvrir=/)
  assert(![url,stdout,stderr].some(text=>text.includes('#ouvrir=')))
})
