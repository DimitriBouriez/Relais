import fs from 'node:fs'
import path from 'node:path'
import { execFile,spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { listDshModels,openDsh } from './dsh.mjs'
import manifest from '../package.json' with {type:'json'}

const exec=promisify(execFile)
const aliases={codex:'codex',cc:'claude',agy:'agy',opencode:'opencode',dsh:'dsh'}
export const tools=Object.keys(aliases)
const flags={codex:'--dangerously-bypass-approvals-and-sandbox',cc:'--dangerously-skip-permissions',agy:'--dangerously-skip-permissions',opencode:'--auto'}
// Only these fixed options can be added to a resumed process.
const accessArgs={
  codex:{normal:[],read:['--sandbox','read-only','--ask-for-approval','on-request'],
    project:['--sandbox','workspace-write','--ask-for-approval','on-request'],auto:['--approve-for-me']},
  cc:{normal:[],plan:['--permission-mode','plan'],manual:['--permission-mode','manual'],
    edits:['--permission-mode','acceptEdits'],auto:['--permission-mode','auto']},
  agy:{normal:[],plan:['--mode','plan'],edits:['--mode','accept-edits'],auto:['--mode','auto']},
  opencode:{normal:[]},
  dsh:{normal:[],read:[]}
}
export function permissionModes(tool,extended){
  const modes=Object.keys(accessArgs[tool])
  return extended?[...modes,'full']:modes.filter(v=>!['edits','auto'].includes(v))
}
const read=(file)=>{try{return fs.readFileSync(file,'utf8')}catch{return ''}}
const parse=(s)=>{try{return JSON.parse(s)}catch{return {}}}
const fileJSON=(file)=>parse(read(file))||{}
const safeModel=/^[a-zA-Z0-9][a-zA-Z0-9_/.:+@()-]{0,150}$/
const levels=['minimal','none','low','medium','high','xhigh','max','ultra','persistent']
const pretty=s=>s.replace(/^claude-/i,'').replace(/^(.)/,c=>c.toUpperCase())
// Several unrelated Unix programs also install a command named "dsh".
function harness(file){
  const entry=fs.realpathSync(file)
  const root=path.dirname(path.dirname(entry))
  const pkg=fileJSON(path.join(root,'package.json'))
  return pkg.name==='@deepseek-ai/dsh'&&typeof pkg.bin?.dsh==='string'&&path.resolve(root,pkg.bin.dsh)===entry
}
export function binaries(env) {
  const paths=(env.PATH||'').split(':').filter(p=>path.isAbsolute(p)&&!p.endsWith('/node_modules/.bin'))
  return Object.fromEntries(Object.entries(aliases).map(([k,value])=>[k,
    paths.map(p=>path.join(p,value)).find(f=>{try { fs.accessSync(f,fs.constants.X_OK);return fs.statSync(f).isFile()&&(k!=='dsh'||harness(f)) }catch{return false}})||null]))
}
export function cleanEnv(env) {
  const out={TERM:'xterm-256color',COLORTERM:'truecolor'}
  // Keep the user's existing CLI logins. Do not copy the launching shell's API keys
  // or package manager settings into every agent and its project hooks.
  for(const name of ['HOME','USER','LOGNAME','SHELL','LANG','LANGUAGE','LC_ALL','LC_CTYPE','TZ',
    'DISPLAY','WAYLAND_DISPLAY','XAUTHORITY','DBUS_SESSION_BUS_ADDRESS','SSH_AUTH_SOCK',
    'XDG_RUNTIME_DIR','XDG_CONFIG_HOME','XDG_STATE_HOME','XDG_DATA_HOME','XDG_CACHE_HOME',
    'XDG_CURRENT_DESKTOP','XDG_SESSION_TYPE','CODEX_HOME','CLAUDE_CONFIG_DIR','TMPDIR']){
    if(env[name])out[name]=env[name]
  }
  out.PATH=(env.PATH||'/usr/local/bin:/usr/bin:/bin').split(':')
    .filter(p=>path.isAbsolute(p)&&!p.endsWith('/node_modules/.bin')).join(':')
  return out
}
export function projects(home,root) {
  if(!root)return [home]
  const dirs=d=>{try{return fs.readdirSync(d,{withFileTypes:true}).filter(f=>f.isDirectory()&&!f.name.startsWith('.')).map(f=>f.name)}catch{return []}}
  const list=[home]
  for(const client of dirs(root).sort()) {
    const dir=path.join(root,client)
    list.push(dir)
    for(const name of dirs(dir).sort())list.push(path.join(dir,name))
  }
  return list
}
// A CLI update can change the bundled aliases before the on-disk catalog refreshes.
// Read the installation metadata without running a user-supplied executable.
function use56Aliases(exe,cache) {
  if(!exe)return false
  try{
    const file=fs.realpathSync(exe),dir=path.dirname(file)
    if(cache?.fetchedAt>=fs.statSync(file).mtimeMs&&cache.staleAt>Date.now())return false
    const version=path.basename(dir)==='versions'?path.basename(file):
      path.basename(dir)==='claude-code'?fileJSON(path.join(dir,'package.json')).version:''
    const parts=/^(\d+)\.(\d+)\.(\d+)$/.exec(version)
    if(!parts)return false
    const [,major,minor,patch]=parts.map(Number)
    return major>2||major===2&&(minor>1||minor===1&&patch>=354)
  }catch{return false}
}
export function profiles(cfg) {
  const {home,bin}=cfg
  const codex=cfg.codex||path.join(home,'.codex')
  const toml=read(path.join(codex,'config.toml')).split(/^\s*\[/m)[0]
  const setting=k=>toml.match(new RegExp('^\\s*'+k+'\\s*=\\s*["\\x27]([^"\\x27]+)','m'))?.[1]||''
  const agyDir=path.join(home,'.gemini/antigravity-cli')
  const proDir=cfg.agyHome?path.join(cfg.agyHome,'.gemini/antigravity-cli'):null
  const ccDir=cfg.cc||path.join(home,'.claude')
  const cc=fileJSON(path.join(ccDir,'settings.json'))
  const cache=path.join(ccDir,'cache/model-catalog')
  let cached
  try{
    const files=fs.readdirSync(cache).filter(n=>n.endsWith('-cc.json'))
      .map(n=>path.join(cache,n)).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)
    if(files.length)cached=fileJSON(files[0])
  }catch{}
  const catalog=cached?.catalog?.config
  const env={...cc.env,...cfg.env}
  const provider=env.CLAUDE_CODE_USE_BEDROCK==='1'?'bedrock':env.CLAUDE_CODE_USE_VERTEX==='1'?'vertex':
    env.CLAUDE_CODE_USE_FOUNDRY==='1'?'foundry':'default'
  const use56=provider==='default'&&!env.ANTHROPIC_BASE_URL&&!cc.availableModels&&!cc.modelPicker&&
    !env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST&&!env.CLAUDE_CODE_USE_MANTLE&&
    !env.CLAUDE_CODE_USE_ANTHROPIC_AWS&&!env.CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD&&use56Aliases(bin.cc,cached)
  const aliases=new Set(['opus','sonnet','haiku',...Object.keys(catalog?.provider_alias_targets||{}).filter(id=>/^[a-z][a-z0-9-]{0,40}$/i.test(id))])
  const ccModels=[...aliases].map(id=>{
    const target=catalog?.provider_alias_targets?.[id]
    const pinned=env['ANTHROPIC_DEFAULT_'+id.toUpperCase()+'_MODEL']
    const resolved=pinned||target?.per_provider?.[provider]||target?.default
    const updated=use56&&!pinned&&(id==='sonnet'||id==='opus'&&!cc.fastMode)
    if(updated&&(!resolved||resolved==='claude-'+id+'-5-5'))
      return {id,resolved:'claude-'+id+'-5-6',label:pretty(id)+' 5.6'}
    if(typeof resolved!=='string'||!safeModel.test(resolved))return {id,label:pretty(id)}
    const name=Array.isArray(catalog?.models)&&catalog.models.find(m=>m.id===resolved)?.name
    return {id,resolved,label:name?String(name).replace(/^Claude\s+/i,''):pretty(resolved).replace(/^(Opus|Sonnet)-(\d+)-(\d+)$/,'$1 $2.$3')}
  })
  const oc=fileJSON(path.join(cfg.env.XDG_CONFIG_HOME||path.join(home,'.config'),'opencode/opencode.json'))
  const recent=fileJSON(path.join(cfg.env.XDG_STATE_HOME||path.join(home,'.local/state'),'opencode/model.json'))
  const models=Array.from(fileJSON(path.join(codex,'models_cache.json')).models||[])
    .filter(x=>x.visibility!=='hide'&&safeModel.test(x.slug)).map(m=>({id:m.slug,label:m.display_name||m.slug,efforts:(m.supported_reasoning_levels||[]).map(e=>e.effort)}))
  const defaultLevels=['low','medium','high','xhigh','max']
  const all={
    dsh:{model:'',models:[],efforts:[]},
    codex:{model:setting('model'),effort:setting('model_reasoning_effort'),models,efforts:levels.slice(2)},
    cc:{model:cc.model||'',effort:cc.effortLevel||'',models:ccModels,efforts:defaultLevels},
    agy:{model:fileJSON(path.join(agyDir,'settings.json')).model||'',pro:!!bin.pro,models:[],efforts:['none',...defaultLevels],
      proModel:bin.pro&&proDir?fileJSON(path.join(proDir,'settings.json')).model||'':'',
      accounts:{agy:cfg.agyLabel||'',pro:bin.pro?cfg.secondLabel||'':''}},
    opencode:{model:oc.model||'',models:(recent.recent||[]).map(v=>({id:v.providerID+'/'+v.modelID})),efforts:['minimal',...defaultLevels]}
  }
  for(const [key,p] of Object.entries(all)) {
    p.installed=!!bin[key]
    p.access=permissionModes(key,cfg.allowExtended)
    p.effort=p.effort||''
    p.models=p.models.filter(m=>safeModel.test(m.id))
  }
  return all
}
// Les listes dynamiques ne sont demandées qu'à l'ouverture du sélecteur.
export async function listModels(tool,config,pro=false) {
  const exe=config.bin[pro?'pro':tool]
  if(tool==='dsh'&&exe&&!pro)return listDshModels(config)
  if(!['agy','opencode'].includes(tool)||!exe||pro&&tool!=='agy')return []
  const {stdout}=await exec(exe,['models'],{cwd:config.home,env:config.env,timeout:10000,maxBuffer:2e6})
  return stdout.split(/\r?\n/).flatMap(line=>{
    const [id,label]=line.trim().split('\t')
    if(!safeModel.test(id)||tool==='opencode'&&!id.includes('/')) return []
    return [{id,label:(label||id).replace(/^Claude\s+/i,'')}]
  }).slice(0,1200)
}
export function validate(options,profile,original,config) {
  const {tool,model='',effort='',full=false,pro=false}=options
  if(!tools.includes(tool)||!profile?.installed||original&&original.tool!==tool)throw Error('Outil indisponible.')
  if(pro&&(!profile.pro||tool!=='agy')||original&&!!original.pro!==pro)throw Error('Ce profil ne correspond pas au fil.')
  if(typeof full!=='boolean'||typeof pro!=='boolean')throw Error('Profil invalide.')
  if(tool==='dsh'&&(model||effort)){
    if(original)throw Error('Utilise les réglages de la session DSH ouverte.')
    const choice=profile.models.find(m=>m.id===model)
    if(!choice||effort&&!choice.efforts.includes(effort))throw Error('Ce réglage n’est pas proposé par DSH.')
  }
  if(full&&(!config.allowExtended||options.confirmFull!==true))throw Error('Les droits étendus doivent être activés et confirmés.')
  const readOnly=options.readOnly??false
  if(typeof readOnly!=='boolean'||readOnly&&(tool!=='dsh'||full))throw Error('Profil invalide.')
  const dshMode=full?'danger-full-access':readOnly?'read-only':'workspace-write'
  if(tool==='dsh'&&original?.dshMode&&original.dshMode!==dshMode)throw Error('DSH conserve les droits de ce fil. Actualise la liste avant de le reprendre.')
  if(original?.unavailable)throw Error('Historique introuvable pour ce raccourci.')
  if(typeof model!=='string'||(tool!=='dsh'&&model&&!safeModel.test(model)))throw Error('Identifiant de modèle invalide.')
  if(tool==='opencode'&&model&&!/^[^/]+\/[^/].*/.test(model))throw Error('Choisis un modèle avec son fournisseur.')
  const supported=profile.models.find(m=>m.id===model)?.efforts||profile.efforts
  if(typeof effort!=='string'||effort&&(tool!=='dsh'&&!levels.includes(effort)||!supported.includes(effort)))throw Error('Effort indisponible pour ce modèle.')
  const folder=options.folder||original?.folder||config.home
  if(typeof folder!=='string'||!path.isAbsolute(folder)||/[\x00-\x1f]/.test(folder))throw Error('Dossier invalide.')
  if(!fs.statSync(folder,{throwIfNoEntry:false})?.isDirectory())throw Error('Dossier introuvable. Choisis un dossier existant.')
  const absolute=fs.realpathSync(folder)
  const home=fs.realpathSync(config.home)
  if(absolute!==home&&!absolute.startsWith(home+path.sep))throw Error('Choisis un dossier de ton compte Linux.')
  return {tool,model,effort,folder:absolute,full,pro,...(tool==='dsh'?{dshMode}:{})}
}
// A single request to a temporary local CLI. Never start a model turn here.
export function codexRequest(cfg,fork){
  return new Promise(resolve=>{
    const child=spawn(cfg.bin.codex,['app-server','--stdio'],{cwd:cfg.home,env:cfg.env,stdio:['pipe','pipe','ignore']})
    let text='',initialized=false,closed=false
    const finish=data=>{
      if(closed)return
      closed=true
      clearTimeout(timer)
      child.stdin.end()
      setTimeout(()=>{if(child.exitCode==null&&child.signalCode==null)child.kill('SIGKILL')},1800).unref()
      if(fork&&data)child.once('close',()=>resolve(data))
      else resolve(data)
    }
    const timer=setTimeout(()=>finish(),fork?30000:15000)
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
          if(fork){
            // Older servers can ignore lastTurnId and copy later turns.
            const v=msg.result.userAgent?.match(/^relais\/(\d+)\.(\d+)\./)
            if(!v||(+v[1]===0&&+v[2]<179))return finish()
            send({method:'thread/fork',id:2,params:{threadId:fork.thread,lastTurnId:fork.turn,
              cwd:fork.folder,model:fork.model||undefined,excludeTurns:true}})
          }else send({method:'account/rateLimits/read',id:2})
        }else if(initialized&&msg?.id===2)return finish(msg.result)
      }
    })
    send({id:1,method:'initialize',params:{clientInfo:{name:'relais',title:'Relais',version:manifest.version},capabilities:{experimentalApi:false}}})
  })
}

export function launchArgs(opts,native,isNew=false) {
  const {tool,model,effort,full}=opts
  const args=[]
  if(tool==='codex'&&native)args.push('resume',native)
  if(tool==='cc')args.push(isNew?'--session-id':'--resume',native)
  if(tool==='agy'&&native)args.push('--resume',native)
  if(tool==='opencode')args.push('--session',native)
  if(full)args.push(flags[tool])
  else if(opts.access)args.push(...accessArgs[tool][opts.access])
  if(model&&tool!=='opencode')args.push('--model',model)
  if(effort&&tool==='codex')args.push('-c','model_reasoning_effort="'+effort+'"')
  if(effort&&['cc','agy'].includes(tool))args.push('--effort',effort)
  return args
}
function modelData(id,effort) {
  if(!id)return null
  const slash=id.indexOf('/')
  if(slash<1||!safeModel.test(id))throw Error('Choisis un modèle OpenCode avant de régler la variante.')
  return {providerID:id.slice(0,slash),id:id.slice(slash+1),...(effort?{variant:effort}:{})}
}
async function openApi(cfg,folder,route,payload) {
  try {
    const {stdout}=await exec(cfg.bin.opencode,['api','POST',route,'--data',JSON.stringify(payload)],
      {cwd:folder,env:{...cfg.env,PWD:folder},timeout:12500,maxBuffer:1000000})
    const data=parse(stdout||'{}')
    if(data.error)throw Error()
    return data.data
  } catch {throw Error('OpenCode a refusé la demande. Vérifie le modèle et la disponibilité du service local.')}
}
export async function switchOpenModel(cfg,folder,native,model,effort) {
  const value=modelData(model,effort)
  if(!value||!/^ses_[a-zA-Z0-9_-]+$/.test(native))throw Error('Modèle ou fil invalide.')
  await openApi(cfg,folder,'/api/session/'+native+'/model',{model:value})
}
export async function prepare(options,row,config) {
  let native=row?.id.split(':')[1]||null
  const {tool,folder,effort,model}=options
  if(tool==='dsh'){
    const dsh=await openDsh(config,folder,native,options.dshMode,model)
    if(!native&&model){
      try{await dsh.configure(model,effort)}
      catch(error){dsh.stop();throw error}
    }
    return {dsh,native:dsh.id}
  }
  if(tool==='cc'&&!native)native=randomUUID()
  if(tool==='opencode'){
    const selected=model||(effort?(row?.model||config.profiles.opencode.model):'')
    if(effort&&!selected)throw Error('Renseigne le modèle pour modifier la variante.')
    if(!native) {
      const session=await openApi(config,folder,'/api/session',selected?{model:modelData(selected,effort)}:{})
      native=session?.id
      if(!/^ses_[a-zA-Z0-9_-]+$/.test(native))throw Error('Identifiant de session OpenCode absent.')
    } else if(selected&&!options.access) await switchOpenModel(config,folder,native,selected,effort)
  }
  return {exe:config.bin[options.pro?'pro':tool],args:launchArgs(options,native,!row),native}
}
