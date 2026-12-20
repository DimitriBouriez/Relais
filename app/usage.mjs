import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {readFile,realpath,lstat} from 'node:fs/promises'
import {Term} from './terminal.mjs'

const exec=promisify(execFile)
const day=86400000
const date=ms=>new Date(ms).toISOString().slice(0,10)
const month=ms=>date(ms).slice(0,7)+'-01'
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0
const timestamp=n=>finite(n)&&n>0&&n<1e14?n:null
const options=cfg=>({cwd:cfg.home,env:cfg.env,timeout:16000,maxBuffer:512000,killSignal:'SIGKILL'})
function unavailable(reason){
  throw Object.assign(Error('Relevé indisponible.'),{reason})
}
const duration=n=>({60:'1 h',300:'5 h',1440:'Jour',10080:'Semaine',43200:'30 jours'})[n]||
  (Number.isSafeInteger(n)&&n>0?(n%60===0?n/60+' h':n+' min'):'Quota')
function quota(label,left,reset){
  if(!finite(left)||left>100)return []
  return [{label,left:Math.round(left*10)/10,reset:timestamp(reset)}]
}
export function codexUsage(data){
  const all=Object.values(data?.rateLimitsByLimitId||{})
  const groups=[]
  for(const entry of all.length?all:[data?.rateLimits]){
    const rows=[entry?.primary,entry?.secondary].flatMap(w=>finite(w?.usedPercent)?
      quota(duration(w.windowDurationMins),Math.max(0,100-w.usedPercent),w.resetsAt*1000):[])
    if(!rows.length)continue
    const name=entry.limitName||entry.limitId
    groups.push({name:name&&name!=='codex'?String(name).slice(0,60):'',rows})
  }
  if(!groups.length)unavailable('quota')
  return {groups}
}

// Une connexion indépendante en lecture. Aucun fil n'est créé ou repris.
function codex(cfg){
  return new Promise((resolve,reject)=>{
    const child=spawn(cfg.bin.codex,['app-server','--stdio'],{cwd:cfg.home,env:cfg.env,stdio:['pipe','pipe','ignore']})
    let text='',initialized=false,closed=false
    const finish=data=>{
      if(closed)return
      closed=true
      clearTimeout(timer)
      child.stdin.end()
      setTimeout(()=>{if(child.exitCode==null&&child.signalCode==null)child.kill('SIGKILL')},1800).unref()
      try{resolve(codexUsage(data))}catch(e){reject(e)}
    }
    const timer=setTimeout(()=>finish(),15000)
    const send=request=>child.stdin.write(JSON.stringify(request)+'\n')
    child.once('error',()=>finish())
    child.stdin.on('error',()=>finish())
    child.once('close',()=>finish())
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',chunk=>{
      if(closed)return
      text+=chunk
      if(text.length>1000000)return finish()
      const lines=text.split('\n')
      text=lines.pop()
      for(const line of lines){
        let msg
        try{msg=JSON.parse(line)}catch{continue}
        if(msg?.method)continue
        if(msg?.id===1&&!initialized){
          if(!msg.result)return finish()
          initialized=true
          send({method:'initialized'})
          send({method:'account/rateLimits/read',id:2})
        }else if(initialized&&msg?.id===2)return finish(msg.result)
      }
    })
    send({id:1,method:'initialize',params:{clientInfo:{name:'relais',title:'Relais',version:'0.1.0'},capabilities:{experimentalApi:false}}})
  })
}

export function agyUsage(data){
  const groups=[]
  for(const group of data?.command?.data?.groups||[]){
    const name=/gemini/i.test(group.name)?'Gemini':'Autres modèles'
    const rows=(group.buckets||[]).flatMap(b=>{
      const label=({weekly:'Semaine','5h':'5 h',monthly:'Mois',daily:'Jour'})[b.window]||'Quota'
      return finite(b.remaining_fraction)?quota(label,b.remaining_fraction*100,Date.parse(b.reset_time)):[]
    })
    if(rows.length)groups.push({name,rows:rows.sort((a,b)=>a.label.localeCompare(b.label))})
  }
  if(!groups.length)unavailable('quota')
  return {groups}
}
async function agy(cfg,key){
  const {stdout}=await exec(cfg.bin[key],['usage','--json'],options(cfg))
  return agyUsage(JSON.parse(stdout))
}

function ccReset(line,now){
  const m=line?.match(/^Resets (?:(\w{3}) (\d{1,2}),? )?(\d{1,2})(?::(\d\d))?\s*(am|pm) \(([^)]+)\)$/i)
  if(!m||m[6]!==Intl.DateTimeFormat().resolvedOptions().timeZone)return null
  const at=new Date(now)
  if(m[1]){
    const index='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(m[1])
    if(index<0)return null
    at.setMonth(index,Number(m[2]))
  }
  at.setHours(Number(m[3])%12+(/pm/i.test(m[5])?12:0),Number(m[4]||0),0,0)
  if(!m[1]&&at<now)at.setDate(at.getDate()+1)
  if(m[1]&&at<now)at.setFullYear(at.getFullYear()+1)
  return at-now<=8*day?at.getTime():null
}
export function ccUsage(screen,now){
  if(!/Settings\s+Status\s+Config\s+Usage\s+Stats/.test(screen))return
  const lines=screen.split('\n').map(l=>l.trim()).filter(Boolean)
  const rows=[]
  for(const [i,line] of lines.entries()){
    const window=line.match(/^Current (session|week)(?: \(([^)]+)\))?$/i)
    const used=lines[i+1]?.match(/(\d+(?:\.\d+)?)%\s*used$/i)
    if(!window||!used||Number(used[1])>100)continue
    const model=window[2]?.match(/^[a-z][a-z0-9-]{0,40}(?= only$|$)/i)?.[0]
    const label=window[1]==='session'?'Session':model?'Semaine · '+model:'Semaine'
    rows.push(...quota(label,100-Number(used[1]),ccReset(lines[i+2],now)))
  }
  if(rows.length)return {groups:[{name:'',rows}]}
}
async function cc(cfg,now){
  // Ne jamais approuver un dossier, charger ses extensions ou saisir une touche pour l'utilisateur.
  const folder=await realpath(cfg.usageDir||join(cfg.home,'Documents')).catch(()=>unavailable('trust'))
  const settings=JSON.parse(await readFile(join(cfg.cc||cfg.home,'.claude.json'),'utf8'))
  if(!folder.startsWith(cfg.home+'/')||settings.projects?.[folder]?.hasTrustDialogAccepted!==true)unavailable('trust')
  const term=new Term({launch:{exe:cfg.bin.cc,args:['--safe-mode','--strict-mcp-config','--no-chrome','--tools','','--','/usage']},
    options:{tool:'cc',folder},env:{...cfg.env,DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1'}})
  try{
    term.resize(term.owner,130,56)
    const result=await new Promise(resolve=>{
      let settle
      const finish=()=>{
        clearTimeout(timeout)
        clearTimeout(settle)
        resolve(ccUsage(term.screen,now))
      }
      const timeout=setTimeout(finish,15000)
      term.once('end',finish)
      term.on('change',()=>{
        if(/Do you trust|trust this folder|Quick safety check|sign in to continue/i.test(term.screen))return finish()
        if(ccUsage(term.screen,now)){
          clearTimeout(settle)
          settle=setTimeout(finish,400)
        }
      })
    })
    if(!result)unavailable('quota')
    return result
  }finally{term.stop()}
}

// Les lignes V2 incluent les messages migrés. Ne pas additionner l'ancien historique.
export function openUsage(cfg,now){
  const file=join(cfg.data||join(cfg.home,'.local/share'),'opencode/opencode.db')
  const db=new DatabaseSync(file,{readOnly:true,allowExtension:false})
  const start=month(now),today=Date.parse(date(now)),providers=new Map()
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=60')
    const query=db.prepare("SELECT time_created AS at,json_extract(data,'$.model.providerID','$.cost','$.tokens') AS metrics FROM session_message WHERE type='assistant' AND time_created>=? AND time_created<=? AND json_valid(data)")
    for(const entry of query.iterate(Date.parse(start),now)){
      const [id,cost,tokens]=JSON.parse(entry.metrics)
      if(!/^[a-z0-9._-]{1,60}$/i.test(id||'')||(!tokens&&!cost))continue
      const p=providers.get(id)||{id,amount:0,today:0,count:0,missing:0}
      p.count++
      if(finite(cost)){
        p.amount+=cost
        if(entry.at>=today)p.today+=cost
      }else p.missing++
      providers.set(id,p)
    }
    return {start,providers:[...providers.values()].sort((a,b)=>b.amount-a.amount||b.count-a.count)}
  }finally{db.close()}
}

function usd(value){
  const n=typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value)?Number(value):value
  if(!finite(n))unavailable('format')
  return n
}
export function billingUsage(data,now){
  const api=data?.model_apis_usage
  if(!api)unavailable('format')
  const models=(api.breakdown||[]).map(row=>({
    name:String(row.model_name||'Modèle').slice(0,100),amount:usd(row.subtotal)
  })).sort((a,b)=>b.amount-a.amount)
  return {start:month(now),total:usd(api.total),subtotal:usd(api.subtotal),credits:usd(api.credits_used),models}
}
async function baseten(cfg,now){
  // Opt in with an absolute, private executable in the user's own configuration.
  // No shell, browser-supplied path, shared secret store dependency or key on disk here.
  if(!cfg.billingHelper)unavailable('disabled')
  const st=await lstat(cfg.billingHelper).catch(()=>unavailable('key'))
  if(st.uid!==process.getuid()||!st.isFile()||(st.mode&0o077)!==0)unavailable('key')
  const {stdout}=await exec(cfg.billingHelper,[],{...options(cfg),maxBuffer:8192}).catch(()=>unavailable('key'))
  const key=stdout.trim()
  if(!key||/\s/.test(key))unavailable('key')
  const url='https://api.baseten.co/v1/billing/usage_summary?start_date='+month(now)+'&end_date='+date(now+day)
  const res=await fetch(url,{headers:{Authorization:'Bearer '+key,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(60000)})
  if(!res.ok)unavailable('http'+res.status)
  return billingUsage(await res.json(),now)
}

const sources={
  codex:[codex,60],cc:[cc,300],agy:[cfg=>agy(cfg,'agy'),180],pro:[cfg=>agy(cfg,'pro'),180],
  opencode:[openUsage,15],baseten:[baseten,600]
}
// Un seul relevé à la fois par source, même avec plusieurs onglets.
export async function readUsage(workspace,source,refresh=false){
  if(source==='dsh'){
    await workspace.refresh(true)
    return {data:await workspace.index.query('dshUsage'),at:Date.now(),error:workspace.errors.includes('DSH')?'partial':undefined}
  }
  if(typeof source!=='string'||!Object.hasOwn(sources,source))throw Error('Source inconnue.')
  const {cfg}=workspace
  const tool=source==='baseten'?'opencode':source
  if(!cfg.bin[tool])return {error:'absent'}
  const [read,ttl]=sources[source]
  const cache=workspace.usageCache??=new Map()
  // Ne jamais afficher le quota du compte précédent après une reconnexion.
  const account=source==='agy'||source==='pro'?cfg.profiles?.agy.accounts?.[source]:undefined
  const now=Date.now(),cached=cache.get(source)
  const prev=cached?.account===account?cached:undefined
  if(prev?.pending)return prev.pending
  const freshFor=prev?.error?60:refresh?Math.min(30,ttl):ttl
  const expired=prev?.data?.start&&prev.data.start!==month(now)||
    prev?.data?.groups?.some(g=>g.rows.some(r=>r.reset&&r.reset>prev.at&&r.reset<=now))
  if(!expired&&prev&&now-prev.checked<freshFor*1000)return prev
  const pending=Promise.resolve().then(async()=>{
    let result
    try{
      const data=await read(cfg,now)
      const at=Date.now()
      result={data,at,checked:at}
    }catch(e){
      const error=e.reason||'unavailable'
      result={error,checked:Date.now()}
      if(!expired&&prev?.data&&now-prev.at<day)Object.assign(result,{at:prev.at,data:prev.data})
    }
    if(account!==undefined)result.account=account
    if(cache.get(source)?.pending===pending)cache.set(source,result)
    workspace.log('consommation',source+' '+(result.error||'200'))
    return result
  })
  cache.set(source,{pending,account})
  return pending
}
