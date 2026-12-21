import test from 'node:test'
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import fs from 'node:fs'
import * as zlib from 'node:zlib'
import {fixture,withDsh} from './fixture.mjs'
import {binaries,validate,profiles} from '../app/tools.mjs'
import {localCfg} from '../app/server.mjs'
import {Catalogue} from '../app/history.mjs'
import {Workspace} from '../app/workspace.mjs'

const now=Date.now()
const entry=(type,data)=>({type,data,time:now})
const user=text=>entry('user/message',{role:'user',source:{kind:'user'},content:[{type:'text',text}]})
const response=entry('assistant/message',{message:{role:'assistant',content:[{type:'reasoning',text:'private'},{type:'text',text:'Result'},{type:'tool-call',text:'private'}]},usage:{totalTokens:19}})
function write(f,records,{id=randomUUID(),header={},compressed=false}={}){
  const root=join(f.cfg.dsh,'sessions','project',id)
  fs.mkdirSync(root,{recursive:true})
  const first={type:'session',version:4,id,cwd:f.directory,createdAt:now,delegationDepth:0,...header}
  const body=Buffer.from([first,...records.map((r,i)=>({...r,seq:i+1}))].map(r=>JSON.stringify(r)+'\n').join(''))
  const file=join(root,'session.v4.jsonl'+(compressed?'.zstd':''))
  const at=body.indexOf('é')+1
  const frames=[body.subarray(0,at),body.subarray(at,at+7),body.subarray(at+7)]
  fs.writeFileSync(file,compressed?Buffer.concat(frames.map(b=>zlib.zstdCompressSync(b))):body)
  return file
}

test('DSH forks respect the end of the compacted range and keep recent messages before the checkpoint',t=>{
  const f=withDsh(fixture())
  t.after(f.remove)
  const c=new Catalogue(f.cfg)
  const id=randomUUID()
  write(f,[
    user('First '+('x'.repeat(125000))),user('Kept'),response,
    entry('compaction/summary',{summary:[{type:'text',text:'<thinking>private</thinking>Earlier summary'},{type:'reasoning',text:'private'}],
      shadowedRange:{start:1,end:1},rawOutput:'private'}),
    user('Chosen'),entry('compaction/summary',{summary:[{type:'text',text:'later'}],shadowedRange:{start:1,end:5}}),
    user('Future')
  ],{id,compressed:!!zlib.zstdCompressSync})
  c.scan()
  const branch=c.fork('dsh:'+id,'m5')
  assert.deepEqual(branch.messages.map(m=>m.text),['Earlier summary','Kept','Result','Chosen'])
  assert.equal(c.fork('dsh:'+id,'m5',false,true),null)
  const review=c.fork('dsh:'+id,'m3',false,true)
  assert.deepEqual(review.recent.map(m=>m.text),['Kept','Result'])
  assert.equal(review.older[0].text,'First '+'x'.repeat(125000))
  assert.equal(c.fork('dsh:'+id,'m4'),null)
})

test('DSH detection distinguishes the npm CLI from other dsh executables',t=>{
  const f=fixture()
  t.after(f.remove)
  const bin=join(f.cfg.home,'bin'),dsh=join(bin,'dsh')
  fs.symlinkSync(process.execPath,dsh)
  assert.equal(binaries({PATH:bin}).dsh,null)
  fs.unlinkSync(dsh)
  const pkg=join(f.cfg.home,'example')
  fs.mkdirSync(join(pkg,'lib'),{recursive:true})
  fs.writeFileSync(join(pkg,'package.json'),JSON.stringify({name:'@deepseek-ai/dsh',bin:{dsh:'lib/bin.js'}}))
  fs.writeFileSync(join(pkg,'lib/bin.js'),'',{mode:0o700})
  fs.symlinkSync(join(pkg,'lib/bin.js'),dsh)
  assert.equal(binaries({PATH:bin}).dsh,dsh)
  const cfg=localCfg({HOME:f.cfg.home,DSH_HOME:pkg,RELAIS_DSH_BIN:dsh,RELAIS_ALLOW_EXTENDED:'1',PATH:'/usr/bin'})
  assert.equal(cfg.dsh,pkg)
  assert.equal(cfg.bin.dsh,dsh)
  assert(!('DSH_HOME' in cfg.env))
  for(const flags of [{model:'other'},{effort:'max'}]){
    assert.throws(()=>validate({tool:'dsh',...flags},profiles(cfg).dsh,null,cfg),/DSH/)
  }
  assert.throws(()=>localCfg({HOME:f.cfg.home,DSH_HOME:'relative'}))
})

test('DSH v4 history reads compressed frames across UTF-8 boundaries and omits internal events',{skip:!zlib.zstdCompressSync},t=>{
  const f=withDsh(fixture())
  t.after(f.remove)
  const c=new Catalogue(f.cfg)
  const id='session-'+randomUUID()
  const file=write(f,[
    entry('session/title',{title:'Original'}),
    ...['runtime-context','time-context','skill-catalog','agent-instructions'].map(kind=>entry('user/message',{...user('private').data,source:{kind}})),
    entry('request/header',{header:{config:{provider:'demo',model:'flash',reasoningEffort:'high'},private:'private'}}),
    user('Un café'),entry('tool/result',{text:'private'}),response,
    entry('model/selection',{provider:'demo',model:'pro',reasoningEffort:'max'}),
    {...response,time:1}
  ],{id,compressed:true})
  const before=fs.readFileSync(file)
  const scan=c.scan(),row=scan.rows.find(r=>r.id==='dsh:'+id)
  assert.deepEqual(scan.errors,[])
  assert.equal(row.title,'Original')
  assert.equal(row.preview,'Un café')
  assert.equal(row.model,'demo/pro')
  assert.equal(row.effort,'max')
  assert.deepEqual(c.messages(row.id).messages.map(m=>[m.role,m.text]),[['user','Un café'],['assistant','Result'],['assistant','Result']])
  assert.equal(c.dshUsage().tokens,19)
  assert.equal(JSON.stringify(row).includes('private'),false)
  assert.equal(c.metrics(row.id).all.total,38)
  assert.equal(c.metrics(row.id).last.total,19)
  assert.equal(c.metrics(row.id).all.input,undefined)
  c.scan()
  assert.equal(c.dshUsage().tokens,19)
  assert.deepEqual(fs.readFileSync(file),before)
})
test('DSH pagination is stable, rejects linked files and skips corrupt or delegated sessions',t=>{
  const f=withDsh(fixture())
  t.after(f.remove)
  const c=new Catalogue(f.cfg)
  const file=write(f,Array.from({length:114},(_,i)=>user(String(i))))
  write(f,[user('hidden')],{header:{delegationDepth:1}})
  write(f,[user('hidden')],{header:{origin:'subagent'}})
  write(f,[user('hidden')],{header:{id:randomUUID()}})
  const link=write(f,[])
  fs.unlinkSync(link)
  fs.symlinkSync(file,link)
  fs.writeFileSync(write(f,[]),'not a journal\n')
  const scan=c.scan(),rows=scan.rows.filter(r=>r.tool==='dsh')
  assert.deepEqual(scan.errors,['DSH'])
  assert.equal(rows.length,1)
  const page=before=>c.messages(rows[0].id,before,55)
  const p1=page(),p2=page(p1.before),p3=page(p2.before)
  assert.equal(p3.before,null)
  assert.deepEqual([...p3.messages,...p2.messages,...p1.messages].map(r=>+r.text),Array.from({length:114},(_,i)=>i))
})
function setup(t){
  const f=withDsh(fixture())
  const w=new Workspace(f.cfg,()=>{})
  t.after(async()=>{await w.close();f.remove()})
  return {f,w}
}
async function state(term,value){
  const signal=AbortSignal.timeout(3000)
  while(term.state!==value)await once(term,'change',{signal})
}

test('DSH meters distinct input groups and includes reasoning in output once',t=>{
  const f=withDsh(fixture())
  t.after(f.remove)
  const id=randomUUID(),c=new Catalogue(f.cfg)
  const usage={inputTokens:7,cacheReadTokens:11,cacheWriteTokens:2,outputTokens:12,reasoningTokens:9,totalTokens:32}
  const event=u=>entry('assistant/message',{...response.data,usage:u})
  write(f,[event(usage),entry('request/header',{usage}),event({...usage,inputTokens:9,totalTokens:34})],{id})
  c.scan()
  const numbers=c.metrics('dsh:'+id)
  assert.deepEqual(numbers.all,{input:42,read:22,write:4,output:24,reasoning:18,total:66})
  assert.equal(numbers.last.total,34)
  assert.equal(numbers.calls,2)
})
test('DSH applies only explicit permissions and checks the effective mode on every launch',async t=>{
  const {f,w}=setup(t)
  const opts={tool:'dsh',folder:f.directory}
  const full={...opts,full:true,confirmFull:true}
  async function stop(id){
    const term=w.term(id),closed=once(term,'end')
    term.stop()
    await closed
  }
  await assert.rejects(w.start(full),/confirmés/)
  const read=await w.start({...opts,readOnly:true})
  assert.equal(read.dshMode,'read-only')
  await stop(read.id)
  await assert.rejects(w.start({...opts,id:read.id}),/conserve/)
  assert.equal((await w.start({...opts,id:read.id,readOnly:true})).dshMode,'read-only')
  f.cfg.allowExtended=true
  await assert.rejects(w.start({...full,confirmFull:false}),/confirmés/)
  await assert.rejects(w.start({...full,readOnly:true}),/Profil/)
  const extended=await w.start(full)
  assert(extended.full)
  assert.equal(extended.dshMode,'danger-full-access')
  assert.equal(f.cfg.env.DSH_PERMISSION_MODE,undefined)
  const normal=await w.start({...opts,dshMode:'danger-full-access'})
  assert.equal(normal.full,false)
  assert.equal(normal.dshMode,'workspace-write')
  await stop(extended.id)
  await assert.rejects(w.start({...opts,id:extended.id}),/conserve/)
  await assert.rejects(w.start({...full,id:extended.id,confirmFull:'yes'}),/confirmés/)
  const resumed=await w.start({...full,id:extended.id})
  assert.equal(resumed.dshMode,'danger-full-access')
  await stop(extended.id)
  f.cfg.allowExtended=false
  await assert.rejects(w.start({...full,id:extended.id}),/confirmés/)
  // A stale catalogue must not silently open a more privileged session.
  await w.refresh(true)
  w.rows.get(extended.id).dshMode='workspace-write'
  await assert.rejects(w.start({...opts,id:extended.id}),/confirmer les droits/)
  assert(!w.term(extended.id))
})

test('DSH keeps other sessions open if it cannot verify a permission change',async t=>{
  const {f,w}=setup(t)
  const opts={tool:'dsh',folder:f.directory}
  const first=await w.start(opts),other=await w.start(opts)
  const term=w.term(first.id),ended=once(term,'end')
  const change=()=>w.rpc({op:'permissions',key:first.key,from:'normal',mode:'read'})
  term.dsh.canSwitch=false
  await assert.rejects(change(),/version de DSH/)
  assert(!term.dsh.closing)
  term.dsh.canSwitch=true
  fs.writeFileSync(join(f.cfg.dsh,'unverified'),'')
  await assert.rejects(change(),/non vérifiés/)
  await ended
  assert.equal(w.terms.size,1)
  assert.equal(w.term(other.id).info().access,'normal')
})
test('DSH changes permissions in place between turns, never through an answer or a stale dialog',async t=>{
  const {f,w}=setup(t)
  const opts={tool:'dsh',folder:f.directory}
  const {key,id,started,dsh}=await w.start(opts)
  assert(dsh.canSwitch)
  const term=w.term(id)
  const change=(from,mode,confirmFull=false)=>w.rpc({op:'permissions',key,from,mode,confirmFull})
  const messages=async()=>(await w.rpc({op:'messages',id})).messages
  await assert.rejects(change('normal','full',true),/confirmés/)
  f.cfg.allowExtended=true
  await assert.rejects(change('normal','full','yes'),/confirmés/)
  await assert.rejects(change('normal','other'),/indisponible/)
  term.message('permission')
  await state(term,'waiting')
  const pending=term.info().dsh.request
  await assert.rejects(change('normal','read'),/repos/)
  assert.equal(term.info().dsh.request,pending)
  await w.rpc({op:'dshDecision',key,request:pending,allow:false})
  await state(term,'idle')
  const before=await messages()
  const one=change('normal','read')
  await assert.rejects(change('normal','full',true))
  assert.equal((await one).dshMode,'read-only')
  await assert.rejects(change('normal','full',true),/changé/)
  const full=await change('read','full',true)
  assert.equal(full.started,started)
  assert.equal(full.key,key)
  assert.equal(full.access,'full')
  assert.equal(full.full,true)
  assert.equal((await w.state()).rows.find(r=>r.id===id).dshMode,'danger-full-access')
  assert.equal((await change('full','normal')).full,false)
  assert.equal(w.term(id),term)
  assert.deepEqual(await messages(),before)
  term.message('hold')
  await assert.rejects(change('normal','full',true),/repos/)
  term.keypress('interrupt')
  await state(term,'idle')
  const ended=once(term,'end')
  term.stop()
  await ended
  const resumed=await w.start({...opts,id})
  assert.equal(resumed.access,'normal')
  await assert.rejects(change('normal','full',true),/fermé/)
})

test('DSH discovers routes without a session and applies only advertised settings before the first turn',async t=>{
  const {f,w}=setup(t)
  const models={op:'models',tool:'dsh'}
  const start={tool:'dsh',folder:f.directory,model:'demo/pro',effort:'high'}
  fs.mkdirSync(f.cfg.dsh,{recursive:true})
  const offline=join(f.cfg.dsh,'offline')
  fs.writeFileSync(offline,'')
  await assert.rejects(w.rpc(models),/indisponible/)
  fs.unlinkSync(offline)
  const [a,b]=await Promise.all([w.rpc(models),w.remoteRpc(models)])
  assert.deepEqual(a,b)
  assert.deepEqual(a.map(m=>m.id),['demo/flash','demo/pro'])
  await assert.rejects(w.start({...start,model:'invalid'}),/DSH/)
  await assert.rejects(w.start({...start,model:'demo/flash',effort:'max'}),/DSH/)
  await assert.rejects(w.start({...start,effort:'bogus'}),/DSH/)
  assert.equal(w.terms.size,0)
  assert(!fs.existsSync(join(f.cfg.dsh,'sessions')))
  const {id,key,model,effort}=await w.remoteRpc({op:'start',...start})
  assert.equal(model,start.model)
  assert.equal(effort,start.effort)
  assert.deepEqual((await w.rpc({op:'messages',id})).messages,[])
  const term=w.terms.get(key),closed=once(term,'end')
  term.stop()
  await closed
  await assert.rejects(w.start({...start,id}),/DSH/)
  const resumed=await w.start({tool:'dsh',id})
  assert.equal(resumed.model,model)
  assert.equal(resumed.effort,effort)
})

test('ACP selections, cancellation, failure redaction and resume use the same DSH session',async t=>{
  const {f,w}=setup(t)
  const opts={tool:'dsh',folder:f.directory}
  const {id,key}=await w.start(opts)
  const term=w.term(id)
  const catalog=await w.rpc({op:'dshOptions',key})
  assert.deepEqual(catalog.models.map(m=>m.id),['demo/flash','demo/pro'])
  await assert.rejects(w.rpc({op:'model',key,model:'other',effort:'max'}))
  await w.rpc({op:'model',key,model:'demo/pro',effort:'off'})
  assert.equal(term.info().effort,'off')
  await assert.rejects(term.attachImages('preview',[{}],f.cfg),/images/)
  term.message('hold')
  await state(term,'working')
  assert.throws(()=>term.message('second'))
  await assert.rejects(w.rpc({op:'model',key,model:'demo/flash',effort:'off'}))
  term.keypress('interrupt')
  await state(term,'idle')
  term.message('error')
  await state(term,'idle')
  assert.match(term.info().dsh.error,/DSH/)
  assert.doesNotMatch(JSON.stringify(term.info())+term.screen,/private provider|not for display/)
  const closed=once(term,'end')
  term.stop()
  await closed
  const lock=join(f.cfg.dsh,'in-use')
  fs.writeFileSync(lock,'')
  await assert.rejects(w.start({...opts,id}),e=>/reprendre/.test(e.message)&&!e.message.includes('private'))
  assert.equal(w.terms.size,0)
  fs.unlinkSync(lock)
  fs.writeFileSync(join(f.cfg.dsh,'images'),'')
  const resumed=await w.start({...opts,id})
  assert.equal(resumed.id,id)
  assert.equal(resumed.model,'demo/pro')
  assert.equal(resumed.effort,'off')
  assert(resumed.dsh.images)
  const active=w.term(id)
  await active.attachImages('caption',[{bytes:Buffer.from('synthetic'),ext:'png'}],f.cfg)
  await state(active,'idle')
  assert.match(active.screen,/Image received/)
  assert.equal(active.images,undefined)
  await w.refresh(true)
  const {messages}=await w.rpc({op:'messages',id})
  assert(active.info().dsh.replyId)
  assert.equal(messages.at(-1).replyId,active.info().dsh.replyId)
  assert(!messages.find(m=>m.role==='user').replyId)
  assert.equal((await w.rpc({op:'usage',source:'dsh'})).data.tokens,42)
})

test('DSH permissions belong to a single session and cannot be granted by keystrokes or a stale click',async t=>{
  const {f,w}=setup(t)
  const {id,key}=await w.start({tool:'dsh',folder:f.directory})
  const term=w.term(id)
  const other=await w.start({tool:'dsh',folder:f.directory})
  const decision=(request,allow,session=key)=>w.rpc({op:'dshDecision',key:session,request,allow})
  term.message('permission')
  await state(term,'waiting')
  const request=term.info().dsh.request
  const firstQuestion=term.info().question
  assert(firstQuestion&&firstQuestion!==request)
  assert(!JSON.stringify(await w.state()).includes('catalogue.txt'))
  assert.equal((await w.rpc({op:'dshPermission',key,request})).canAllow,true)
  term.keypress('enter')
  term.input('y\r')
  assert.throws(()=>term.message('yes'))
  await assert.rejects(decision(request,'true'))
  await assert.rejects(decision(request,true,other.key))
  assert.equal(term.state,'waiting')
  await decision(request,false)
  await state(term,'idle')
  assert.equal(term.info().question,null)
  assert.match(term.screen,/Denied/)
  term.message('permission')
  await state(term,'waiting')
  assert(term.info().question&&term.info().question!==firstQuestion)
  await assert.rejects(decision(request,true))
  assert.equal(term.info().dsh.replyId,undefined)
  await decision(term.info().dsh.request,true)
  await state(term,'idle')
  assert.match(term.screen,/Allowed once/)
  term.message('unknown')
  await state(term,'waiting')
  await assert.rejects(decision(term.info().dsh.request,true))
  term.keypress('interrupt')
  await state(term,'idle')
  assert(!term.info().dsh.request)
})
