// Les bases et les journaux des outils restent la source de vérité.
import { DatabaseSync } from 'node:sqlite'
import { openSync, readSync, closeSync, existsSync, statSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parentPort, workerData } from 'node:worker_threads'
import { DshHistory,dshMessages,dshFork,dshID,sessionRecords } from './dsh-history.mjs'
import { threadMetrics } from './metrics.mjs'

const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const validID = new RegExp('^(?:' + uuid + '|ses_[a-z0-9_-]{8,90})$', 'i')
const titleOf = s => String(s || '').replace(/\s+/g,' ').trim().slice(0,160)
const when = t => typeof t === 'number' ? (t < 1e11 ? t*1000 : t) : Date.parse(t) || 0
const info = f => statSync(f,{throwIfNoEntry:false})
const entries = d => { try { return readdirSync(d) } catch { return [] } }
const json = s => { try { return JSON.parse(s) } catch { return null } }
const readJson = p => { try { return json(readFileSync(p,'utf8')) } catch { return null } }
function localFile(root,file) {
  try {
    const path = realpathSync(file)
    return path.startsWith(realpathSync(root) + sep) && info(path)?.isFile() ? path : null
  } catch { return null }
}
function dbRead(file,fn) {
  if (!existsSync(file)) return
  const db = new DatabaseSync(file,{readOnly:true, allowExtension:false})
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000')
    return fn(db)
  } finally { db.close() }
}
function lines(file) {
  try { return readFileSync(file,'utf8').split('\n').filter(Boolean).map(json).filter(Boolean) }
  catch { return [] }
}
function readPart(file,start,len) {
  const fd=openSync(file,'r')
  try {
    const buf=Buffer.allocUnsafe(len)
    return buf.subarray(0,readSync(fd,buf,0,len,start))
  } finally { closeSync(fd) }
}
// Lecture par tranche depuis la fin. Les gros résultats d'outils ne deviennent pas du HTML.
function sample(file,size) {
  const n=49152
  const head=readPart(file,0,Math.min(n,size)).toString()
  const tail=size>n ? readPart(file,Math.max(n,size-n),Math.min(n,size-n)).toString() : ''
  return (head+(size>2*n?'\n':'')+tail).split('\n').filter(x=>x[0]==='{').map(json).filter(Boolean)
}
export function desktopEntries(dir,secondName) {
  const ids=new Map()
  if(!dir)return ids
  // Lire les attributs utiles uniquement. Aucune commande .desktop n'est évaluée.
  for(const name of entries(dir).filter(n=>n.endsWith('.desktop'))) {
    const file=localFile(dir,join(dir,name))
    if(!file || info(file).size>65536) continue
    const text=readFileSync(file,'utf8')
    const label=text.match(/^Name=(.+)$/m)?.[1]
    for(const entry of text.split(/^\[Desktop /m)) {
      const command=entry.match(/^Exec=(.*)$/m)?.[1]
      if(!command || !label) continue
      const part=command.match(/(?:^|\s)-x\s+"(?:[^"\s]*\/)?([\w.-]+)\s+([^"]+)"/)
      if(!part) continue
      const [,exe,rest]=part
      const pro=!!secondName&&exe===secondName
      if(!pro&&!['codex','claude','agy','opencode'].includes(exe))continue
      const tool=pro?'agy':exe==='claude'?'cc':exe
      const args=rest.split(/\s+/)
      const id=args.find(v=>validID.test(v))
      if(!id || !args.some(a=>['resume','--resume','--conversation','--session'].includes(a))) continue
      const old=entry.startsWith('Action ')
      const key=tool+':'+id
      if(ids.has(key)&&old) continue
      const mi=args.findIndex(a=>a==='-m'||a==='--model')
      ids.set(key,{shortcut:true,old,title:titleOf(label)+(old?' (précédente)':''),
        folder:command.match(/(?:^|\s)-d\s+(?:"([^"]+)"|(\S+))/)?.slice(1).find(Boolean),
        pro,model:mi>=0?args[mi+1]:'',effort:args.find(v=>v.startsWith('model_reasoning_effort='))?.split('=')[1] || ''})
    }
  }
  return ids
}
function bodyParts(content) {
  if(typeof content==='string') return content
  if(!Array.isArray(content)) return ''
  return content.flatMap(c=> {
    if(['input_text','output_text','text'].includes(c?.type)) return [c.text||'']
    if(['image','input_image'].includes(c?.type)) return ['[Image jointe]']
    return []
  }).join('\n')
}
function unwrapPastes(text) {
  if(typeof text!=='string'||!text.includes('</pasted_content'))return text
  // La fermeture peut répéter un identifiant non numérique. Conserver les paires incohérentes.
  return text.replace(/<pasted_content\b([^>]*)>([\s\S]*?)<\/pasted_content(?:\s+(id="[^"\s<>]+"))?\s*>/g,
    (block,attrs,body,id)=>id&&attrs.trim()!==id?block:body)
}
function cleanUser(text) {
  // Les outils conservent parfois à la fois le bloc image et son numéro dans le texte.
  if(text.includes('[Image jointe]'))text=text
    .replace(/<image\b[^>]*>\s*\[Image jointe\]\s*<\/image>/gi,'[Image jointe]')
    .replace(/\[image\s+#?\d+\]/gi,'').trim()
  if(/^\s*(?:# AGENTS\.md instructions\b|<(?:environment_context|system-reminder|local-command(?:-caveat|-stdout)?|command-name|permissions instructions|INSTRUCTIONS|subagent_notification|task-notification|user_instructions|context_summary)\b)/i.test(text)) return ''
  if(text.startsWith('<send_user_message_question_reply>')) {
    const reply=json(text.replace(/<\/?send_user_message_question_reply>/g,''))
    return Array.isArray(reply)?reply.map(q=>q.answer).join('\n'):''
  }
  return unwrapPastes(text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g,'')).trim()
}
function visible(tool,row) {
  let role, text, at=when(row.timestamp||row.created_at), partial=false
  if(tool==='codex') {
    const p=row.payload
    if(row.type==='event_msg'&&p?.type==='item_completed'){
      // Seuls les messages livrés en cours de tâche manquent dans response_item.
      // Le texte affiché contient déjà les questions et leurs choix.
      const item=p.item
      if(item?.type!=='AgentMessage'||item.delivery!=='async'||!Array.isArray(item.content))return
      role='assistant'
      text=item.content.filter(c=>c?.type==='Text'&&typeof c.text==='string').map(c=>c.text).join('\n')
    }else{
      if(row.type!=='response_item'||p?.type!=='message'||!['assistant','user'].includes(p.role))return
      role=p.role
      text=bodyParts(p.content)
      partial=p.phase==='commentary'
    }
  } else if(tool==='cc') {
    if(row.isMeta||row.isSidechain||row.isCompactSummary)return
    if(row.type==='attachment'){
      // Only a delivered human prompt belongs in the conversation. Queue events can be cancelled.
      const a=row.attachment
      if(a?.type!=='queued_command'||a.commandMode!=='prompt'||a.origin?.kind!=='human'||a.humanTurn!==true||a.isMeta)return
      role='user'
      text=bodyParts(a.prompt)
    }else{
      if(!['user','assistant'].includes(row.type))return
      role=row.type
      const content=row.message?.content
      text=bodyParts(content)
      // CC marks its visible terminal summaries separately from private thinking.
      if(role==='assistant'&&row.thinkingDisplay==='updates'&&row.staysIfReplyIsCut===true&&
        Array.isArray(content)&&content.length===1&&content[0]?.type==='thinking'&&typeof content[0].thinking==='string'){
        text=content[0].thinking
        partial=true
      }
    }
  } else if(tool==='agy') {
    if(!['USER_INPUT','PLANNER_RESPONSE'].includes(row.type)||typeof row.content!=='string') return
    role=row.type==='USER_INPUT'?'user':'assistant'
    text=row.content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/)?.[1]??row.content
    text=text.replace(/<(?:ADDITIONAL_METADATA|USER_SETTINGS)>[\s\S]*$/,'')
  }
  if(role==='user') text=cleanUser(text||'')
  if(!text?.trim()) return
  return {role,text:text.trim(),at,partial}
}
// Une limite porte sur une ligne entière, même si elle traverse plusieurs blocs.
function* reverseLines(file,end) {
  // Un message de 16 Mio de captures encodées en base64 peut occuper 22 Mio.
  // Mémoriser les tranches sans recopier la ligne à chaque lecture.
  const max=24*1024*1024
  let tail=[],length=0
  while(end>0) {
    const start=Math.max(0,end-256*1024)
    const buf=readPart(file,start,end-start)
    if(buf.length!==end-start)return // Le journal vient d'être tronqué.
    let pos=buf.length
    while(pos>0) {
      const delim=buf.lastIndexOf(10,pos-1)
      const part=buf.subarray(delim+1,pos)
      length+=part.length
      if(length>max)tail=null
      if(delim===-1&&start!==0) {
        if(tail!==null)tail.push(part)
        break
      }
      if(tail!==null&&length){
        const head=length>2200000?Buffer.concat([part,tail.at(-1)],1600).toString('utf8'):''
        if(!head||/"(?:role|type)"\s*:\s*"(?:user|USER_INPUT|queued_command)"/.test(head)){
          const data=tail.length?Buffer.concat([part,...tail.reverse()],length):part
          yield {offset:start+delim+1,data}
        }
      }
      tail=[]
      length=0
      pos=delim
    }
    end=start
  }
}
// Read only explicit text summaries. A replacement history may contain private
// instructions, tool output or opaque state that cannot be used by another CLI.
function savedSummary(tool,row){
  let text
  if(tool==='cc'&&row.type==='user'&&row.isCompactSummary&&!row.isSidechain){
    text=bodyParts(row.message?.content)
    if(text.startsWith('This session is being continued')){
      text=text.split(/\nSummary:\s*/)[1]?.split(/\nIf you need specific details from before compaction/)[0]
    }
  }
  if(tool==='agy'&&row.type==='CHECKPOINT'&&row.status==='DONE'&&typeof row.content==='string')
    text=row.content.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1]
  if(tool==='codex'&&row.type==='compacted')text=row.payload?.message
  return summaryText(text)
}
function summaryText(text){
  if(typeof text!=='string')return ''
  return text.replace(/<(system-reminder|analysis|thinking|think)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi,'').trim()
}
function* fileRecords(item,before){
  const f=item.file
  const size=f&&info(f)?.size
  if(!size)return
  // Le curseur est un décalage en octets dans le fil reconstitué.
  const start=item.base?.end??0
  const end=Math.min(before??Infinity,start+size)
  if(end>start)for(const row of reverseLines(f,end-start)){
    row.offset+=start
    yield row
  }
  if(start)yield* reverseLines(item.base.file,Math.min(end,start))
}
function* fileMessages(item,before,through){
  let completed
  for(const {offset,data} of fileRecords(item,before)) {
    if(through!=null&&offset>through&&item.tool!=='codex')continue
    // Une sortie d'outil volumineuse ne doit pas retarder la lecture du fil.
    if(data.length>64000&&!/"(?:role|queued_command|AgentMessage|USER_INPUT|PLANNER_RESPONSE|CHECKPOINT|compacted|task_complete)"/.test(data.toString('utf8',0,1600)))continue
    const row=json(data.toString('utf8'))
    if(!row)continue
    if(through!=null&&offset>through){
      // A native fork can end only at a completed answer, never at an
      // intermediate message in the same turn.
      const p=row.payload
      if(row.type==='event_msg'&&p?.type==='task_complete')completed=p
      else if((row.type==='event_msg'&&['task_started','turn_aborted'].includes(p?.type))||visible(item.tool,row))completed=null
      continue
    }
    if(through!=null&&offset<through){
      const text=savedSummary(item.tool,row)
      if(text){yield {role:'summary',text};continue}
    }
    const m=visible(item.tool,row)
    if(!m)continue
    m.key='m'+offset
    if(offset===through&&completed&&m.role==='assistant'&&row.payload?.phase==='final_answer'&&
       typeof completed.last_agent_message==='string'&&completed.last_agent_message.trim()===m.text&&validID.test(completed.turn_id))m.turn=completed.turn_id
    yield m
  }
}
function fromFile(item,before,limit) {
  const messages=[]
  let bytes=0
  for(const m of fileMessages(item,before)){
    messages.push(m)
    bytes+=m.text.length
    if(messages.length>=limit||bytes>=750000)return {messages:messages.reverse(),before:Number(m.key.slice(1))||null}
  }
  return {messages:messages.reverse(),before:null}
}
function openMessages(item,before,limit,through,review,handoff) {
  return dbRead(item.db,db=>{
    let cursor=before??Number.MAX_SAFE_INTEGER
    const position=db.prepare("SELECT seq FROM session_message WHERE session_id=? AND id=?")
    if(through!=null){
      const hit=position.get(item.native,through)
      if(!hit)return null
      cursor=hit.seq+1
    }
    const query=db.prepare("SELECT id,seq,type,time_created,data FROM session_message WHERE session_id=? AND seq<? AND type IN ('assistant','user','compaction') ORDER BY seq DESC LIMIT 100")
    const parts=db.prepare("SELECT ordinal,data FROM session_part WHERE session_id=? AND message_id=? AND type='text' ORDER BY ordinal")
    function* records(){
      let held
      for(;;) {
        const rows=query.all(item.native,cursor)
        for(const row of rows) {
          cursor=row.seq
          if(held&&cursor<held.keep){yield held;held=null}
          if(row.type==='compaction'&&(through==null||held))continue
          const msg=json(row.data)
          if(!msg)continue
          if(row.type==='compaction'){
            // A completed summary can keep a tail of earlier messages verbatim.
            if(msg.status!=='completed'||msg.native)continue
            const text=summaryText(msg.summary),start=msg.metadata?.keepID
            if(!text)continue
            if(!start)yield {role:'summary',text}
            else if(typeof start==='string'){
              const keep=position.get(item.native,start)?.seq
              if(Number.isSafeInteger(keep)&&keep<cursor)held={role:'summary',text,keep}
            }
            continue
          }
          const content=Array.isArray(msg.content)?msg.content.slice():[]
          if(row.type==='assistant') for(const p of parts.all(item.native,row.id)) content[p.ordinal]=json(p.data)
          const text=(row.type==='user'?cleanUser(msg.text||''):bodyParts(content)).trim()
          if(text)yield {key:row.id,role:row.type,at:row.time_created,text}
        }
        if(rows.length<100)break
      }
      if(held)yield held
    }
    if(through!=null)return forkContext(records(),through,review,handoff)
    const messages=[]
    let bytes=0
    for(const m of records()){
      messages.push(m)
      bytes+=m.text.length
      if(messages.length>=limit||bytes>=750000)return {messages:messages.reverse(),before:cursor}
    }
    return {messages:messages.reverse(),before:null}
  })
}
// Leave space for role labels, the question and edits in the 120k composer.
const contextLimit=106000
const cost=m=>m.text.length+24
function excerpt(text,limit){
  if(text.length<=limit)return text
  const n=Math.floor((limit-5)/2)
  return text.slice(0,n).replace(/[\uD800-\uDBFF]$/,'')+'\n[…]\n'+text.slice(-n).replace(/^[\uDC00-\uDFFF]/,'')
}
function shorten(messages){
  // Keep the newest exchanges verbatim. Reduce adjacent older groups in
  // chronological order, retaining the opening and substantive replies.
  let rest=contextLimit,n=0
  while(n<messages.length&&cost(messages[n])<=(n?rest-36000:rest-1000))rest-=cost(messages[n++])
  if(!n){
    const m=messages[0],text=excerpt(m.text,contextLimit-24)
    return [{...m,text,clipped:m.clipped||text!==m.text}]
  }
  let older=messages.slice(n).reverse()
  while(older.length*200>rest){
    const next=[]
    for(let i=0;i<older.length;i+=4){
      const batch=older.slice(i,i+4)
      const first=i?batch.find(m=>m.role==='user')||batch[0]:batch[0]
      const last=batch.findLast(m=>m.role==='assistant'&&!m.partial)||batch.at(-1)
      next.push(...batch.filter(m=>m===first||m===last))
    }
    older=next
  }
  const excerpts=older.map((m,i)=>{
    const text=excerpt(m.text,Math.floor(rest/(older.length-i))-24)
    rest-=text.length+24
    return {...m,text,clipped:m.clipped||text!==m.text}
  })
  return messages.slice(0,n).concat(excerpts.reverse())
}
// Mask high-confidence credential patterns in handoffs and summary previews.
// The user still reviews the draft before sending it.
function maskCredentials(text){
  return text.replace(/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g,'[***]')
    .replace(/\b(?:sk-[a-zA-Z0-9_-]{18,}|gh[pousr]_[a-zA-Z0-9_]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g,'[***]')
    .replace(/(\bBearer[ \t]+)[\w./+=~-]{12,}/gi,'$1[***]')
    .replace(/(\b(?:\w+_)?(?:api[_-]?key|password|access_token|secret_key)["']?[ \t]*[:=][ \t]*)(?:"[^"\n]+"|'[^'\n]+'|[^\s,;]+)/gi,'$1[***]')
}
// A review must start from the original text, never from the local excerpts.
// Reserve room for the generated summary and keep the latest messages intact.
function reviewFork(messages,target){
  let room=80000,index=0,split=false
  while(index<messages.length&&cost(messages[index])<=room)room-=cost(messages[index++])
  if(!index){
    const m=messages[0]
    let cut=m.text.length-(room-24)
    if(/[\uDC00-\uDFFF]/.test(m.text[cut]))cut++
    messages.splice(0,1,{...m,text:m.text.slice(cut)},{...m,text:m.text.slice(0,cut)})
    index=1
    split=true
  }
  const plain=({role,text})=>({role,text})
  const recent=messages.slice(0,index).reverse().map(plain)
  const older=messages.slice(index).reverse().map(plain)
  let masked=false
  for(const m of older){
    const text=maskCredentials(m.text)
    if(text!==m.text)masked=true
    m.text=text
  }
  return {target,recent,older,split,masked}
}
function forkContext(records,key,review=false,handoff=false){
  let target,checkpoint,shortened=false,size=0,count=0,messages=[]
  const recent=[]
  let masked=false
  const protect=value=>{
    const text=maskCredentials(value)
    if(text!==value)masked=true
    return text
  }
  for(const m of records){
    if(!target){
      if(m.key!==key||handoff&&m.partial)return null
      target={at:m.at,length:m.text.length,role:m.role,turn:m.turn}
    }
    if(handoff&&m.partial)continue
    if(m.role==='summary'){
      const text=summaryText(m.text)
      if(text)checkpoint??={index:messages.length,count,text:protect(text)}
    }else{
      count++
      const text=protect(m.text)
      messages.push({role:m.role,text,partial:!!m.partial})
      if(handoff&&!review&&recent.length<10)recent.push({role:m.role,text})
      size+=text.length+24
    }
    if(checkpoint&&(shortened||size>contextLimit)){
      messages.length=checkpoint.index
      count=checkpoint.count
      messages.push({role:'summary',text:checkpoint.text})
      size=messages.reduce((n,r)=>n+cost(r),0)
      break
    }
    // Bound memory even for very long logs without a readable checkpoint.
    if(review&&size>8000000)return {tooLarge:true}
    if(!review&&size>4*contextLimit){
      messages=shorten(messages)
      size=messages.reduce((n,r)=>n+cost(r),0)
      shortened=true
    }
  }
  if(!target)return null
  if(review){
    if(size>8000000)return {tooLarge:true}
    if(size<=contextLimit)return null
    const plan=reviewFork(messages,target)
    plan.masked||=masked
    return plan
  }
  if(size>contextLimit){messages=shorten(messages);shortened=true}
  const kept=messages.filter(m=>m.role!=='summary')
  const excerpts=kept.filter(m=>m.clipped).length
  const coverage={full:kept.length-excerpts,excerpts,omitted:count-kept.length}
  const result={target,shortened,masked,coverage,messages:messages.reverse().map(({role,text})=>({role,text}))}
  if(handoff){
    // Keep the short option independent of any earlier excerpts or checkpoint.
    if(shortened||result.messages[0]?.role==='summary'||messages.length>recent.length||size>28000){
      let room=28000
      result.recent=[]
      for(const m of recent){
        if(cost(m)>room){
          if(!result.recent.length){
            result.recentClipped=true
            result.recent.push({...m,text:excerpt(m.text,room-24)})
          }
          break
        }
        result.recent.unshift(m)
        room-=cost(m)
      }
    }
  }
  return result
}

export class Catalogue {
  constructor({home,desktop,codex,data,cc,agyHome,secondName,dsh}) {
    this.home=home;this.desktop=desktop
    this.agyHome=agyHome
    this.secondName=secondName
    this.cx=codex||join(home,'.codex')
    this.cc=cc||join(home,'.claude')
    this.data=data||join(home,'.local/share')
    this.dsh=new DshHistory(dsh||join(home,'.dsh'))
    this.map=new Map();this.cache=new Map()
  }
  scan() {
    const home=this.home, shortcuts=desktopEntries(this.desktop,this.secondName)
    const result=new Map(), errors=[]
    const add=(tool,native,fields)=>{
      if(!(tool==='dsh'?dshID:validID).test(native))return
      const id=tool+':'+native
      const shortcut=shortcuts.get(id)
      const link=shortcut&&!!shortcut.pro===!!fields.pro?shortcut:null
      const folder=link?.folder||fields.folder||home
      const title=link?.title||titleOf(fields.title)||'Conversation sans titre'
      const at=Math.floor(fields.at||0)
      const row={...fields,id,native,tool,title,folder,at,
        shortcut:!!link,old:!!link?.old,model:link?.model||fields.model||'',effort:link?.effort||fields.effort||'',
        pro:!!fields.pro,missing:!isAbsolute(folder)||!info(folder)?.isDirectory()}
      if(link?.model)row.presetModel=link.model
      if(link?.effort)row.presetEffort=link.effort
      row.preview=titleOf(fields.preview)
      if(row.preview===title)row.preview=''
      result.set(id,row)
    }
    const source=(name,fn)=>{try { fn() } catch {errors.push(name)}}
    source('Codex',()=>{
      const index=new Map(lines(join(this.cx,'session_index.jsonl')).map(r=>[r.id,r.thread_name]))
      const base=entries(this.cx).filter(n=>/^state_\d+\.sqlite$/.test(n)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1)
      if(base) dbRead(join(this.cx,base),db=>{
        for(const row of db.prepare('SELECT id,rollout_path,cwd,source,updated_at,updated_at_ms,title,name,first_user_message,model,reasoning_effort,archived,approval_mode,sandbox_policy FROM threads').all()) {
          const file=localFile(this.cx,row.rollout_path||'')
          const mode=json(row.sandbox_policy)
          add('codex',row.id,{file,folder:row.cwd,at:row.updated_at_ms||when(row.updated_at),
            title:row.name||index.get(row.id)||row.title,preview:row.first_user_message,model:row.model,effort:row.reasoning_effort,
            archived:!!row.archived,background:row.source==='exec'||!!row.source?.startsWith('{"subagent'),
            full:row.approval_mode==='never' && ['disabled','danger-full-access'].includes(mode?.type),size:file?info(file)?.size:0})
        }
      })
      // Un journal peut exister avant son enregistrement dans la base.
      // Le deuxième identifiant de certains noms de fichiers désigne un segment.
      const indexed=new Set(result.keys()), originals=new Map()
      const rollout=new RegExp('('+uuid+')(?:_('+uuid+'))?\\.jsonl$','i')
      const walk=(dir,depth)=>{
        for(const n of entries(dir)){
          const f=join(dir,n)
          if(depth<3&&/^\d{2,4}$/.test(n)) {walk(f,depth+1);continue}
          const [,native,segment]=n.match(rollout)||[]
          if(!native)continue
          if(!segment)originals.set(native,f)
          const key='codex:'+native
          if(indexed.has(key)||(!segment&&result.has(key))||!localFile(this.cx,f))continue
          const st=info(f), rows=sample(f,st.size), meta=rows.find(x=>x.type==='session_meta')?.payload
          if(!meta||meta.id&&meta.id!==native)continue
          if(result.has(key)&&meta.history_base?.thread_id!==native)continue
          const preview=rows.map(r=>visible('codex',r)).find(m=>m?.role==='user')?.text
          add('codex',native,{file:f,folder:meta.cwd,at:st.mtimeMs,title:index.get(native)||preview,preview,
            background:meta.source==='exec'||typeof meta.source==='object',size:st.size})
        }
      }
      walk(join(this.cx,'sessions'),0)
      for(const [native,path] of originals){
        const row=result.get('codex:'+native)
        if(!row?.file||row.file===path||!row.file.includes(native+'_'))continue
        const file=localFile(this.cx,path)
        if(!file||file===row.file)continue
        const header=f=>sample(f,info(f).size).find(r=>r.type==='session_meta')?.payload
        const first=header(file), next=header(row.file)
        const link=next?.history_base, end=link?.end_byte_offset
        // Ne pas rattacher les fils dérivés ni la partie abandonnée après la reprise.
        if(link?.thread_id!==native||first?.id!==native||next.id!==native)continue
        if(first.creator_user_id!==next.creator_user_id||first.creator_account_id!==next.creator_account_id)continue
        if(!Number.isSafeInteger(end)||end<=0||end>info(file).size||readPart(file,end-1,1)[0]!==10)continue
        row.base={file,end}
        row.size+=end
      }
    })
    source('CC',()=>{
      const root=join(this.cc,'projects')
      const prompts=new Map()
      for(const e of lines(join(this.cc,'history.jsonl'))) if(e.sessionId&&!prompts.has(e.sessionId)&&!e.display?.startsWith('/')) prompts.set(e.sessionId,e)
      for(const d of entries(root)){
        for(const name of entries(join(root,d))){
          if(!name.endsWith('.jsonl')||!validID.test(name.slice(0,-6))) continue
          const f=localFile(root,join(root,d,name))
          if(!f)continue
          const native=name.slice(0,-6), st=info(f), h=prompts.get(native)
          const cached=this.cache.get(f)
          if(cached?.at===st.mtimeMs&&cached.size===st.size){ add('cc',native,cached);continue }
          const rows=sample(f,st.size), last=k=>rows.findLast(r=>r.type===k)
          const u=rows.find(r=>r.type==='user'&&!r.isMeta)
          const preview=unwrapPastes(h?.display)||(u?visible('cc',u)?.text:null)
          const a=last('assistant')
          const rec={file:f,at:st.mtimeMs,size:st.size,folder:u?.cwd||a?.cwd||h?.project,preview,
            title:last('custom-title')?.customTitle||last('ai-title')?.aiTitle||preview||unwrapPastes(last('last-prompt')?.lastPrompt),
            background:!!u?.isSidechain||!!u?.entrypoint?.startsWith('sdk-'),model:a?.message?.model,effort:typeof a?.effort==='string'?a.effort:'',
            full:(last('permission-mode')?.permissionMode||u?.permissionMode)==='bypassPermissions'}
          this.cache.set(f,rec);add('cc',native,rec)
        }
      }
    })
    for(const pro of (this.agyHome?[false,true]:[false])) source(pro?'AGY 2':'AGY',()=>{
      const root=join(pro?this.agyHome:home,'.gemini/antigravity-cli')
      const cache=readJson(join(root,'cache/conversation_metadata.json'))?.conversations||{}
      const records=new Map(), first=new Map()
      for(const row of lines(join(root,'history.jsonl'))) if(row.conversationId&&!first.has(row.conversationId)&&!row.display?.startsWith('/')) first.set(row.conversationId,row.display)
      dbRead(join(root,'conversation_summaries.db'),db=>{
        for(const r of db.prepare('SELECT conversation_id,title,preview,last_modified_time,workspace_uris,parent_conversation_id FROM conversation_summaries').all())records.set(r.conversation_id,r)
      })
      const ids=new Set([...records.keys(),...Object.keys(cache),...entries(join(root,'brain'))])
      for(const id of ids) {
        if(!validID.test(id))continue
        const saved=cache[id]?.summary||{}, r=records.get(id)||{}
        const dir=join(root,'brain',id,'.system_generated/logs')
        const f=localFile(root,join(dir,'transcript_full.jsonl'))||localFile(root,join(dir,'transcript.jsonl'))
        if(!f&&!records.has(id)&&!saved.Title)continue
        const st=f?info(f):null
        const uri=(json(r.workspace_uris)||saved.WorkspaceURIs||[])[0]
        let folder=home
        if(uri?.startsWith('file://'))try{folder=fileURLToPath(uri)}catch{}
        let summary=st?this.cache.get(f):null
        if(st&&(!summary||summary.size!==st.size||summary.mtime!==st.mtimeMs)){
          const segments=sample(f,st.size)
          summary={size:st.size,mtime:st.mtimeMs,model:segments.findLast(x=>x.type==='PLANNER_RESPONSE'&&x.model)?.model,
            prompt:segments.map(x=>visible('agy',x)).find(x=>x?.role==='user')?.text}
          this.cache.set(f,summary)
        }
        add('agy',id,{file:f,folder,pro,at:when(r.last_modified_time||saved.UpdatedAt)||st?.mtimeMs,model:summary?.model,
          title:r.title||saved.Title||first.get(id)||summary?.prompt,preview:r.preview||saved.Preview||first.get(id)||summary?.prompt,background:!!r.parent_conversation_id||!!saved.Internal,
          archived:!!saved.Archived,full:/skip|always|unrestricted|bypass/i.test(String(saved.PermissionPreset)),size:st?.size||0})
      }
    })
    source('DSH',()=>this.dsh.scan(add))
    source('OpenCode',()=>{
      const file=join(this.data,'opencode/opencode.db')
      dbRead(file,db=>{
        for(const r of db.prepare("SELECT id,title,directory,model,time_updated,time_archived,parent_id,(SELECT substr(json_extract(m.data,'$.text'),1,210) FROM session_message m WHERE m.session_id=s.id AND m.type='user' ORDER BY seq LIMIT 1) AS prompt FROM session_v2 s").all()){
          const m=json(r.model)
          add('opencode',r.id,{db:file,folder:r.directory,title:r.title||r.prompt,preview:r.prompt,model:m?.providerID&&m.id?m.providerID+'/'+m.id:'',effort:m?.variant,
            at:r.time_updated,archived:!!r.time_archived,background:!!r.parent_id})
        }
      })
    })
    for(const [key,link] of shortcuts){
      const rec=result.get(key)
      if(rec)rec.background=false
      if(!result.has(key))add(...key.split(':'),{...link,unavailable:true})
    }
    this.map=result
    const rows=[...result.values()].map(({file,db,native,base,...r})=>r).sort((a,b)=>b.at-a.at)
    return {rows,errors}
  }
  dshUsage(){return this.dsh.usage()}
  metrics(id){
    const row=this.map.get(id)
    if(!row||row.unavailable)return {}
    if(row.tool==='dsh')return threadMetrics(row.tool,sessionRecords(row))
    if(row.db)return dbRead(row.db,db=>{
      const query=db.prepare("SELECT json_extract(data,'$.tokens') AS tokens,json_extract(data,'$.cost') AS cost FROM session_message WHERE session_id=? AND type='assistant' AND json_valid(data) ORDER BY seq DESC")
      function* records(){
        for(const m of query.iterate(row.native))yield {tokens:json(m.tokens),cost:m.cost}
      }
      return threadMetrics(row.tool,records())
    })||{}
    function* records(){
      const marker=row.tool==='codex'?'"token_count"':row.tool==='cc'?'"usage"':'_tokens"'
      for(const {data} of fileRecords(row)){
        if(!data.includes(marker))continue
        const event=json(data.toString('utf8'))
        if(event)yield event
      }
    }
    return threadMetrics(row.tool,records())
  }
  fork(id,key,turnOnly=false,review=false,handoff=false){
    const row=this.map.get(id)
    if(!row||typeof key!=='string'||!key||key.length>160)return null
    if(row.db)return turnOnly?null:openMessages(row,null,null,key,review,handoff)
    if(!/^m(?:0|[1-9]\d{0,14})$/.test(key))return null
    const through=Number(key.slice(1))
    if(row.tool==='dsh')return turnOnly?null:forkContext(dshFork(row,through),key,review,handoff)
    const records=fileMessages(row,null,through)
    if(turnOnly){
      const last=records.next().value
      return last?.key===key?last.turn:null
    }
    return forkContext(records,key,review,handoff)
  }
  messages(id,before=null,limit=60) {
    const row=this.map.get(id)
    if(!row)return {messages:[],before:null}
    if(row.tool==='dsh')return dshMessages(row,before,limit)
    return row.db?openMessages(row,before,limit):fromFile(row,before,limit)
  }
}
if(parentPort && workerData?.type==='history') {
  const catalogue=new Catalogue(workerData)
  parentPort.on('message',({job,command,args})=>{
    try { parentPort.postMessage({job,result:catalogue[command](...args)}) }
    catch (e) { parentPort.postMessage({job,error:e.code||'lecture'}) }
  })
}
