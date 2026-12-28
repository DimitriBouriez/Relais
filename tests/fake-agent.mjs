#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
const home=process.env.HOME
if(!path.basename(home).startsWith('relais-fixture-'))process.exit(78)
const args=process.argv.slice(2)
const tool=path.basename(process.argv[1],'.mjs')
if(args[0]==='models'){
  console.log(tool==='agy'?[
    'gemini-demo-high\tGemini Demo (High)','gemini-demo-xhigh\tGemini Demo (XHigh)',
    'gemini-demo-medium\tGemini Demo (Medium)','gemini-demo-low\tGemini Demo (Low)',
    'gemini-lite-medium\tGemini Lite (Medium)','gemini-lite-low\tGemini Lite (Low)',
    'gemini-lite-high\tGemini Lite (High)','gemini-pro-orchestrator-demo\tOrchestrator (Demo)',
    'gemini-pro-orchestrator\tOrchestrator (Lite)'
  ].join('\n'):tool==='agy2'?'gemini-alt-high\tGemini Alt (High)\ngemini-alt-low\tGemini Alt (Low)\ngemini-only-low\tGemini Only (Low)':
    'demo/local\ndemo/second\nbaseten/deepseek-ai/DeepSeek-V1.0-Flash-0101-Fast')
  process.exit()
}
if(args[0]==='api'){
  fs.writeFileSync(path.join(home,'last-api.json'),args[args.indexOf('--data')+1])
  console.log(JSON.stringify({data:{id:'ses_'+randomUUID().replaceAll('-','').slice(0,26)}}))
  process.exit()
}
if(args[0]==='usage'&&['agy','agy2'].includes(tool)){
  console.log(JSON.stringify({command:{data:{groups:[{name:'Gemini',buckets:[{window:'5h',remaining_fraction:0.65}]}]}}}))
  process.exit()
}
const cx=path.join(home,'.codex/sessions/2025/01/01')
if(tool==='codex'&&args[0]==='app-server'){
  const {createInterface}=await import('node:readline')
  for await(const line of createInterface({input:process.stdin})){
    const {id,method,params}=JSON.parse(line)
    if(method==='initialize')console.log(JSON.stringify({id,result:{userAgent:'relais/0.179.0 (fixture)'}}))
    else if(method==='thread/fork'){
      const {threadId,lastTurnId}=params
      if(!/^[a-f0-9-]{36}$/.test(threadId))process.exit(1)
      const src=path.join(cx,'rollout-'+threadId+'.jsonl')
      const rows=fs.readFileSync(src,'utf8').trim().split('\n').map(s=>JSON.parse(s))
      const i=rows.findIndex(r=>r.payload.type==='task_complete'&&r.payload.turn_id===lastTurnId)
      if(i<1||!params.excludeTurns)process.exit(1)
      const copy=randomUUID()
      rows[0].payload.id=copy
      fs.writeFileSync(path.join(cx,'rollout-'+copy+'.jsonl'),rows.slice(0,i+1).map(r=>JSON.stringify(r)+'\n').join(''))
      console.log(JSON.stringify({id,result:{thread:{id:copy,forkedFromId:threadId}}}))
    }else if(method!=='initialized')process.exit(1)
  }
  process.exit()
}
const id=args[0]==='resume'?args[1]:randomUUID()
const file=path.join(cx,'rollout-'+id+'.jsonl')
const put=x=>fs.appendFileSync(file,JSON.stringify(x)+'\n')
const msg=(role,text)=>({type:'response_item',timestamp:new Date().toISOString(),payload:{type:'message',role,content:[{type:'text',text}]}})
const out=s=>process.stdout.write(s)
const show=s=>out('\x1b[2J\x1b[H\x1b[?2004h'+s)
process.stdin.setRawMode(true)
process.stdin.resume()
let draft='',step=0,images=0
let confirmFolder=tool==='cc'&&fs.existsSync(path.join(home,'ask-trust')),yes=false
const ask=()=>show('Accessing workspace:\r\n  ~/Projects/atlas\r\n\r\nQuick safety check\r\n\r\n'+
  (yes?'  ':'❯ ')+'No, exit\r\n'+(yes?'❯ ':'  ')+'Yes, I trust this folder\r\n\r\nEnter to confirm · Esc to cancel')
fs.writeFileSync(path.join(home,'launch-'+tool),JSON.stringify(args))
if(args.includes('--approve-for-me')&&fs.existsSync(path.join(home,'reject-mode')))process.exit(2)
const scroll=fs.existsSync(path.join(home,'scroll'))
let line=50
if(scroll)show('\x1b[?1049h\x1b[?1002h\x1b[?1006hLigne '+line)
else if(confirmFolder)ask()
else if(fs.existsSync(path.join(home,'idle')))show('Prêt')
else show('\x1b[1;36m'+tool+'   ·   Terminal de test\x1b[0m\r\n\r\nUne question en attente   Maj + ←\r\n')
process.stdin.on('data',buf=>{
  const text=buf.toString()
  fs.appendFileSync(path.join(home,'keys'),buf)
  if(scroll){
    for(const [,button] of text.matchAll(/\x1b\[<(64|65);\d+;\d+M/g))line+=button==='64'?-1:1
    show('Ligne '+line)
    return
  }
  if(confirmFolder){
    if(text==='\r'){
      if(!yes)process.exit(1)
      confirmFolder=false
      show('Prêt')
    }else if(/^\x1b[\[O][AB]$/.test(text)){
      yes=text.endsWith('B')
      ask()
    }
    return
  }
  const paste=text.match(/^\x1b\[200~([^\n]+)\x1b\[201~$/)?.[1]
  if(paste&&paste.startsWith(home+'/run/.relais-')&&fs.existsSync(paste)){
    if(!fs.existsSync(path.join(home,'refuse-images'))){
      draft+='[Image #'+(++images)+']'
      show(draft)
    }
  }else if(text==='\x1b[1;2D'){
    step=1
    show('Question 1 sur 2\r\n\r\nQuelle variante du bandeau souhaites-tu conserver ?\r\n\r\n  › 1. Avec le visuel à droite\r\n    2. Avec le visuel en dessous\r\n\r\nEntrée pour valider')
  }else if(text==='\x1b[B'||text==='\x1bOB'){
    step=2;show('Question 1 sur 2\r\n\r\n  1. Première variante\r\n› 2. Seconde variante\r\nEntrée pour valider')
  }else if(text==='\r'){
    if(draft){
      if(tool==='codex'){
        if(!fs.existsSync(file))put({type:'session_meta',payload:{id,cwd:process.cwd()}})
        put(msg('user',draft));put(msg('assistant','Réponse locale à '+draft))
      }
      show('Texte reçu : '+draft);draft='';images=0
    }else if(step){show('Réponse '+step+' enregistrée.');step=0}
  }else draft+=text.replace(/\x1b\[20[01]~/g,'')
})
