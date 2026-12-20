import test from 'node:test'
import {strict as assert} from 'node:assert'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'
import {localCfg,serve,ensurePrivate} from '../app/server.mjs'
import {readUsage} from '../app/usage.mjs'
import {fixture} from './fixture.mjs'

const run=promisify(execFile)

test('Only explicit desktop and CLI settings can reach an agent',t=>{
  const f=fixture()
  t.after(f.remove)
  const hidden=randomUUID()
  const cfg=localCfg({HOME:f.cfg.home,PATH:'relative:.:/usr/bin:/bin:/tmp/example/node_modules/.bin',
    XDG_RUNTIME_DIR:f.cfg.runtime,RELAIS_AGY_LABEL:'Example',EXAMPLE_API_KEY:hidden,
    RELAIS_BILLING_HELPER:join(f.cfg.home,'private-helper'),RELAIS_UNKNOWN:hidden})
  assert.equal(cfg.env.PATH,'/usr/bin:/bin')
  assert.equal(cfg.runtime,join(f.cfg.runtime,'relais-web'))
  assert.equal(cfg.state,join(f.cfg.home,'.local/state/relais-web'))
  assert.equal(cfg.allowExtended,false)
  assert.equal(cfg.desktop,undefined)
  assert.equal(cfg.projectRoot,undefined)
  assert.equal(cfg.env.HOME,f.cfg.home)
  assert.equal(JSON.stringify(cfg.env).includes(hidden),false)
  assert.equal(Object.keys(cfg.env).some(k=>k.startsWith('RELAIS_')),false)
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
  for(const name of ['RELAIS_RUNTIME_DIR','RELAIS_STATE_DIR','RELAIS_AGY_SECOND_IMAGES','RELAIS_BILLING_HELPER']){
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
