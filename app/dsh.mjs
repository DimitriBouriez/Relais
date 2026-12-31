import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {EventEmitter,once} from 'node:events'
import {join,dirname} from 'node:path'
import {existsSync,readFileSync,realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dshID} from './dsh-history.mjs'
import manifest from '../package.json' with {type:'json'}

const unavailable='DSH ne répond pas. Vérifie son installation et son profil ACP.'
const privacy=fileURLToPath(new URL('./dsh-privacy.yml',import.meta.url))
const flash=fileURLToPath(new URL('./dsh-flash.yml',import.meta.url))
const pro=fileURLToPath(new URL('./dsh-pro.yml',import.meta.url))
const busy='Attends la fin de la demande DSH ou interromps-la.'
const expired='Cette demande DSH n’est plus en attente.'
const clean=s=>typeof s==='string'?s.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,''):''
const valid=s=>typeof s==='string'&&/^[\w.()+@:/-]{1,160}$/.test(s)

// Only the unmodified preview template needs a startup fix. A model change
// after initialize would leave image prompts turned off for the whole process.
function stockPreview(exe,home){
  try{
    const root=dirname(dirname(realpathSync(exe)))
    const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'))
    if(pkg.name!=='@deepseek-ai/dsh'||pkg.version!=='0.3.0-rc.4'||existsSync(join(home,'cordis.patch.yml')))return false
    const profile=join(home,'profiles/acp')
    if(!existsSync(profile))return true
    const {dsh}=JSON.parse(readFileSync(join(profile,'package.json'),'utf8'))
    const overrides=readFileSync(join(profile,'cordis.patch.yml'),'utf8').replace(/^#.*$/gm,'').trim()
    return overrides==='[]'&&dsh?.profile?.bundles?.join(',')==='@deepseek-ai/dsh-base,@deepseek-ai/dsh-acp-app'
  }catch{return false}
}

function options(list,key){
  const field=list.find(o=>o?.id===key&&o.type==='select')
  const choices=new Map()
  if(Array.isArray(field?.options))for(const group of field.options){
    for(const entry of Array.isArray(group?.options)?group.options:[group]){
      const wire=entry?.value
      let id=wire
      if(key==='model'&&typeof wire==='string'&&wire.startsWith('[')){
        let pair
        try{pair=JSON.parse(wire)}catch{continue}
        if(!Array.isArray(pair)||pair.length!==2||!pair.every(valid))continue
        id=pair.join('/')
      }else if(!valid(id))continue
      const label=[group?.options?clean(group.name):'',clean(entry.name)].filter(Boolean).join(' / ').slice(0,200)
      choices.set(id,{id,label:label||id,wire})
    }
  }
  const current=[...choices.values()].find(c=>c.wire===field?.currentValue)?.id||''
  return {current,choices}
}

// One stdio connection per session. The browser has no generic JSON-RPC tunnel.
class Harness extends EventEmitter {
  constructor(cfg,folder,mode,model){
    super()
    const home=cfg.dsh||join(cfg.home,'.dsh')
    const args=['--profile','acp','--patch',privacy]
    if(stockPreview(cfg.bin.dsh,home)){
      args.push('--patch',model==='deepseek-official/deepseek-v4-pro'?pro:flash)
      this.defaultModel='deepseek-official/deepseek-flash'
    }
    this.child=spawn(cfg.bin.dsh,args,{
      cwd:folder,env:{...cfg.env,DSH_HOME:home,DSH_PERMISSION_MODE:mode,PWD:folder},stdio:['pipe','pipe','ignore','ipc']
    })
    this.pid=this.child.pid
    this.seq=0
    this.tasks=new Map()
    this.tools=new Map()
    this.questions=new Map()
    this.screen='DeepSeek Harness · ACP\n'
    let line=''
    const fail=()=>this.child.kill('SIGTERM')
    this.child.on('error',()=>{})
    this.child.on('message',packet=>{
      if(packet?.op==='relais/models'&&!this.id)this.emit('catalog',packet.models)
      if(packet?.op==='relais/permissions-ready'){
        this.canSwitch=true
        this.emit('change')
      }
    })
    this.child.stdin.on('error',fail)
    this.child.stdout.on('error',fail)
    this.child.stdout.setEncoding('utf8').on('data',chunk=>{
      line+=chunk
      if(line.length>16*1024*1024)return fail()
      let end
      while((end=line.indexOf('\n'))>=0){
        const value=line.slice(0,end)
        line=line.slice(end+1)
        if(!value.trim())continue
        try{this.receive(JSON.parse(value))}catch{return fail()}
      }
    })
    this.child.once('close',(code,signal)=>{
      clearTimeout(this.timer)
      this.dead=true
      for(const task of this.tasks.values())task.reject(Error(unavailable))
      this.tasks.clear()
      this.questions.clear()
      this.tools.clear()
      this.emit('exit',{exitCode:code??1,signal})
    })
  }
  async initialize(){
    const init=await this.call('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'relais',version:manifest.version}})
    if(init.protocolVersion!==1||init.agentInfo?.name!=='deepseek-harness-acp')throw Error(unavailable)
    this.images=init.agentCapabilities?.promptCapabilities?.image===true
  }
  send(packet){
    if(this.dead||!this.child.stdin.writable)return false
    this.child.stdin.write(JSON.stringify({jsonrpc:'2.0',...packet})+'\n')
    return true
  }
  call(method,params,timeout=20000){
    return new Promise((resolve,reject)=>{
      const id=++this.seq
      if(!this.send({id,method,params}))return reject(Error(unavailable))
      const timer=timeout&&setTimeout(()=>{
        this.tasks.delete(id)
        reject(Error(unavailable))
        this.stop()
      },timeout)
      this.tasks.set(id,{resolve:res=>{clearTimeout(timer);resolve(res)},reject:err=>{clearTimeout(timer);reject(err)}})
    })
  }
  receive({id,method,params,result,error}){
    if(!method){
      const task=this.tasks.get(id)
      if(!task)return
      this.tasks.delete(id)
      // Protocol errors may contain private prompts, credentials or provider responses.
      if(error)task.reject(Error(unavailable))
      else task.resolve(result)
      return
    }
    const same=this.id&&params?.sessionId===this.id
    if(method==='session/update'&&same&&params.update)this.update(params.update)
    else if(method==='session/request_permission'&&id!=null){
      if(same&&this.since&&!this.closing&&!this.cancelling)this.ask(id,params)
      else this.reply(id)
    }else if(id!=null)this.send({id,error:{code:-32601,message:'Method not supported'}})
  }
  setOptions(list){
    if(!Array.isArray(list))return
    this.models=options(list,'model')
    this.efforts=options(list,'reasoning_effort')
  }
  catalog(){
    const choices=field=>[...field.choices.values()].map(({id,label})=>({id,label}))
    return {models:choices(this.models),efforts:choices(this.efforts),model:this.models.current,effort:this.efforts.current}
  }
  async setPermissions(from,mode){
    if(this.since||this.questions.size||this.changing||this.closing)throw Error(busy)
    const unsupported='Cette version de DSH ne permet pas de changer les droits dans le fil.'
    if(!this.canSwitch||!this.child.connected)throw Error(unsupported)
    const id=randomUUID()
    this.changing=true
    try{
      const result=once(this.child,'message',{signal:AbortSignal.timeout(6000)})
      this.child.send({op:'relais/permissions',sessionId:this.id,id,from,mode},()=>{})
      const [packet]=await result
      if(packet?.id!==id||!['ok','busy','unsupported'].includes(packet.status))throw Error()
      if(packet.status==='busy')throw Error(busy)
      if(packet.status==='unsupported')throw Error(unsupported)
    }catch(e){
      if(e.message===busy||e.message===unsupported)throw e
      // Do not accept another prompt if the effective mode is uncertain.
      this.stop()
      throw Error('Droits DSH non vérifiés. Le terminal a été arrêté. Vérifie les droits avant de reprendre ce fil.')
    }finally{this.changing=false}
  }
  async configure(model,effort){
    if(this.since||this.changing||this.closing)throw Error(busy)
    const changes=[['model','models',model],['reasoning_effort','efforts',effort]]
    const invalid='Ce réglage n’est pas proposé par DSH.'
    if(!model||model===this.models.current&&effort&&!this.efforts.choices.has(effort))throw Error(invalid)
    this.changing=true
    try{
      for(const [configId,key,value] of changes){
        // Selecting a model can change both the default effort and the list.
        if(!value||this[key].current===value)continue
        const option=this[key].choices.get(value)
        if(!option)throw Error(invalid)
        const result=await this.call('session/set_config_option',{sessionId:this.id,configId,value:option.wire})
        this.setOptions(result.configOptions)
        if(this[key].current!==value)throw Error(invalid)
      }
    }finally{
      this.changing=false
      this.emit('change')
    }
  }
  info(){
    const request=this.questions.keys().next().value
    return {model:this.models.current,effort:this.efforts.current,
      state:request?'waiting':this.since?'working':'idle',work:this.work||null,since:this.since||null,
      dsh:{images:this.images,request,error:this.error,cancelling:this.cancelling,replyId:this.replyId,canSwitch:!!this.canSwitch}}
  }
  append(line){
    this.screen=(this.screen+line).slice(-18000)
  }
  update(u){
    switch(u.sessionUpdate){
      case 'config_option_update':this.setOptions(u.configOptions);break
      case 'agent_thought_chunk':
        if(!this.since||this.work==='thinking')return
        this.work='thinking'
        break
      case 'agent_message_chunk':
        if(u.content?.type!=='text'||typeof u.content.text!=='string')return
        if(typeof u.messageId==='string'&&dshID.test(u.messageId)&&u.content.text.trim())this.replyId=u.messageId
        this.work='working'
        this.append(clean(u.content.text))
        break
      case 'tool_call':{
        this.work='working'
        const title=clean(u.title).slice(0,180)
        this.append('\n> '+title+'\n')
        this.tools.set(u.toolCallId,{title,input:u.rawInput})
        break
      }
      case 'tool_call_update':
        if(u.status==='completed'||u.status==='failed')this.tools.delete(u.toolCallId)
        break
      default:return
    }
    this.emit('change')
  }
  ask(id,params){
    const tool=this.tools.get(params.toolCall?.toolCallId)
    const options=Array.isArray(params.options)?params.options:[]
    const pick=kind=>options.find(o=>o?.kind===kind&&typeof o.optionId==='string')?.optionId
    const input=JSON.stringify(tool?.input,null,2)||''
    const allow=pick('allow_once'),deny=pick('reject_once')
    const canAllow=!!(allow&&allow!==deny&&tool?.title&&input&&input.length<=64000&&clean(input)===input)
    this.questions.set(randomUUID(),{id,allow,deny,details:{title:tool?.title||'',input:input.slice(0,64000),canAllow}})
    this.emit('change')
  }
  permission(request){
    const pending=this.questions.get(request)
    if(!pending||this.closing)throw Error(expired)
    return pending.details
  }
  reply(id,optionId){
    const outcome=optionId?{outcome:'selected',optionId}:{outcome:'cancelled'}
    this.send({id,result:{outcome}})
  }
  decide(request,allow){
    const details=this.permission(request)
    if(typeof allow!=='boolean'||allow&&!details.canAllow)throw Error(expired)
    const prompt=this.questions.get(request)
    this.questions.delete(request)
    this.reply(prompt.id,allow?prompt.allow:prompt.deny)
    this.emit('change')
  }
  prompt(text,files=[]){
    if(this.since||this.closing||this.changing)throw Error(busy)
    if(files.length&&!this.images)throw Error('Cette session DSH n’accepte pas les images.')
    const prompt=files.map(({ext,bytes})=>({type:'image',mimeType:'image/'+(ext==='jpg'?'jpeg':ext),data:bytes.toString('base64')}))
    if(text.trim())prompt.push({type:'text',text})
    this.error=null
    this.replyId=undefined
    this.work='working'
    this.since=Date.now()
    this.append('\n› '+text+'\n')
    this.emit('change')
    // A turn may wait indefinitely for the user to answer a permission request.
    this.call('session/prompt',{sessionId:this.id,prompt},0).then(result=>{
      if(result?.stopReason==='cancelled')this.error='Demande interrompue.'
    },()=>{
      this.error='DSH n’a pas pu terminer la demande. Vérifie ta connexion et ton modèle dans DSH.'
    }).finally(()=>{
      this.questions.clear()
      this.tools.clear()
      this.cancelling=false
      this.work=this.since=null
      this.append('\n')
      this.emit('change')
    })
  }
  cancel(){
    if(!this.since||this.cancelling)return
    this.cancelling=true
    this.send({method:'session/cancel',params:{sessionId:this.id}})
    for(const {id} of this.questions.values())this.reply(id)
    this.questions.clear()
    this.emit('change')
  }
  stop(){
    if(this.closing||this.dead)return
    this.closing=true
    this.cancel()
    this.timer=setTimeout(()=>{if(!this.dead)this.child.kill('SIGKILL')},4500)
    const end=()=>this.child.stdin.end()
    if(this.id)this.call('session/close',{sessionId:this.id},3000).then(end,end)
    else end()
  }
}

export async function listDshModels(cfg){
  const probe=new Harness(cfg,cfg.home,'read-only')
  try{
    await probe.initialize()
    if(!probe.child.connected)throw Error(unavailable)
    const reply=once(probe,'catalog',{signal:AbortSignal.timeout(6000)})
    probe.child.send({op:'relais/models',preferred:probe.defaultModel},()=>{})
    const [rows]=await reply
    const choices=new Map()
    const grouped=new Set(rows.map(m=>m?.provider)).size>1
    for(const entry of rows){
      if(!valid(entry?.provider)||!valid(entry.model)||!Array.isArray(entry.efforts))continue
      const id=entry.provider+'/'+entry.model
      const label=((grouped?(clean(entry.group)||entry.provider)+' / ':'')+(clean(entry.name)||entry.model)).slice(0,200)
      const efforts=[...new Set(entry.efforts.filter(valid))]
      choices.set(id,{id,label,efforts,effort:efforts.includes(entry.effort)?entry.effort:'',preferred:id===probe.defaultModel})
    }
    if(!choices.size)throw Error(unavailable)
    return [...choices.values()]
  }finally{probe.stop()}
}

export async function openDsh(cfg,folder,native,mode='workspace-write',model){
  if(native&&!dshID.test(native))throw Error('Identifiant DSH invalide.')
  const session=new Harness(cfg,folder,mode,native?undefined:model)
  let resuming=false
  try{
    await session.initialize()
    const params={cwd:folder,mcpServers:[]}
    resuming=!!native
    const result=native?await session.call('session/resume',{...params,sessionId:native}):await session.call('session/new',params)
    session.id=native||result.sessionId
    if(!dshID.test(session.id)||session.dead)throw Error(unavailable)
    session.setOptions(result.configOptions||[])
    return session
  }catch{
    session.stop()
    throw Error(resuming?'DSH n’a pas pu reprendre ce fil. Vérifie son dossier et ferme toute autre session qui l’utilise.':unavailable)
  }
}
