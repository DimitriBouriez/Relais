import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,demo,ticket,otherCodex,display} from './fixture.mjs'
import {Catalogue} from '../app/history.mjs'
import {Workspace} from '../app/workspace.mjs'
import {launchArgs,profiles,prepare,validate,cleanEnv} from '../app/tools.mjs'
import {KEYS,promptHint} from '../app/terminal.mjs'
import {WebSocket} from 'ws'
import {readImages,imageLimits} from '../app/images.mjs'
import {cleanCopy} from '../public/terminal-text.js'

function data(t){
  const f=fixture()
  t.after(()=>f.remove())
  return {...f,c:new Catalogue(f.cfg)}
}
async function host(t){
  const a=await demo()
  t.after(()=>a.close())
  return a
}
async function waitFor(fn,timeout=4200){
  const end=Date.now()+timeout
  do{
    const ok=await fn()
    if(ok)return ok
    await delay(35)
  }while(Date.now()<end)
  assert.fail('Délai de vérification dépassé')
}

test('Les quatre historiques restent en lecture seule et les rôles internes sont écartés',t=>{
  const {c,ids,folders}=data(t)
  const before=Object.values(folders).map(f=>fs.statSync(f).mtimeMs)
  const {rows,errors}=c.scan()
  assert.deepEqual(errors,[])
  assert.deepEqual(rows.map(r=>r.id),ids)
  assert.equal(rows.filter(r=>r.shortcut).length,3)
  assert.equal(rows.filter(r=>r.full).length,0)
  assert(rows[0].preview.startsWith('Peux-tu'))
  for(const row of rows){
    assert(!('file' in row||'db' in row))
    const {messages}=c.messages(row.id)
    assert.deepEqual(messages.map(m=>m.role),['user','assistant'])
    assert(!JSON.stringify(messages).includes('privé'))
    assert(!JSON.stringify(messages).includes('<USER_REQUEST>'))
    const last=c.messages(row.id,null,1)
    assert.equal(last.messages[0].key,messages[1].key)
    const earlier=c.messages(row.id,last.before,1)
    assert.equal(earlier.messages[0].key,messages[0].key)
    assert.equal(c.messages(row.id,earlier.before??0).messages.length,0)
  }
  assert.deepEqual(Object.values(folders).map(f=>fs.statSync(f).mtimeMs),before)
})
test('Thread usage reads only counters from the requested history and avoids double counting',async t=>{
  const {c,ids,folders,cfg}=data(t)
  const [codex,cc,agy,open]=ids
  const append=(id,...items)=>fs.appendFileSync(folders[id],items.map(x=>JSON.stringify(x)+'\n').join(''))
  const last={input_tokens:70,output_tokens:30,cached_input_tokens:45,reasoning_output_tokens:10,total_tokens:100}
  const total={...last,input_tokens:135,output_tokens:65,total_tokens:200,cache_write_input_tokens:1}
  const event=all=>({type:'event_msg',payload:{type:'token_count',info:{
    total_token_usage:all,last_token_usage:last,model_context_window:5000,private:'private'
  }}})
  append(codex,event(last),event(total),event(total),{type:'event_msg',payload:{type:'token_count',info:null}})
  const message={type:'assistant',message:{id:'one',usage:{
    input_tokens:12,output_tokens:10,cache_creation_input_tokens:3,cache_read_input_tokens:20,
    output_tokens_details:{thinking_tokens:7},server_tool_use:{web_search_requests:1},private:'private'
  }}}
  append(cc,message,message,{...message,isSidechain:true,message:{...message.message,id:'child'}},
    {type:'assistant',message:{id:'two',usage:{input_tokens:12,output_tokens:4}}})
  append(agy,{type:'PLANNER_RESPONSE',step_index:1,input_tokens:6,cache_read_tokens:40,output_tokens:5},
    {type:'CHECKPOINT',step_index:2,input_tokens:1,cache_read_tokens:5,output_tokens:2})
  c.scan()
  const db=new DatabaseSync(c.map.get(open).db)
  try{
    db.prepare("INSERT INTO session_message VALUES ('m3',?,3,'assistant',?,?)").run(open.slice(9),Date.now(),
      JSON.stringify({cost:0.03,tokens:{input:7,output:2,cache:{read:6,write:4},reasoning:5},private:'private'}))
  }finally{db.close()}
  const w=new Workspace(cfg,()=>{})
  t.after(()=>w.close())
  await w.rpc({op:'state'})
  const read=id=>w.rpc({op:'metrics',id})
  const first=await read(codex)
  assert.deepEqual(first,await w.remoteRpc({op:'metrics',id:codex}))
  assert.equal(first.window,5000)
  assert.deepEqual(first.all,{input:135,read:45,write:1,output:65,reasoning:10,total:200})
  assert.equal(first.last.total,100)
  const second=await read(cc)
  assert.equal(second.calls,2)
  assert.deepEqual(second.all,{input:47,output:14,read:20,write:3,reasoning:7,total:61,searches:1})
  assert.equal(second.last.total,16)
  assert.equal(second.last.reasoning,undefined)
  assert.deepEqual((await read(agy)).all,{input:52,output:7,read:45,total:59})
  assert.deepEqual((await read(open)).all,{input:17,output:7,read:6,write:4,reasoning:5,total:24,cost:0.03})
  assert.deepEqual(await read(ids[5]),{})
  assert.deepEqual(await read(folders[codex]),{})
  assert(!JSON.stringify([first,second]).includes('private'))
})
test('A handoff masks credentials in both ranges and marks an oversized recent message',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[0],file=folders[id]
  const text='password=demo_value\n'+'Paragraph. '.repeat(3500)+'\nLast part'
  fs.appendFileSync(file,JSON.stringify({type:'response_item',payload:{
    type:'message',role:'user',content:[{type:'input_text',text}]
  }})+'\n')
  c.scan()
  const last=c.messages(id,null,1).messages[0]
  const transfer=c.fork(id,last.key,false,false,true)
  assert(transfer.masked&&transfer.recentClipped)
  assert.equal(transfer.recent.length,1)
  for(const list of [transfer.messages,transfer.recent]){
    assert.match(list.at(-1).text,/password=\[\*\*\*\]/)
    assert.match(list.at(-1).text,/Last part$/)
  }
  assert(!JSON.stringify(transfer).includes('demo_value'))
  assert.match(c.messages(id,null,1).messages[0].text,/demo_value/)
})
test('A fork reads through a saved message across pages and rejects stale or unsupported boundaries',async t=>{
  const {c,ids,folders,cfg,directory}=data(t)
  const id=ids[0],file=folders[id],turn=randomUUID()
  const row=(text,phase='final_answer')=>({type:'response_item',payload:{type:'message',role:'assistant',phase,content:[{type:'text',text}]}})
  const entries=[...Array.from({length:80},(_,i)=>row('Message '+i)),row('Step','commentary'),
    row('Final'),{type:'event_msg',payload:{type:'task_complete',turn_id:turn,last_agent_message:'Final'}},
    row('Future'),{type:'compacted',payload:{message:'Future summary'}}]
  fs.appendFileSync(file,entries.map(e=>JSON.stringify(e)+'\n').join(''))
  const original=fs.readFileSync(file)
  c.scan()
  const [step,answer,future]=c.messages(id,null,3).messages
  const branch=c.fork(id,answer.key)
  const transfer=c.fork(id,answer.key,false,false,true)
  assert.equal(transfer.messages.length,83)
  assert.deepEqual(transfer.coverage,{full:83,excerpts:0,omitted:0})
  assert.equal(transfer.recent.length,10)
  assert.equal(transfer.recent.at(-1).text,'Final')
  assert.equal(transfer.recent[0].text,'Message 71')
  assert(!JSON.stringify(transfer).includes('Step'))
  assert(!JSON.stringify(transfer).includes('Future'))
  assert.equal(c.fork(id,step.key,false,false,true),null)
  assert.equal(branch.target.turn,turn)
  assert.equal(branch.messages.length,84)
  assert.equal(branch.messages.at(-1).text,'Final')
  assert.equal(branch.messages[2].text,'Message 0')
  assert(!JSON.stringify(branch).includes('Future'))
  assert.equal(c.fork(id,step.key).target.turn,undefined)
  assert.equal(c.fork(id,future.key).target.turn,undefined)
  assert.equal(c.fork(id,'m1'),null)
  assert.equal(c.fork(id,'../log'),null)
  assert.equal(c.fork('other',step.key),null)
  const w=new Workspace(cfg,()=>{})
  t.after(()=>w.close())
  await w.rpc({op:'state'})
  assert.deepEqual(await w.rpc({op:'fork',id,key:answer.key,handoff:true}),transfer)
  await assert.rejects(w.rpc({op:'start',tool:'codex',source:id,folder:directory,fork:{key:step.key,turn}}),/a changé/)
  await assert.rejects(w.rpc({op:'start',tool:'agy',source:id,fork:{key:answer.key,turn}}),/Codex/)
  await assert.rejects(w.rpc({op:'fork',id,key:'m12'}),/a changé/)
  assert.equal(w.terms.size,0)
  assert.deepEqual(fs.readFileSync(file),original)
})

test('A long fork uses the last readable checkpoint before its target, excluding internal data',t=>{
  const {c,ids,folders}=data(t)
  for(const id of ids.slice(0,3)){
    const tool=id.split(':')[0]
    const message=text=>tool==='cc'?{type:'user',message:{role:'user',content:text}}:tool==='agy'?{type:'USER_INPUT',content:text}:
      {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}}
    const summary=text=>tool==='cc'?{type:'user',isCompactSummary:true,message:{content:'This session is being continued.\nSummary:\n'+text+'\nIf you need specific details from before compaction, private'}}:
      tool==='agy'?{type:'CHECKPOINT',status:'DONE',content:'private<summary>'+text+'</summary>private'}:
        {type:'compacted',payload:{message:text,replacement_history:[{role:'developer',text:'private'}]}}
    const entries=[message('old'.repeat(45000)),summary('outdated'),message('first'),summary('Saved'),
      message('Un café'),message('Chosen'),summary('future'),message('later')]
    fs.appendFileSync(folders[id],entries.map(r=>JSON.stringify(r)+'\n').join(''))
  }
  c.scan()
  for(const id of ids.slice(0,3)){
    const anchor=c.messages(id).messages.find(m=>m.text==='Chosen')
    const branch=c.fork(id,anchor.key)
    assert.deepEqual(branch.messages.map(m=>m.text),['Saved','Un café','Chosen'])
    assert.deepEqual(branch.coverage,{full:2,excerpts:0,omitted:0})
    assert.equal(branch.messages[0].role,'summary')
    assert.equal(branch.shortened,false)
  }
})

test('A very long history preserves the start and the last request without exposing opaque compacted state',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[0],file=folders[id]
  const row=text=>JSON.stringify({type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}})+'\n'
  fs.appendFileSync(file,Array.from({length:1250},(_,i)=>row(i+' '+('ab😀'.repeat(300)))).join('')+
    JSON.stringify({type:'compacted',payload:{message:'',replacement_history:[{type:'compaction',encrypted_content:'private'}]}})+'\n'+row('Last request'))
  c.scan()
  const pack=c.fork(id,c.messages(id,null,1).messages[0].key)
  assert(pack.shortened)
  const {full,excerpts,omitted}=pack.coverage
  assert.equal(full+excerpts+omitted,1253)
  assert.equal(full+excerpts,pack.messages.length)
  assert.equal(excerpts,pack.messages.filter(m=>m.text.includes('[…]')).length)
  assert(omitted>0&&full>0)
  assert(pack.messages[0].text.includes('Peux-tu'))
  assert.equal(pack.messages.at(-1).text,'Last request')
  assert(!JSON.stringify(pack).includes('private'))
  assert(pack.messages.every(m=>m.text.isWellFormed()))
  assert(pack.messages.reduce((n,m)=>n+m.text.length+24,0)<=106000)
  const review=c.fork(id,c.messages(id,null,1).messages[0].key,false,true)
  const original=[...review.older,...review.recent]
  assert.equal(original.length,1253)
  assert.equal(original.at(-1).text,'Last request')
  assert.equal(original[2].text,'0 '+'ab😀'.repeat(300))
  assert.equal(original[932].text,'930 '+'ab😀'.repeat(300))
  assert(review.recent.reduce((n,m)=>n+m.text.length+24,0)<=80000)
  assert(!JSON.stringify(original).includes('private'))
})

test('Review starts from a usable saved checkpoint, preserves the cutoff and splits a huge selection safely',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[0],file=folders[id]
  const selected='P'+'😀'.repeat(70000)
  const user=text=>({type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}})
  const checkpoint=text=>({type:'compacted',payload:{message:text}})
  fs.appendFileSync(file,[user('Before checkpoint'),checkpoint('Earlier decisions'),user('After checkpoint'),
    user(selected),checkpoint('Future decisions'),user('Future request')].map(e=>JSON.stringify(e)+'\n').join(''))
  c.scan()
  const list=c.messages(id).messages
  assert.equal(c.fork(id,list[0].key,false,true),null)
  const plan=c.fork(id,list.at(-2).key,false,true)
  assert(plan.split)
  assert.deepEqual(plan.older.slice(0,2),[{role:'summary',text:'Earlier decisions'},{role:'user',text:'After checkpoint'}])
  assert.equal(plan.older.length,3)
  assert.equal(plan.recent.length,1)
  assert.equal(plan.older[2].text+plan.recent[0].text,selected)
  assert([...plan.older,...plan.recent].every(m=>m.text.isWellFormed()))
  assert(!JSON.stringify(plan).includes('Future'))
})

test('Review masks common credential formats before splitting without rewriting local history',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[0],file=folders[id],marker=randomUUID()
  const raw=['DEMO_API_KEY='+marker,'"password": "'+marker+'"','Authorization: Bearer '+marker,'sk-'+marker,
    '-----BEGIN '+'PRIVATE KEY-----\n'+marker+'\n-----END '+'PRIVATE KEY-----'].join('\n')
  const user=text=>JSON.stringify({type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}})+'\n'
  fs.appendFileSync(file,user(raw+'\n'+'x'.repeat(130000))+user('Selected'))
  c.scan()
  const key=c.messages(id).messages.at(-1).key
  const plan=c.fork(id,key,false,true)
  assert(plan.masked)
  const draft=c.fork(id,key)
  assert(draft.masked&&!JSON.stringify(draft).includes(marker))
  assert(!JSON.stringify(plan).includes(marker))
  assert.equal(plan.older.at(-1).text.split('[***]').length,6)
  assert(c.messages(id).messages.at(-2).text.startsWith(raw))
})

test('OpenCode forks use the message sequence in the correct session, including sequence zero',t=>{
  const {c,ids,cfg}=data(t)
  const id=ids[3],source=id.slice('opencode:'.length)
  const db=new DatabaseSync(path.join(cfg.home,'.local/share/opencode/opencode.db'))
  const put=db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?,?)')
  put.run('start',source,0,'user',123,JSON.stringify({text:'Start'}))
  put.run('other','other',0,'user',123,JSON.stringify({text:'private'}))
  for(let i=3;i<140;i++)put.run('msg'+i,source,i,'user',123,JSON.stringify({text:'Part '+i}))
  put.run('long',source,140,'user',123,JSON.stringify({text:'x'.repeat(115000)}))
  put.run('kept',source,141,'assistant',123,JSON.stringify({content:[{type:'text',text:'Kept'}]}))
  put.run('summary',source,142,'compaction',123,JSON.stringify({status:'completed',summary:'Summary',metadata:{keepID:'kept'}}))
  put.run('running',source,143,'compaction',123,JSON.stringify({status:'running',summary:'incomplete'}))
  put.run('end',source,144,'user',123,JSON.stringify({text:'End'}))
  db.close()
  c.scan()
  assert.equal(c.fork(id,'other'),null)
  assert.deepEqual(c.fork(id,'start').messages,[{role:'user',text:'Start'}])
  const pack=c.fork(id,'msg112')
  assert.equal(pack.messages.length,113)
  assert.equal(pack.messages.at(-1).text,'Part 112')
  assert.deepEqual(c.fork(id,'end').messages.map(m=>m.text),['Summary','Kept','End'])
  assert.equal(c.fork(id,'end',false,true),null)
  const review=c.fork(id,'kept',false,true)
  assert.equal(review.older.at(-1).text,'x'.repeat(115000))
  assert.deepEqual(review.recent,[{role:'assistant',text:'Kept'}])
  assert.equal(c.fork(id,'summary'),null)
})

test('Codex restitue chaque réponse et question asynchrone livrée une fois, dans son ordre et à la bonne page',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[0],file=folders[id]
  const at='2026-12-20T00:26:06.321Z'
  const response=payload=>({type:'response_item',timestamp:at,payload})
  const event=(item,type='item_completed')=>({type:'event_msg',timestamp:at,payload:{type,item}})
  const item=(text,extra={})=>({type:'AgentMessage',phase:'final_answer',content:[{type:'Text',text}],...extra})
  const direct=(text,extra={})=>event(item(text,{delivery:'async',...extra}))
  const call=(name,args)=>response({type:'function_call',name,status:'completed',arguments:JSON.stringify(args)})
  const question='Quelle couleur ?\n- Vert\n- Bleu\n\nQuel format ?\n- Carré\n- Large'
  const reply=JSON.stringify([{question:'Quelle couleur ?',answer:'Vert'},{question:'Quel format ?',answer:'Large'}])
  const text='Oui, voici le résultat.'
  const rows=[
    event(item('La réponse classique existe aussi dans response_item.')),
    response({type:'message',role:'assistant',content:[{type:'output_text',text:'Réponse classique'}]}),
    call('request_user_input_async',{questions:[{title:'Quelle couleur ?'},{title:'Quel format ?'}]}),
    direct(question,{id:'q',questions:[{title:'Quelle couleur ?'},{title:'Quel format ?'}]}),
    response({type:'message',role:'user',content:[{type:'input_text',text:'<send_user_message_question_reply>\n'+reply+'\n</send_user_message_question_reply>'}]}),
    call('send_message_to_user_async',{message:text}),
    event(item(text,{delivery:'async'}),'item_started'),
    direct(text,{id:'a'}),
    event(item('Contenu interne',{type:'Reasoning',delivery:'async'})),
    event(item('Commande',{type:'CommandExecution',delivery:'async'})),
    call('send_message_to_user_async',{message:'Tentative sans confirmation'}),
    direct('Deuxième réponse',{id:'b'}),
    direct('Texte très long '+('à'.repeat(34000)),{id:'c'})
  ]
  fs.appendFileSync(file,rows.map(r=>JSON.stringify(r)+'\n').join(''))
  c.scan()
  const all=c.messages(id).messages
  assert.deepEqual(all.slice(2).map(m=>[m.role,m.text.slice(0,100)]),[
    ['assistant','Réponse classique'],['assistant',question],['user','Vert\nLarge'],
    ['assistant',text],['assistant','Deuxième réponse'],['assistant','Texte très long '+('à'.repeat(84))]
  ])
  assert(all.slice(2).every(m=>!m.partial&&m.at===Date.parse(at)))
  assert.equal(new Set(all.map(m=>m.key)).size,all.length)
  const pages=[]
  let before=null
  do {
    const result=c.messages(id,before,2)
    pages.unshift(...result.messages)
    before=result.before
  }while(before!==null)
  assert.deepEqual(pages,all)
})
test('CC garde les messages livrés en cours de réponse et les résumés publics dans leur ordre',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[1],file=folders[id]
  const at='2026-01-01T10:00:00Z'
  const prompt='Garde le titre bleu.'
  const delivered=(value,extra={})=>({type:'attachment',timestamp:at,
    attachment:{type:'queued_command',origin:{kind:'human'},commandMode:'prompt',humanTurn:true,prompt:value,...extra},
    rendered:[{content:'Contexte interne'}]})
  const update={type:'assistant',timestamp:'2026-01-01T10:00:02Z',thinkingDisplay:'updates',staysIfReplyIsCut:true,
    message:{content:[{type:'thinking',thinking:'\nLa mise en page est prête.\n',signature:'privé'}]}}
  const rows=[
    {type:'assistant',message:{content:'Je vérifie la page.'}},
    {type:'queue-operation',operation:'enqueue',content:prompt},
    {type:'queue-operation',operation:'remove',reason:'absorbed_mid_turn',content:prompt},
    update,delivered(prompt),
    {type:'api-request-blob',message:{content:[{type:'text',text:prompt}]}},
    {type:'assistant',message:{content:'Le titre reste bleu.'}},
    delivered([{type:'text',text:'<pasted_content id="b3">Suite</pasted_content id="b3">'},{type:'image'}]),
    delivered(prompt)
  ]
  const source=rows.map(r=>JSON.stringify(r)+'\n').join('')
  fs.writeFileSync(file,source)
  c.scan()
  const {messages}=c.messages(id)
  assert.deepEqual(messages.map(m=>[m.role,m.text]),[
    ['assistant','Je vérifie la page.'],['assistant','La mise en page est prête.'],['user',prompt],
    ['assistant','Le titre reste bleu.'],['user','Suite\n[Image jointe]'],['user',prompt]
  ])
  assert(messages[1].partial)
  assert.equal(messages[2].at,Date.parse(at))
  const last=c.messages(id,null,4)
  assert.deepEqual([...c.messages(id,last.before).messages,...last.messages],messages)
  assert.deepEqual(c.fork(id,messages[2].key).messages,messages.slice(0,3).map(({role,text})=>({role,text})))
  assert.equal(fs.readFileSync(file,'utf8'),source)
})
test('CC exclut les brouillons, les pièces internes et les raisonnements non publiés',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[1]
  const item={type:'queued_command',origin:{kind:'human'},commandMode:'prompt',humanTurn:true,prompt:'privé'}
  const msg={type:'attachment',attachment:item}
  const hidden={type:'thinking',thinking:'privé'}
  const update={type:'assistant',thinkingDisplay:'updates',staysIfReplyIsCut:true,message:{content:[hidden]}}
  const rows=[
    {type:'queue-operation',operation:'enqueue',content:'privé'},
    ...[{type:'instructions'},{origin:{kind:'peer'}},{origin:null},{commandMode:'task-notification'},
      {humanTurn:false},{isMeta:true},{prompt:'<system-reminder>privé</system-reminder>'}].map(extra=>({...msg,attachment:{...item,...extra}})),
    ...[msg,update].flatMap(m=>[{...m,isSidechain:true},{...m,isMeta:true},{...m,isCompactSummary:true}]),
    {...update,thinkingDisplay:'hidden'},{...update,thinkingDisplay:undefined},{...update,staysIfReplyIsCut:false},
    {...update,message:{content:[hidden,{type:'text',text:'Réponse'}]}},
    {...update,message:{content:[{type:'redacted_thinking',data:'privé'}]}}
  ]
  fs.writeFileSync(folders[id],rows.map(r=>JSON.stringify(r)+'\n').join(''))
  c.scan()
  assert.deepEqual(c.messages(id).messages.map(m=>m.text),['Réponse'])
})
test('Un fil Codex réparti sur deux journaux respecte la coupure, les comptes et les pages',t=>{
  const {c,ids,folders,directory}=data(t)
  const id=ids[0],native=id.split(':')[1],file=folders[id]
  const segment='12345678-4321-4321-8321-000000000001'
  const next=path.join(path.dirname(file),'rollout-z-'+native+'_'+segment+'.jsonl')
  const delivered=text=>JSON.stringify({type:'event_msg',payload:{type:'item_completed',
    item:{type:'AgentMessage',delivery:'async',content:[{type:'Text',text}]}}})+'\n'
  fs.appendFileSync(file,delivered('Première étape terminée'))
  const end=fs.statSync(file).size
  fs.appendFileSync(file,delivered('Portion abandonnée'))
  const write=(offset,extra={})=>{
    const meta={id:native,cwd:directory,history_base:{thread_id:native,end_byte_offset:offset},...extra}
    fs.writeFileSync(next,JSON.stringify({type:'session_meta',payload:meta})+'\n'+delivered('Nouvelle réponse'))
    return c.scan().rows
  }
  const rows=write(end)
  assert.equal(rows.length,ids.length)
  assert(!rows.some(r=>r.id.endsWith(segment)))
  assert(!rows.some(r=>r.base||r.file))
  const p1=c.messages(id,null,1),p2=c.messages(id,p1.before,1)
  assert.equal(p1.messages[0].text,'Nouvelle réponse')
  assert.equal(p2.messages[0].text,'Première étape terminée')
  const all=c.messages(id)
  assert.equal(all.messages.length,4)
  assert.deepEqual([...c.messages(id,p2.before).messages,...p2.messages,...p1.messages],all.messages)
  assert.equal(new Set(all.messages.map(m=>m.key)).size,4)
  write(end-1)
  assert.deepEqual(c.messages(id).messages.map(m=>m.text),['Nouvelle réponse'])
  write(end,{creator_account_id:'compte différent'})
  assert.deepEqual(c.messages(id).messages.map(m=>m.text),['Nouvelle réponse'])
})
test('Les grands journaux, les caractères multioctets et les lignes incomplètes ne décalent pas les pages',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[0],file=folders[id]
  const line=(role,text)=>JSON.stringify({type:'response_item',payload:{type:'message',role,content:[{type:'text',text}]}})+'\n'
  const first='Une phrase '+('é🙂'.repeat(65000))
  fs.appendFileSync(file,line('user',first)+line('user','<environment_context>masqué</environment_context>')+
    JSON.stringify({type:'tool',blob:'A'.repeat(7*1024*1024)})+'\n'+line('assistant','Dernière réponse')+'{"type":')
  c.scan()
  const last=c.messages(id,null,1)
  assert.equal(last.messages[0].text,'Dernière réponse')
  const other=c.messages(id,last.before)
  assert.equal(other.messages.length,3)
  assert.equal(other.messages.at(-1).text,first)
  const joined=c.messages(id)
  assert.deepEqual([...other.messages,...last.messages],joined.messages)
  fs.truncateSync(file,0)
  assert.equal(c.messages(id).messages.length,0)
})
test('Une grosse capture conserve le texte du message et une seule indication de pièce jointe',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[0]
  const content=[{type:'input_text',text:'<image name=[Image #1]>'},{type:'input_image',image_url:'data:image/png;base64,'+'A'.repeat(3600000)},
    {type:'input_text',text:'</image>'},{type:'input_text',text:'[Image #1] Lis cette capture.'}]
  fs.appendFileSync(folders[id],JSON.stringify({type:'response_item',payload:{type:'message',role:'user',content}})+'\n')
  c.scan()
  const result=c.messages(id,null,1)
  assert.equal(result.messages[0].text.replace(/\s+/g,' '),'[Image jointe] Lis cette capture.')
  assert.equal(c.messages(id,result.before).messages.length,2)
})
test('Une image volumineuse dans une livraison CC conserve le texte du message',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[1]
  const prompt=[{type:'image',source:{data:'A'.repeat(2400000)}},{type:'text',text:'Vérifie cette image.'}]
  const attachment={type:'queued_command',prompt,commandMode:'prompt',origin:{kind:'human'},humanTurn:true}
  fs.appendFileSync(folders[id],JSON.stringify({type:'attachment',attachment})+'\n')
  c.scan()
  assert.equal(c.messages(id,null,1).messages[0].text,'[Image jointe]\nVérifie cette image.')
})
test('Les collages gardent leur texte sans les balises simples ou numérotées',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[1],file=folders[id]
  const paste='<pasted_content id="12">\nÉté\nDeuxième ligne\n</pasted_content id="12">'
  const mixed='Avant '+paste+' après <pasted_content id="34">suite</pasted_content>'
  const mismatch='<pasted_content id="12">exemple</pasted_content id="13">'
  const partial='<pasted_content id="34">sans fin'
  const user=content=>({type:'user',message:{content}})
  const source=[user(paste),user([{type:'text',text:mixed}]),user('<pasted_content>ancien</pasted_content>'),
    user(mismatch),user(partial),{type:'assistant',message:{content:paste}}].map(row=>JSON.stringify(row)).join('\n')+'\n'
  fs.writeFileSync(file,source)
  fs.writeFileSync(path.join(c.cc,'history.jsonl'),JSON.stringify({sessionId:id.slice(3),display:paste})+'\n')
  const row=c.scan().rows.find(r=>r.id===id)
  assert.equal(row.preview,'Été Deuxième ligne')
  assert.deepEqual(c.messages(id).messages.map(m=>m.text),[
    'Été\nDeuxième ligne','Avant \nÉté\nDeuxième ligne\n après suite','ancien',mismatch,partial,paste
  ])
  assert.equal(fs.readFileSync(file,'utf8'),source)
})
test('Les identifiants de collage avec des lettres doivent correspondre exactement',t=>{
  const {c,ids,folders}=data(t)
  const id=ids[1],file=folders[id]
  const paste='<pasted_content id="a7B2">\nPremière ligne\nSuite\n</pasted_content id="a7B2">'
  const mismatch='<pasted_content id="a7B2">exemple</pasted_content id="a7b2">'
  const user=content=>JSON.stringify({type:'user',message:{content}})
  fs.writeFileSync(file,[user(paste),user('Avant '+paste+' après '+mismatch)].join('\n')+'\n')
  fs.writeFileSync(path.join(c.cc,'history.jsonl'),JSON.stringify({sessionId:id.slice(3),display:paste})+'\n')
  assert.equal(c.scan().rows.find(r=>r.id===id).preview,'Première ligne Suite')
  const {messages}=c.messages(id)
  assert.deepEqual(messages.map(m=>m.text),['Première ligne\nSuite','Avant \nPremière ligne\nSuite\n après '+mismatch])
  assert.equal(c.fork(id,messages[0].key).messages[0].text,messages[0].text)
})
test('La trame binaire borne le nombre et la taille des images et vérifie leur format',()=>{
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  const pack=(sizes,bytes)=>Buffer.concat([Buffer.from(JSON.stringify({op:'message',text:'é',sizes})+'\n'),bytes])
  const {b,files}=readImages(pack([image.length],image))
  assert.equal(b.text,'é')
  assert.deepEqual(files,[{bytes:image,ext:'png'}])
  assert.throws(()=>readImages(pack([12],Buffer.from('texte simple'))),/invalide/)
  assert.throws(()=>readImages(pack([image.length+1],image)),/incomplète/)
  assert.throws(()=>readImages(pack(Array(imageLimits.count+1).fill(1),image)),/invalides/)
  assert.throws(()=>readImages(pack([imageLimits.bytes+1],Buffer.alloc(imageLimits.bytes+1))),/volumineux/)
})
test('Les arguments sont adaptés à chaque outil et les droits étendus doivent être confirmés',async t=>{
  const {cfg,c,ids,directory}=data(t)
  const {rows}=c.scan()
  const p=profiles(cfg)
  cfg.profiles=p
  const base={tool:'codex',folder:directory,model:'gpt-example',effort:'persistent'}
  assert.throws(()=>validate({...base,full:true},p.codex,rows[0],cfg),/droits/)
  assert.throws(()=>validate({...base,model:'--help'},p.codex,rows[0],cfg),/modèle/)
  assert.throws(()=>validate({...base,model:'gpt-small'},p.codex,rows[0],cfg),/Effort/)
  assert.throws(()=>validate({...base,pro:true},p.codex,null,cfg),/profil/)
  assert.throws(()=>validate({...base,folder:'/'},p.codex,null,cfg),/dossier/)
  assert.throws(()=>validate({...base,full:true,confirmFull:true},p.codex,rows[0],cfg),/droits/)
  const opts=validate({...base,full:true,confirmFull:true},p.codex,rows[0],{...cfg,allowExtended:true})
  const native=ids[0].split(':')[1]
  assert.deepEqual(launchArgs(opts,native),['resume',native,'--dangerously-bypass-approvals-and-sandbox','--model',base.model,'-c','model_reasoning_effort="persistent"'])
  assert.deepEqual(launchArgs({tool:'cc',model:'opus',effort:'low'},native,true),['--session-id',native,'--model','opus','--effort','low'])
  assert.deepEqual(launchArgs({tool:'agy',full:true},native),['--resume',native,'--dangerously-skip-permissions'])
  const oc=await prepare({tool:'opencode',folder:directory,full:true,model:'demo/local',effort:'high'},null,cfg)
  assert.match(oc.native,/^ses_/)
  assert.deepEqual(oc.args,['--session',oc.native,'--auto'])
  const cc=await prepare({tool:'cc',folder:directory},null,cfg)
  assert.match(cc.native,/^[a-f0-9-]{36}$/)
  assert.equal(cleanEnv({CODEX_THREAD_ID:'id',SSH_AUTH_SOCK:'ssh'}).CODEX_THREAD_ID,undefined)
  assert.equal(cleanEnv({SSH_AUTH_SOCK:'ssh'}).SSH_AUTH_SOCK,'ssh')
})
test('Les épingles et titres locaux survivent à la réouverture sans copier le contenu des fils',async t=>{
  const {cfg,ids,folders}=data(t)
  const id=ids[1],original=fs.readFileSync(folders[id],'utf8')
  const first=new Workspace(cfg,()=>{})
  try{
    await first.refresh()
    await first.rpc({op:'set',id,star:true,title:'Titre épinglé'})
    assert.deepEqual(JSON.parse(fs.readFileSync(first.file,'utf8')),{titles:{[id]:'Titre épinglé'},stars:{[id]:true},aliases:{},sources:{}})
    assert.equal(fs.statSync(first.file).mode&0o777,0o600)
  }finally{await first.close()}
  const second=new Workspace(cfg,()=>{})
  try{
    const row=(await second.state()).rows.find(r=>r.id===id)
    assert.equal(row.star,true)
    assert.equal(row.title,'Titre épinglé')
    assert.equal(fs.readFileSync(folders[id],'utf8'),original)
  }finally{await second.close()}
})
test('Terminal copies drop the shared margin, keeping paragraphs and relative indentation',()=>{
  assert.equal(cleanCopy('    Trois\n    lignes\n      en retrait'),'Trois\nlignes\n  en retrait')
  assert.equal(cleanCopy('fin\n  suite\n\n    détail','  Début '),'fin\nsuite\n\n  détail')
  assert.equal(cleanCopy('une\n  autre','● '),'une\nautre')
  assert.equal(cleanCopy('  if ready:\n      send()\n  done()'),'if ready:\n    send()\ndone()')
  assert.equal(cleanCopy('if ready:\n  send()'),'if ready:\n  send()')
  assert.equal(cleanCopy('  texte  avec espaces'),'texte  avec espaces')
  assert.equal(cleanCopy('    '),'    ')
})
test('Terminal padding disappears without shifting columns or splitting paragraphs',()=>{
  assert.equal(cleanCopy('A     B    \n12    34   \n     \n\nFooter    \n  '),'A     B\n12    34\n\n\nFooter')
  assert.equal(cleanCopy('   \n  if ready:   \n      send("a  b")    \n   ','Previous line'),'if ready:\n    send("a  b")')
  assert.equal(cleanCopy('\r\n  Été\u00a0\u00a0\r\n    漢字   \r\n'),'Été\r\n  漢字')
  assert.equal(cleanCopy('café   \n    détail    ','  Un '),'café\n  détail')
  assert.equal(cleanCopy('  un seul mot      '),'un seul mot')
})
test('Only a new CC project is remembered across restarts, without accepting trust',async t=>{
  const {cfg,ids,directory}=data(t)
  const other=path.join(cfg.home,'Other')
  fs.mkdirSync(other)
  fs.writeFileSync(path.join(cfg.home,'ask-trust'),'')
  const first=new Workspace(cfg,()=>{})
  try{
    await first.start({tool:'cc',folder:other})
    await waitFor(()=>[...first.terms.values()].some(t=>t.trust))
    assert(!fs.existsSync(path.join(cfg.home,'keys')))
    await first.start({tool:'cc',folder:cfg.home})
    await first.start({tool:'cc',id:ids[1]})
    await first.start({tool:'cc',source:ids[0],folder:directory})
    await first.start({tool:'codex',folder:directory})
    assert.equal((await first.state()).ccFolder,other)
    assert.equal(first.term(ids[1]).options.folder,directory)
    assert.equal(fs.statSync(first.file).mode&0o777,0o600)
  }finally{await first.close()}
  const second=new Workspace(cfg,()=>{})
  try{
    assert.equal((await second.state()).ccFolder,other)
    await second.start({tool:'cc',folder:directory})
    assert.equal((await second.state()).ccFolder,directory)
  }finally{await second.close()}
})
test('Opus et Sonnet 5.6 suivent la mise à jour native sans modifier les choix explicites',t=>{
  const {cfg}=data(t)
  const versions=path.join(cfg.home,'versions')
  fs.mkdirSync(versions)
  const use=version=>{
    const file=path.join(versions,version)
    fs.writeFileSync(file,'')
    cfg.bin.cc=path.join(cfg.home,'current')
    fs.rmSync(cfg.bin.cc,{force:true})
    fs.symlinkSync(file,cfg.bin.cc)
  }
  const cache=path.join(cfg.home,'.claude','cache','model-catalog','sample-cc.json')
  const write=(opus,sonnet,extra={})=>fs.writeFileSync(cache,JSON.stringify({...extra,catalog:{config:{
    provider_alias_targets:{opus:{default:opus},sonnet:{default:sonnet}}
  }}}))
  const models=()=>profiles(cfg).cc.models.slice(0,2).map(m=>m.resolved)
  const old=['claude-opus-5-5','claude-sonnet-5-5']
  const next=['claude-opus-5-6','claude-sonnet-5-6']
  write(...old,{fetchedAt:1,staleAt:2})
  use('2.1.353')
  assert.deepEqual(models(),old)
  use('2.1.354')
  assert.deepEqual(models(),next)
  const profile=profiles(cfg).cc
  assert.equal(profile.model,'opus')
  assert.deepEqual(profile.models.slice(0,2).map(m=>m.label),['Opus 5.6','Sonnet 5.6'])
  const settings=path.join(cfg.home,'.claude','settings.json')
  const defaults=fs.readFileSync(settings)
  fs.writeFileSync(settings,JSON.stringify({model:old[0]}))
  assert.equal(profiles(cfg).cc.model,old[0])
  assert.deepEqual(models(),next)
  fs.writeFileSync(settings,JSON.stringify({model:'opus',fastMode:true}))
  assert.deepEqual(models(),[old[0],next[1]])
  fs.writeFileSync(settings,JSON.stringify({availableModels:old}))
  assert.deepEqual(models(),old)
  fs.writeFileSync(settings,defaults)
  for(const model of next){
    const opts=validate({tool:'cc',model,effort:'xhigh'},profile,null,cfg)
    assert.deepEqual(launchArgs(opts,'thread'),['--resume','thread','--model',model,'--effort','xhigh'])
  }
  cfg.env.ANTHROPIC_DEFAULT_OPUS_MODEL=old[0]
  assert.deepEqual(models(),[old[0],next[1]])
  delete cfg.env.ANTHROPIC_DEFAULT_OPUS_MODEL
  cfg.env.CLAUDE_CODE_USE_BEDROCK='1'
  assert.deepEqual(models(),old)
  delete cfg.env.CLAUDE_CODE_USE_BEDROCK
  cfg.env.CLAUDE_CODE_USE_MANTLE='1'
  assert.deepEqual(models(),old)
  delete cfg.env.CLAUDE_CODE_USE_MANTLE
  cfg.env.CLAUDE_CODE_USE_POWERSHELL_TOOL='1'
  assert.deepEqual(models(),next)
  delete cfg.env.CLAUDE_CODE_USE_POWERSHELL_TOOL
  cfg.env.ANTHROPIC_BASE_URL='https://gateway.example.org'
  assert.deepEqual(models(),old)
  delete cfg.env.ANTHROPIC_BASE_URL
  write(...old,{fetchedAt:Date.now()+1000,staleAt:Date.now()+60000})
  assert.deepEqual(models(),old)
  write('claude-opus-6-0',next[1])
  assert.deepEqual(models(),['claude-opus-6-0',next[1]])
  fs.unlinkSync(cache)
  assert.deepEqual(models(),next)
  use('wrapper')
  assert.deepEqual(models(),[undefined,undefined])
  const dir=path.join(cfg.home,'node_modules','claude-code')
  fs.mkdirSync(dir,{recursive:true})
  cfg.bin.cc=path.join(dir,'cli.js')
  fs.writeFileSync(cfg.bin.cc,'')
  fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({version:'2.1.355'}))
  assert.deepEqual(models(),next)
})
test('Les alias suivent le catalogue local et les quotas suivent le compte connecté à chaque profil',async t=>{
  const a=await host(t)
  a.cfg.bin.pro=a.cfg.bin.agy
  const {profiles:p}=await a.workspace.rpc({op:'config'})
  assert.deepEqual(p.cc.models[0],{id:'opus',resolved:'claude-opus-5-6',label:'Opus 5.6'})
  assert.deepEqual(p.agy.accounts,{agy:'studio@example.com',pro:'personal@example.org'})
  const previous={checked:Date.now(),at:Date.now(),account:p.agy.accounts.agy,data:{groups:[]}}
  a.workspace.usageCache=new Map([['agy',previous]])
  const read=()=>a.workspace.rpc({op:'usage',source:'agy'})
  assert.equal(await read(),previous)
  a.cfg.agyLabel='second@example.org'
  await a.workspace.rpc({op:'config'})
  const updated=await read()
  assert.equal(updated.account,'second@example.org')
  assert.equal(updated.data.groups[0].rows[0].left,65)
  assert.equal(p.agy.accounts.pro,'personal@example.org')
  a.cfg.agyLabel=''
  assert.equal((await a.workspace.rpc({op:'config'})).profiles.agy.accounts.agy,'')
  a.cfg.env.ANTHROPIC_DEFAULT_OPUS_MODEL='claude-opus-2-0'
  assert.equal((await a.workspace.rpc({op:'refresh'})).profiles.cc.models[0].resolved,'claude-opus-2-0')
})
test('Le navigateur doit être appairé, le ticket est consommé et le verrouillage coupe le socket',async t=>{
  const a=await host(t)
  const {origin}=a
  const headers={'Content-Type':'application/json',Origin:origin}
  const post=(body,endpoint='rpc',extras={})=>fetch(origin+'/api/'+endpoint,{method:'POST',headers:{...headers,...extras},body:JSON.stringify(body)})
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
  const index=await fetch(origin)
  assert.match(index.headers.get('content-security-policy'),/frame-ancestors 'none'/)
  assert(!(await index.text()).includes(a.ids[0]))
  assert.equal((await post({op:'state'})).status,401)
  const one=await ticket(a)
  assert.equal((await post({ticket:one},'pair',{Origin:'https://example.invalid'})).status,403)
  const pair=await post({ticket:one},'pair')
  assert.equal(pair.status,200)
  const setCookie=pair.headers.get('set-cookie')
  assert.match(setCookie,/HttpOnly; SameSite=Strict/)
  headers.Cookie=setCookie.split(';')[0]
  assert.equal((await post({op:'state'})).status,401)
  const {proof}=await pair.json()
  headers['X-Relais']=proof
  assert.equal((await post({ticket:one},'pair')).status,401)
  assert.equal((await post({op:'state'},'rpc',{'X-Forwarded-For':'127.0.0.1'})).status,403)
  const state=await (await post({op:'state'})).json()
  assert.equal(state.rows.length,12)
  const started=await (await post({op:'start',id:a.ids[0],tool:'codex'})).json()
  const socket=new WebSocket(origin.replace('http:','ws:')+'/api/socket',{origin,headers:{cookie:headers.Cookie}})
  await once(socket,'open')
  const screen=once(socket,'message')
  socket.send(JSON.stringify({op:'attach',key:started.key,proof}))
  assert.equal(JSON.parse((await screen)[0].toString()).event,'screen')
  const closed=once(socket,'close')
  assert.equal((await post({op:'lock'})).status,200)
  assert.equal((await closed)[0],4001)
  assert.equal((await post({op:'state'})).status,401)
  assert.equal(a.workspace.terms.size,1)
  const logs=path.join(a.cfg.state,'logs')
  for(const file of fs.readdirSync(logs)){
    const lines=fs.readFileSync(path.join(logs,file),'utf8')
    for(const text of [one,proof,headers.Cookie,a.ids[0]])assert(!lines.includes(text))
  }
})
test('La reprise conserve le mode souris demandé, y compris les séquences fractionnées et la remise à zéro',async t=>{
  const a=await host(t)
  const id=a.ids[1]
  await a.workspace.start({id,tool:'cc'})
  const term=a.workspace.term(id)
  await waitFor(()=>term.screen)
  let value
  const viewer={readyState:1,send(data){value=JSON.parse(data).value}}
  const write=data=>new Promise(resolve=>term.buffer.write(data,resolve))
  const replay=()=>{term.view(viewer,true);return value}
  await write('\x1b[?1002;10')
  await write('06h')
  assert(replay().endsWith('\x1b[?1002h\x1b[?1006h'))
  await write('\x1b[?1006l')
  assert(replay().endsWith('\x1b[?1002h'))
  await write('\x1b[?1016h')
  assert(replay().endsWith('\x1b[?1016h'))
  await write('\x1bc')
  assert(!replay().includes('\x1b[?1016h'))
  const keys=path.join(a.cfg.home,'keys')
  term.input('texte',true)
  term.input('\x1b[M'+'\x60\xcf\x2a',true)
  await waitFor(()=>fs.existsSync(keys))
  assert.equal(fs.readFileSync(keys).toString('hex'),'1b5b4d60cf2a')
})
test('Le raccourci et le moniteur distinguent activité, questions et autorisations',()=>{
  assert.equal(Buffer.from(KEYS.shiftLeft).toString('hex'),'1b5b313b3244')
  for(const text of ['Maj + ←','Shift + Left','shift+←','Maj + gauche']){
    assert.deepEqual(promptHint(text),{waiting:true,attention:true})
  }
  assert.equal(promptHint('Question 2 sur 3').waiting,true)
  assert.equal(promptHint('Do you want to proceed?').waiting,true)
  assert.equal(promptHint('Terminé').waiting,false)
})
test('Le suivi du travail distingue le compteur, les autorisations et une réponse déjà reçue',()=>{
  const codex=text=>promptHint(text,'codex')
  const active=codex('│ \u2022 Testing (1h 02m 04s \u2022 esc to interrupt) · 1 background terminal running │ Worked for 4s\n›')
  assert.equal(active.work,'working')
  assert.equal(active.seconds,3724)
  assert.equal(codex('›\n? for shortcuts   ∞ Persistent (34m 03s)').seconds,2043)
  const question=codex('Working (52s \u2022 esc to interrupt)\nQuestion en attente   Shift + ←')
  assert.equal(question.waiting,true)
  assert.equal(question.work,'working')
  assert.equal(codex('Question 2 sur 3\nEsc to cancel · Enter to confirm').work,undefined)
  assert.equal(codex('Worked for 1m 24s\n› 1 background terminal running\n? for shortcuts').work,undefined)
  assert.equal(codex('› Que signifie esc to interrupt ?').work,undefined)
  assert.equal(promptHint('✻ Thinking… (11s · 12 tokens)\n  esc to interrupt','cc').work,'thinking')
  assert.equal(promptHint('✻ Thinking… (11s · 12 tokens)\n  esc to interrupt','cc').seconds,11)
  assert.equal(promptHint('   ⠦    esc interrupt','opencode').work,'working')
  assert.equal(promptHint('   ⬝■■■■■■⬝ esc interrupt     shift+tab agents  ctrl+p commands','opencode').work,'working')
  assert.equal(promptHint('   ⬝■■■■■■⬝ esc again to interrupt','opencode').work,'working')
  assert.equal(promptHint('⠴ Thinking…  Esc to cancel','agy').work,'thinking')
})
test('Un service Codex ou un lecteur de journaux ne réserve pas les conversations',async t=>{
  const f=await host(t)
  const files=[f.folders[f.ids[0]],f.folders[f.ids[5]]]
  const server=await otherCodex(f,{tty:false,args:['app-server','--managed-daemon'],files})
  const reader=await otherCodex(f,{files:[files[0]],mode:'r'})
  try{
    const state=await f.workspace.state()
    assert.deepEqual(state.rows.filter(r=>r.external).map(r=>r.id),[])
    const term=await f.workspace.start({tool:'codex',id:f.ids[0]})
    assert.equal(term.id,f.ids[0])
  }finally{await Promise.all([reader.close(),server.close()])}
})
test('Un changement confirmé reprend le même fil avec les paramètres du terminal et les options prévues',async t=>{
  const {cfg,ids}=data(t)
  cfg.allowExtended=true
  fs.writeFileSync(path.join(cfg.home,'idle'),'')
  const w=new Workspace(cfg,()=>{})
  t.after(()=>w.close())
  const choices=[
    ['codex','gpt-example','read',['--sandbox','read-only','--ask-for-approval','on-request']],
    ['cc','opus','edits',['--permission-mode','acceptEdits']],
    ['agy','gemini-demo-high','plan',['--mode','plan']],
    ['opencode','demo/local','full',['--auto']]
  ]
  const change=(t,mode)=>w.rpc({op:'permissions',key:t.key,from:t.access,mode,confirmRestart:true,confirmFull:mode==='full',
    id:ids[7],tool:'dsh',folder:'/',model:'wrong',effort:'max',pro:true,args:['--help']})
  const idle=()=>waitFor(()=>[...w.terms.values()].every(t=>t.state==='idle'),6500)
  const calls=choices.map(([tool,model],i)=>w.start({tool,model,effort:'high',id:ids[i],access:'full'}))
  const first=await Promise.all(calls)
  await idle()
  assert(first.every(t=>!t.full&&t.access==='normal'))
  const api=path.join(cfg.home,'last-api.json')
  fs.unlinkSync(api)
  const next=await Promise.all(first.map((t,i)=>change(t,choices[i][2])))
  await idle()
  assert.equal(w.terms.size,4)
  for(const [i,t] of next.entries()){
    const [tool,model,mode,flags]=choices[i]
    assert.notEqual(t.key,first[i].key)
    assert.equal(t.id,ids[i])
    assert.equal(t.folder,first[i].folder)
    assert.equal(t.pro,first[i].pro)
    assert.equal(t.model,model)
    assert.equal(t.effort,'high')
    assert.equal(t.access,mode)
    const args=JSON.parse(fs.readFileSync(path.join(cfg.home,'launch-'+tool)))
    assert.deepEqual(args.slice(0,2+flags.length),[tool==='codex'?'resume':tool==='opencode'?'--session':'--resume',t.id.split(':')[1],...flags])
    assert(!args.includes('--help'))
    await assert.rejects(change(first[i],'full'),/fermé/)
  }
  assert(!fs.existsSync(api))
  const restored=await Promise.all(next.map(t=>change(t,'normal')))
  assert(restored.every((t,i)=>t.id===ids[i]&&!t.full&&t.access==='normal'))
  assert(!fs.existsSync(path.join(cfg.home,'keys')))
})
test('Si la relance échoue, le fil reste disponible sans retour automatique aux droits étendus',async t=>{
  const {cfg,ids}=data(t)
  cfg.allowExtended=true
  for(const name of ['idle','reject-mode'])fs.writeFileSync(path.join(cfg.home,name),'')
  const w=new Workspace(cfg,()=>{})
  t.after(()=>w.close())
  const id=ids[0]
  const first=await w.start({id,tool:'codex',full:true,confirmFull:true})
  const change=()=>w.rpc({op:'permissions',key:first.key,from:'full',mode:'auto',confirmRestart:true})
  await waitFor(()=>w.term(id).state==='idle')
  fs.chmodSync(cfg.bin.codex,0o600)
  await assert.rejects(change(),/indisponible/)
  assert.equal(w.term(id).key,first.key)
  fs.chmodSync(cfg.bin.codex,0o700)
  const results=await Promise.allSettled([change(),change()])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  await waitFor(()=>!w.term(id))
  const state=await w.state()
  assert(state.exit.at(-1).restartFailed)
  assert.equal(state.live.length,0)
  assert.equal((await w.rpc({op:'messages',id})).messages.length,2)
})
test('La relance refuse les droits non autorisés, les fils non enregistrés et les terminaux occupés',async t=>{
  const {cfg,ids}=data(t)
  fs.writeFileSync(path.join(cfg.home,'idle'),'')
  const w=new Workspace(cfg,()=>{})
  t.after(()=>w.close())
  const first=await w.start({tool:'codex',id:ids[0]})
  const original=w.term(first.id)
  const blank=await w.start({tool:'cc'})
  const request={op:'permissions',key:first.key,from:'normal',mode:'read',confirmRestart:true}
  const change=opts=>w.rpc({...request,...opts})
  await waitFor(()=>original.state==='idle'&&w.term(blank.id).state==='idle')
  await assert.rejects(change({key:blank.key,mode:'plan'}),/enregistré/)
  await assert.rejects(change({confirmRestart:'yes'}),/Confirme/)
  await assert.rejects(change({from:'full'}),/changé/)
  for(const mode of ['__proto__','constructor','edits','auto','--help',['read']])
    await assert.rejects(change({mode}),/indisponible/)
  await assert.rejects(change({mode:'full',confirmFull:true}),/confirmés/)
  cfg.allowExtended=true
  await assert.rejects(change({mode:'full'}),/confirmés/)
  original.owner={}
  await assert.rejects(change(),/onglets/)
  original.owner=null
  const pending=change()
  original.submitting=true
  await assert.rejects(pending,/repos/)
  original.submitting=false
  await display(original,'Working (12s · esc to interrupt)')
  await assert.rejects(change(),/repos/)
  await display(original,'Do you want to proceed?')
  await assert.rejects(change(),/repos/)
  assert.equal(w.term(first.id),original)
  assert(!original.dead&&!original.closing)
})
test('La reprise vérifie le terminal au dernier moment, même avant le prochain rafraîchissement',async t=>{
  const f=await host(t)
  const w=f.workspace,id=f.ids[0]
  const get=state=>state.rows.find(r=>r.id===id)
  assert.equal(get(await w.state()).external,false)
  const other=await otherCodex(f,{args:['resume',id.split(':')[1]]})
  try{
    await assert.rejects(w.start({tool:'codex',id}),/terminal/)
    const row=get(await w.rpc({op:'refresh'}))
    assert.equal(row.external,true)
    assert.equal(row.externalPid,other.pid)
    assert.match(row.externalTty,/^pts\/\d+$/)
  }finally{await other.close()}
  assert.equal((await w.start({tool:'codex',id})).id,id)
  assert.equal(get(await w.state()).external,false)
})
test('Une conversation écrite par un terminal interactif sans argument de reprise est protégée',async t=>{
  const f=await host(t)
  const other=await otherCodex(f,{files:[f.folders[f.ids[0]]]})
  try{
    const state=await f.workspace.state()
    assert.deepEqual(state.rows.filter(r=>r.external).map(r=>r.id),[f.ids[0]])
    await assert.rejects(f.workspace.start({tool:'codex',id:f.ids[0]}),/terminal/)
  }finally{await other.close()}
})
test('Le terminal qui écrit dans une suite de journal protège le bon fil',async t=>{
  const f=await host(t)
  const file=f.folders[f.ids[0]].replace(/\.jsonl$/,'_12345678-4321-4321-8321-000000000002.jsonl')
  const other=await otherCodex(f,{files:[file]})
  try{
    const state=await f.workspace.state()
    assert.deepEqual(state.rows.filter(r=>r.external).map(r=>r.id),[f.ids[0]])
    await assert.rejects(f.workspace.start({tool:'codex',id:f.ids[0]}),/terminal/)
  }finally{await other.close()}
})
test('La confirmation du dossier est un menu, même sur un écran étroit',()=>{
  const prompt='❯ No, exit\n  Yes, I trust this folder\nEnter to confirm · Esc to cancel'
  const hint={waiting:true,attention:false,trust:true}
  assert.deepEqual(promptHint(prompt,'cc'),hint)
  assert.deepEqual(promptHint('❯ 1. Yes, I trust this fol\nder\n  2. No, exit\nEnter to confirm · Esc to\ncancel','cc'),hint)
  for(const choice of ['No, exit','Yes, I trust this folder']){
    const small='❯ '+choice+'\nenter to confirm · esc to\ncancel\nTrusting: ~/Projects/atlas'
    assert.deepEqual(promptHint(small,'cc'),hint)
    assert(!promptHint(small+'\n❯','cc').trust)
  }
  assert(!promptHint(prompt,'codex').trust)
  assert(!promptHint(prompt+'\n❯','cc').trust)
  assert(!promptHint('Quick safety check\nYes, I trust this folder','cc').trust)
})
test('Le terminal bloque le texte et les images pendant la confirmation, y compris juste avant Entrée',async t=>{
  const {workspace:w,ids,cfg}=await host(t)
  await w.start({tool:'cc',id:ids[1]})
  const term=w.term(ids[1])
  await waitFor(()=>term.screen)
  await display(term,'Prêt')
  const sent=term.message('Brouillon')
  await display(term,'❯ No, exit\n  Yes, I trust this folder\nEnter to confirm · Esc to cancel')
  await assert.rejects(sent,/question/)
  assert.equal(term.state,'waiting')
  assert.equal(term.info().trust,true)
  assert.throws(()=>term.message('Autre message'),/question/)
  assert.throws(()=>term.control('model'),/question/)
  await assert.rejects(term.attachImages('',[],cfg),/question/)
  const file=path.join(cfg.home,'keys')
  await waitFor(()=>fs.existsSync(file))
  assert.equal(fs.readFileSync(file,'utf8'),'\x1b[200~Brouillon\x1b[201~')
})
test('Un collage tient compte du dernier écran déjà visible, même avant le relevé périodique',async t=>{
  const {workspace:w,ids,cfg}=await host(t)
  await w.start({tool:'codex',id:ids[0]})
  const term=w.term(ids[0])
  await waitFor(()=>term.screen)
  const update=async text=>{
    await new Promise(resolve=>term.buffer.write('\x1b[2J\x1b[H\x1b[?2004h'+text,resolve))
    term.sampleTimer=setTimeout(()=>term.inspect(),140)
  }
  term.screen=''
  await update('Prêt')
  assert.equal(term.checkMessage('Capture',true).paste,true)
  assert.equal(term.screen,'Prêt')
  await update('Une question en attente   Maj + ←')
  await assert.rejects(term.attachImages('Capture',[],cfg),/question/)
  assert.equal(term.state,'waiting')
  assert.equal(term.images,undefined)
})
test('Un arrêt en un clic exige le direct courant et aucune saisie en attente',async t=>{
  const {workspace:w,cfg,ids}=await host(t)
  fs.writeFileSync(path.join(cfg.home,'idle'),'')
  const {key}=await w.start({id:ids[0],tool:'codex'})
  const term=w.terms.get(key)
  await waitFor(()=>term.state==='idle')
  const view=()=>{
    let replay
    term.view({readyState:1,send(data){replay=JSON.parse(data)}},true)
    assert.equal(replay.event,'replay')
    assert(replay.viewId)
    return replay.viewId
  }
  const stop=viewId=>w.rpc({op:'stop',key,confirm:true,onlyIfIdle:true,viewId})
  const previous=view(),current=view()
  assert.notEqual(previous,current)
  assert.equal((await w.state()).live[0].viewId,undefined)
  assert.equal(await stop(),false)
  assert.equal(await stop(previous),false)
  term.input('\x1b[200~Message en préparation\x1b[201~')
  term.lastInput=0
  assert.equal(await stop(current),false)
  assert(!term.closing)
  term.keypress('interrupt')
  assert.equal(await stop(current),false)
  term.lastInput=0
  const ended=once(term,'end')
  assert.equal(await stop(current),true)
  await ended
  assert.equal(w.terms.size,0)
  assert.equal((await w.rpc({op:'messages',id:ids[0]})).messages.length,2)
})
test('Un terminal neuf conserve ses favoris et son lien après la première écriture native',async t=>{
  const {workspace:w,directory}=await host(t)
  const x=await w.start({tool:'codex',folder:directory,title:'Test du fil'})
  assert(x.id.startsWith('draft:'))
  const term=w.terms.get(x.key)
  await w.rpc({op:'set',id:x.id,star:true})
  await waitFor(()=>term.screen)
  assert.equal(term.state,'waiting')
  assert.throws(()=>term.control('model'),/question/)
  term.keypress('shiftLeft')
  await waitFor(()=>term.screen.includes('Quelle variante'))
  term.keypress('enter')
  await waitFor(()=>term.screen.includes('Réponse 1'))
  assert.throws(()=>term.message(' '),/vide/)
  assert.equal(term.first,undefined)
  term.message('Question\nsur deux lignes')
  await waitFor(()=>term.screen.includes('Texte reçu'))
  await w.refresh(true)
  assert(term.ref?.startsWith('codex:'))
  const current=await w.state()
  assert.equal(current.aliases[x.id],term.ref)
  assert(current.rows.find(r=>r.id===term.ref).star)
  assert.equal((await w.rpc({op:'messages',id:x.id})).messages.at(-1).text,'Réponse locale à Question\nsur deux lignes')
  assert.equal((await w.start({tool:'codex',id:term.ref})).key,term.key)
  assert.equal(w.terms.size,1)
  await assert.rejects(w.rpc({op:'stop',key:x.key}),/confirmé/)
  const ended=once(term,'end')
  await w.rpc({op:'stop',key:x.key,confirm:true})
  await ended
  assert.equal(w.terms.size,0)
  assert.equal((await w.state()).rows.find(r=>r.id===term.ref).title,'Test du fil')
})
test('Deux nouveaux fils identiques ne sont jamais rattachés au hasard',async t=>{
  const {workspace:w,directory,ids}=await host(t)
  const terminals=[]
  for(let i=0;i<2;i++){
    const x=await w.start({tool:'codex',folder:directory})
    const t=w.terms.get(x.key)
    terminals.push(t)
    await waitFor(()=>t.screen)
    t.message('Une demande partagée pour deux travaux')
  }
  await waitFor(()=>terminals.every(t=>t.screen.includes('Texte reçu')))
  await w.refresh(true)
  assert(terminals.every(t=>!t.ref))
  const key=terminals[0].key
  const items=await w.rpc({op:'candidates',key})
  assert.equal(items.length,2)
  await assert.rejects(w.rpc({op:'link',key,id:ids[1]}),/correspond/)
  await w.rpc({op:'link',key,id:items[0].id})
  assert.equal(terminals[0].ref,items[0].id)
  await w.refresh(true)
  assert.equal(terminals[1].ref,items[1].id)
})
