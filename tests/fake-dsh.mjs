#!/usr/bin/env node
// Synthetic ACP peer for isolated tests. No network or tool execution.
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {join,dirname} from 'node:path'
import fs from 'node:fs'

const [profile,name,patch,file]=process.argv.slice(2)
if(profile!=='--profile'||name!=='acp'||patch!=='--patch'||!fs.readFileSync(file,'utf8').includes('enabled: false'))process.exit(2)
const root=process.env.DSH_HOME
const send=value=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...value})+'\n')
const result=(id,result={})=>send({id,result})
const error=id=>send({id,error:{code:-32603,message:'private provider details'}})
const models=['flash','pro'].map(name=>({name,value:JSON.stringify(['demo',name])}))
let model=models[0].value,effort='high',sessionId,log,seq=0,prompt
const config=()=>({configOptions:[
  {type:'select',id:'model',currentValue:model,options:[{name:'Demo',options:models}]},
  {type:'select',id:'reasoning_effort',currentValue:effort,options:['off','low','high','max'].map(value=>({value,name:value}))}
]})
const update=update=>send({method:'session/update',params:{sessionId,update}})
const record=(type,data)=>fs.appendFileSync(log,JSON.stringify({type,seq:++seq,time:Date.now(),data})+'\n')
let mode=process.env.DSH_PERMISSION_MODE||'workspace-write'
function recordMode(){
  record('permission/preset',{preset:mode})
  record('sandbox/mode',{mode})
  record('approval/policy',{policy:mode==='danger-full-access'?'never':'ask'})
}
process.on('message',m=>{
  if(m.op==='relais/models'){
    const routes=['flash','pro'].map(model=>({provider:'demo',group:'Demo',model,name:model,effort:'high',
      efforts:model==='flash'?['off','low','high']:['off','low','high','max']}))
    return process.send({op:'relais/models',models:fs.existsSync(join(root,'offline'))?[]:routes})
  }
  if(m.op!=='relais/permissions')return
  if(fs.existsSync(join(root,'unverified')))return process.send({id:m.id,status:'mismatch'})
  if(m.sessionId!==sessionId||m.from!==mode||prompt)return process.send({id:m.id,status:'busy'})
  mode=m.mode
  recordMode()
  process.send({id:m.id,status:'ok'})
})
process.channel?.unref()
process.send({op:'relais/permissions-ready'})
function answer(text){
  const messageId=randomUUID()
  record('assistant/message',{message:{id:messageId,role:'assistant',content:[{type:'reasoning',text:'not for display'},{type:'text',text}]},usage:{totalTokens:42}})
  record('turn/end',{reason:{kind:'completed'}})
  update({sessionUpdate:'agent_message_chunk',messageId,content:{type:'text',text}})
  result(prompt,{stopReason:'end_turn'})
  prompt=null
}
for await(const line of createInterface({input:process.stdin})){
  const {method,id,params,result:reply}=JSON.parse(line)
  if(method==='initialize'){
    result(id,{protocolVersion:1,agentInfo:{name:'deepseek-harness-acp'},
      agentCapabilities:{promptCapabilities:{image:fs.existsSync(join(root,'images'))}}})
  }else if(method==='session/new'||method==='session/resume'){
    sessionId=params.sessionId||randomUUID()
    log=join(root,'sessions','test',sessionId,'session.v4.jsonl')
    if(params.cwd!==process.cwd()||params.mcpServers.length)error(id)
    else if(method==='session/new'){
      fs.mkdirSync(dirname(log),{recursive:true})
      fs.writeFileSync(log,JSON.stringify({type:'session',version:4,id:sessionId,cwd:params.cwd,createdAt:Date.now(),delegationDepth:0})+'\n')
      recordMode()
      result(id,{sessionId,...config()})
    }else if(!fs.existsSync(log)||fs.existsSync(join(root,'in-use')))error(id)
    else{
      const history=fs.readFileSync(log,'utf8').trim().split('\n').map(s=>JSON.parse(s))
      seq=history.at(-1).seq||0
      mode=history.findLast(r=>r.type==='sandbox/mode')?.data.mode||mode
      const settings=history.findLast(r=>r.type==='model/selection')?.data
      if(settings){model=JSON.stringify(['demo',settings.model]);effort=settings.reasoningEffort}
      result(id,config())
    }
  }else if(!sessionId)error(id)
  else if(!method&&id==='approval'&&prompt){
    const outcome=reply.outcome
    answer(outcome.outcome==='selected'&&outcome.optionId==='yes-once'?'Allowed once':'Denied')
  }else if(params?.sessionId!==sessionId)error(id)
  else if(method==='session/set_config_option'){
    if(params.configId==='model'){model=params.value;effort='low'}
    if(params.configId==='reasoning_effort')effort=params.value
    record('model/selection',{provider:'demo',model:JSON.parse(model)[1],reasoningEffort:effort})
    result(id,config())
  }else if(method==='session/prompt'){
    prompt=id
    record('turn/start',{})
    const text=params.prompt.find(p=>p.type==='text')?.text
    record('user/message',{role:'user',source:{kind:'user'},content:params.prompt})
    update({sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'not for display'}})
    if(text==='hold')continue
    if(text==='error'){error(id);prompt=null;continue}
    if(text==='permission'||text==='unknown'){
      if(text!=='unknown')update({sessionUpdate:'tool_call',toolCallId:'one',title:'edit',rawInput:{path:'catalogue.txt',text:'<b>sample</b>'}})
      send({id:'approval',method:'session/request_permission',params:{sessionId,toolCall:{toolCallId:'one'},options:[
        {kind:'allow_always',optionId:'always'},{kind:'allow_once',optionId:'yes-once'},{kind:'reject_once',optionId:'no-once'}]}})
    }else if(params.prompt.some(p=>p.type==='image'&&p.mimeType==='image/png'&&p.data))answer('Image received')
    else answer('Reply from DSH')
  }else if(method==='session/cancel'){
    if(prompt)result(prompt,{stopReason:'cancelled'})
    prompt=null
  }else if(method==='session/close')result(id)
  else error(id)
}
