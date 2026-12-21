import {openSync,closeSync,constants,fstatSync,readFileSync,readdirSync,lstatSync} from 'node:fs'
import {join,isAbsolute} from 'node:path'
import * as zlib from 'node:zlib'
import {StringDecoder} from 'node:string_decoder'

export const dshID=/^(?:session-)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const dirs=root=>readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name)
const month=time=>new Date(time).toISOString().slice(0,7)
const model=id=>typeof id==='string'&&/^[\w.()+@:/-]{1,160}$/.test(id)?id:''
const MB=1024*1024

// Each flush may append a new Zstandard frame. A line or UTF-8 character can
// straddle two frames. Keep only the current frame and an unfinished line.
function* frames(file){
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  let raw
  try{
    const stat=fstatSync(fd)
    if(!stat.isFile()||stat.size>64*MB)throw Error('DSH log limit')
    raw=readFileSync(fd)
  }finally{closeSync(fd)}
  if(!file.endsWith('.zstd')){yield raw;return}
  let total=0
  for(let offset=0;offset<raw.length;){
    const {buffer,engine}=zlib.zstdDecompressSync(raw.subarray(offset),{info:true,
      maxOutputLength:32*MB,params:{[zlib.constants.ZSTD_d_windowLogMax]:25}})
    total+=buffer.length
    if(!engine.bytesWritten||total>256*MB)throw Error('DSH frame limit')
    offset+=engine.bytesWritten
    yield buffer
  }
}
function* records(file){
  const decoder=new StringDecoder('utf8')
  let pending=''
  for(const buffer of frames(file)){
    const lines=(pending+decoder.write(buffer)).split('\n')
    pending=lines.pop()
    if(pending.length>32*MB)throw Error('DSH line limit')
    for(const line of lines)if(line)yield JSON.parse(line)
  }
  // An uncommitted last line is retried when the file size changes.
  pending+=decoder.end()
  if(pending.trim())try{yield JSON.parse(pending)}catch{}
}
function visible(row){
  const data=row.data
  const user=row.type==='user/message'&&data?.role==='user'&&data.source?.kind==='user'
  const reply=row.type==='assistant/message'&&data?.message?.role==='assistant'
  if(!user&&!reply)return
  const blocks=user?data.content:data.message.content
  if(!Array.isArray(blocks))return
  const text=blocks.map(b=>b?.type==='text'&&typeof b.text==='string'?b.text:
    user&&b?.type==='image'?'[Image jointe]':'').filter(Boolean).join('\n')
  if(!text.trim())return
  const message={role:user?'user':'assistant',text,at:row.time,key:'m'+row.seq}
  if(reply&&typeof data.message.id==='string'&&dshID.test(data.message.id))message.replyId=data.message.id
  return message
}
function summary(file,id){
  const stream=records(file),head=stream.next().value
  if(head?.type!=='session'||head.version!==4||head.id!==id||!isAbsolute(head.cwd)||
    /[\x00-\x1f]/.test(head.cwd)||head.delegationDepth>0||head.origin==='subagent')return
  const row={file,folder:head.cwd,at:head.createdAt}
  const usage={}
  let sandbox,approval
  for(const event of stream){
    const {type,time,data}=event
    if(Number.isSafeInteger(time))row.at=time
    if(type==='session/title'&&typeof data?.title==='string')row.title=data.title.slice(0,240)
    if(type==='user/message'&&!row.preview)row.preview=visible(event)?.text.slice(0,240)
    if(type==='sandbox/mode')sandbox=data?.mode
    if(type==='approval/policy')approval=data?.policy
    const selection=type==='model/selection'?data:type==='request/header'?data?.header?.config:
      type==='assistant/message'?data?.message?.source:null
    if(model(selection?.model))row.model=[model(selection.provider),selection.model].filter(Boolean).join('/')
    if(model(selection?.reasoningEffort))row.effort=selection.reasoningEffort
    const total=data?.usage?.totalTokens
    if(type==='assistant/message'&&Number.isSafeInteger(total)&&total>=0&&Number.isSafeInteger(time)){
      const key=month(time)
      usage[key]=(usage[key]||0)+total
    }
    if(type==='turn/end')row.dshEnd=['error','aborted'].includes(data?.reason?.kind)?data.reason.kind:null
    if(type==='turn/start')row.dshEnd=null
  }
  row.title||=row.preview
  // The last effective settings win over an earlier preset name.
  if(['read-only','workspace-write','danger-full-access'].includes(sandbox)&&['ask','never'].includes(approval)){
    row.dshMode=sandbox
    row.full=sandbox==='danger-full-access'
  }
  return {row,usage}
}
export class DshHistory {
  constructor(home){
    this.root=join(home,'sessions')
    this.cache=new Map()
  }
  scan(add){
    const next=new Map()
    let partial=false
    const root=lstatSync(this.root,{throwIfNoEntry:false})
    if(root?.isDirectory())for(const dir of dirs(this.root)){
      const project=join(this.root,dir)
      for(const id of dirs(project)){
        if(!dshID.test(id))continue
        const base=join(project,id,'session.v4.jsonl')
        try{
          const file=lstatSync(base+'.zstd',{throwIfNoEntry:false})?base+'.zstd':base
          const st=lstatSync(file,{throwIfNoEntry:false})
          if(!st?.isFile()||!st.size)continue
          const stamp=[st.ino,st.size,st.mtimeMs].join(':')
          let item=this.cache.get(file)
          if(item?.stamp!==stamp){
            const result=summary(file,id)
            if(!result)continue
            item={stamp,...result}
          }
          next.set(file,item)
          add('dsh',id,{...item.row,size:st.size})
        }catch{partial=true}
      }
    }
    this.cache=next
    if(partial)throw Error('Incomplete DSH history')
  }
  usage(){
    const key=month(Date.now())
    let tokens=0
    for(const {usage} of this.cache.values())tokens+=usage[key]||0
    return {month:key,tokens}
  }
}
export function sessionRecords(item){
  const stream=records(item.file),head=stream.next().value
  if(head?.type!=='session'||head.id!==item.native||head.version!==4||head.cwd!==item.folder)return []
  return stream
}
export function dshFork(item,through){
  const messages=[]
  let summary
  for(const row of sessionRecords(item)){
    if(!Number.isSafeInteger(row.seq))continue
    if(row.seq>through)break
    if(row.type==='compaction/summary'){
      const end=row.data?.shadowedRange?.end,blocks=row.data?.summary
      if(Number.isSafeInteger(end)&&end>=0&&end<row.seq&&Array.isArray(blocks)){
        const text=blocks.filter(b=>b?.type==='text'&&typeof b.text==='string').map(b=>b.text).join('\n').trim()
        if(text)summary={role:'summary',text,end}
      }
    }
    const m=visible(row)
    if(m)messages.push(m)
    if(row.seq===through)break
  }
  // A checkpoint can leave recent messages before the summary event intact.
  if(summary)messages.splice(messages.findLastIndex(m=>Number(m.key.slice(1))<=summary.end)+1,0,summary)
  return messages.reverse()
}
export function dshMessages(item,before,limit){
  const messages=[]
  let bytes=0,more=false
  for(const row of sessionRecords(item)){
    if(!Number.isSafeInteger(row.seq))continue
    if(before!=null&&row.seq>=before)break
    const m=visible(row)
    if(!m)continue
    messages.push(m)
    bytes+=m.text.length
    while(messages.length>1&&(messages.length>limit||bytes>750000)){
      bytes-=messages.shift().text.length
      more=true
    }
  }
  return {messages,before:more?Number(messages[0].key.slice(1)):null}
}
