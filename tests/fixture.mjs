import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import pty from 'node-pty'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { serve } from '../app/server.mjs'
import { cleanEnv } from '../app/tools.mjs'

const examples=[
  ['codex','Boutique - Refonte de l’accueil','Peux-tu vérifier l’affichage du nouveau bandeau sur mobile ?'],
  ['cc','Atelier - Carnet de commandes','On garde les filtres par date et par statut pour la prochaine version.'],
  ['agy','Studio - Montage de décembre','Prépare les sous-titres et le découpage des trois premières scènes.'],
  ['opencode','Recherche dans le catalogue','La recherche par référence doit aussi accepter les tirets.'],
  ['cc','Synchronisation des agendas','Comparer les deux dernières synchronisations et les fuseaux horaires.'],
  ['codex','Portail client - Suivi de livraison','Le bouton doit rester accessible au-dessus du clavier.'],
  ['agy','Galerie de photos','Préparer les miniatures sans toucher aux fichiers d’origine.'],
  ['opencode','Mise à jour des dépendances','Quel est le résultat des tests sur la branche de mise à jour ?'],
  ['codex','Génération des factures PDF','Tester les montants à deux décimales et les remises.'],
  ['agy','Plan de la semaine','Peux-tu classer les sujets de la semaine par client ?'],
  ['cc','Reprise du journal des incidents','Rapprocher les horaires des requêtes et des erreurs.'],
  ['opencode','Terminal de démonstration','Vérifie que la discussion est bien sauvegardée.']
]
const assistant='J’ai vérifié le bandeau sur trois largeurs. Le titre reste lisible et le bouton est accessible sans faire défiler la page.\n\n## Points à retenir\n\n- Sur le téléphone, le visuel passe sous le titre\n- Sur tablette, les deux colonnes conservent leur alignement\n- Le lien principal reste accessible au clavier\n\nLa règle qui évite le débordement tient en quelques lignes.\n\n~~~css\n.bandeau {\n  display: grid;\n  gap: 1.25rem;\n  grid-template-columns: minmax(0, 1fr);\n}\n~~~\n\nTu peux sélectionner cette phrase ou copier le bloc de code.'
export function fixture() {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'relais-fixture-'))
  const desktop=path.join(home,'Bureau')
  const ids=[], folders={}
  const dir=s=>{const f=path.join(home,s);fs.mkdirSync(f,{recursive:true,mode:0o700});return f}
  dir('Bureau')
  const oc=new DatabaseSync(path.join(dir('.local/share/opencode'),'opencode.db'))
  oc.exec('CREATE TABLE session_v2(id TEXT,title TEXT,directory TEXT,model TEXT,time_updated INTEGER,time_archived INTEGER,parent_id TEXT);CREATE TABLE session_message(id TEXT,session_id TEXT,seq INTEGER,type TEXT,time_created INTEGER,data TEXT);CREATE TABLE session_part(session_id TEXT,message_id TEXT,ordinal INTEGER,type TEXT,data TEXT)')
  const agy=new DatabaseSync(path.join(dir('.gemini/antigravity-cli'),'conversation_summaries.db'))
  agy.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, preview TEXT, last_modified_time TEXT,workspace_uris TEXT,parent_conversation_id TEXT)')
  const directory=dir('Projects/atlas')
  const catalog=dir('.claude/cache/model-catalog')
  fs.writeFileSync(path.join(home,'.claude/settings.json'),JSON.stringify({model:'opus',effortLevel:'low'}))
  const aliases={opus:'claude-opus-5-6',sonnet:'claude-sonnet-5-6',haiku:'claude-haiku-1-0',example:'claude-example-1-2'}
  fs.writeFileSync(path.join(catalog,'sample-cc.json'),JSON.stringify({catalog:{config:{
    provider_alias_targets:Object.fromEntries(Object.entries(aliases).map(([k,id])=>[k,{default:id}])),
    models:['Opus 5.6','Sonnet 5.6','Haiku 1.0','Example 1.2'].map((name,i)=>({name,id:Object.values(aliases)[i]}))
  }}}))
  fs.writeFileSync(path.join(dir('.config/opencode'),'opencode.json'),JSON.stringify({model:'baseten/deepseek-ai/DeepSeek-V1.0-Flash-0101-Fast'}))
  fs.writeFileSync(path.join(dir('.local/state/opencode'),'model.json'),JSON.stringify({recent:[{providerID:'baseten',modelID:'deepseek-ai/DeepSeek-V1.0-Flash-0101-Fast'}]}))
  for(const root of ['.gemini','second/.gemini']){
    const profile=dir(root+'/antigravity-cli')
    fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({model:root==='.gemini'?'Orchestrator (Demo)':'gemini-alt-high'}))
  }
  const cx=dir('.codex/sessions/2025/01/01')
  fs.writeFileSync(path.join(home,'.codex/config.toml'),'model="gpt-example"\nmodel_reasoning_effort="persistent"\n')
  fs.writeFileSync(path.join(home,'.codex/models_cache.json'),JSON.stringify({models:[{slug:'gpt-example',display_name:'GPT-Example',supported_reasoning_levels:[{effort:'low'},{effort:'high'},{effort:'persistent'}]},{slug:'gpt-small',supported_reasoning_levels:[{effort:'low'}]}]}))
  const now=Date.now()-40000
  for(const [i,[tool,title,text]] of examples.entries()){
    const id=tool==='opencode'?'ses_'+randomUUID().replaceAll('-','').slice(0,26):randomUUID()
    ids.push(tool+':'+id)
    const at=now-i*32*60000-(i>5?86400000:0)
    const time=new Date(at).toISOString()
    const file=(loc,entries)=>{
      fs.writeFileSync(loc,entries.map(x=>JSON.stringify(x)).join('\n')+'\n')
      fs.utimesSync(loc,new Date(at),new Date(at))
      folders[tool+':'+id]=loc
    }
    if(tool==='codex'){
      file(path.join(cx,'rollout-'+id+'.jsonl'),[
        {type:'session_meta',payload:{id,cwd:directory}},
        {type:'response_item',timestamp:time,payload:{type:'message',role:'user',content:[{type:'input_text',text}]}},
        {type:'response_item',timestamp:time,payload:{type:'message',role:'assistant',content:[{type:'output_text',text:assistant}]}}
      ])
      fs.appendFileSync(path.join(home,'.codex/session_index.jsonl'),JSON.stringify({id,thread_name:title})+'\n')
    }else if(tool==='cc'){
      file(path.join(dir('.claude/projects/demo'),id+'.jsonl'),[
        {type:'ai-title',aiTitle:title},
        {type:'user',cwd:directory,timestamp:time,message:{role:'user',content:text}},
        {type:'assistant',cwd:directory,timestamp:time,message:{role:'assistant',model:i===1?aliases.opus:i===4?aliases.sonnet:'claude-example-1-1',content:[{type:'text',text:'Voici le dernier état de la discussion.'},{type:'thinking',thinking:'privé'}]}}
      ])
    }else if(tool==='agy'){
      agy.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,null)').run(id,title,text,time,JSON.stringify(['file://'+directory]))
      file(path.join(dir('.gemini/antigravity-cli/brain/'+id+'/.system_generated/logs'),'transcript_full.jsonl'),[
        {type:'USER_INPUT',created_at:time,content:'<USER_REQUEST>'+text+'</USER_REQUEST>'},
        {type:'PLANNER_RESPONSE',created_at:time,content:'Je prépare les fichiers de travail.',thinking:'privé',model:'gemini-demo-high'}
      ])
    }else{
      oc.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, null, null)').run(id,title,directory,JSON.stringify({providerID:'demo',id:'local'}),at)
      oc.prepare("INSERT INTO session_message VALUES ('m1',?,1,'user',?,?)").run(id,at,JSON.stringify({text}))
      oc.prepare("INSERT INTO session_message VALUES ('m2',?,2,'assistant',?,?)").run(id,at,JSON.stringify({content:[{type:'text',text:'La recherche fonctionne avec et sans tirets.'}]}))
    }
    if(i<3){
      const command={cc:'claude --resume',codex:'codex resume',agy:'agy --resume'}[tool]
      fs.writeFileSync(path.join(desktop,'sample-'+i+'.desktop'),'[Desktop Entry]\nName='+title+'\nExec=ptyxis --tab -d '+directory+' -x "'+command+' '+id+(tool==='agy'?' --dangerously-skip-permissions':'')+'"\n')
    }
  }
  oc.close();agy.close()
  const bin={}
  for(const tool of ['codex','cc','opencode','agy']){
    const p=path.join(dir('bin'),tool)
    fs.copyFileSync(fileURLToPath(new URL('./fake-agent.mjs',import.meta.url)),p+'.mjs')
    fs.chmodSync(p+'.mjs',0o700)
    bin[tool]=p+'.mjs'
  }
  const env=cleanEnv({HOME:home,PATH:process.env.PATH,LANG:'fr_FR.UTF-8'})
  const cfg={home,desktop,env,bin,state:dir('state'),runtime:dir('run'),port:0,
    agyLabel:'studio@example.com',secondLabel:'personal@example.org',agyHome:path.join(home,'second')}
  return {cfg,ids,folders,directory,remove(){fs.rmSync(home,{force:true,recursive:true})}}
}
// Capture the desktop request without opening anything on the test machine.
export function desktopOpens(cfg){
  const bin=path.join(cfg.home,'bin'),log=path.join(cfg.home,'desktop-opens')
  cfg.env.PATH=bin+':'+cfg.env.PATH
  fs.writeFileSync(path.join(bin,'gio'),'#!/bin/sh\n[ "$1" = open ] && [ "$#" = 2 ] || exit 1\nprintf "%s\\n" "$2" >> "$HOME/desktop-opens"\n',{mode:0o700})
  return ()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trimEnd().split('\n'):[]
}
export function withDsh(f){
  const target=path.join(f.cfg.home,'bin','dsh.mjs')
  fs.copyFileSync(fileURLToPath(new URL('./fake-dsh.mjs',import.meta.url)),target)
  fs.chmodSync(target,0o700)
  f.cfg.bin.dsh=target
  f.cfg.dsh=path.join(f.cfg.home,'harness')
  return f
}
// Rejouer une sortie dans le terminal de démonstration sans saisir de demande.
export async function display(term,text){
  const value='\x1b[2J\x1b[H'+text.replace(/\n/g,'\r\n')
  await new Promise(resolve=>term.buffer.write(value,resolve))
  for(const client of term.clients)if(client.raw)term.send(client,{event:'data',value})
  term.inspect()
}
export function terminalReady(page){
  return page.locator('#termStatus[data-state]:not([hidden],[data-state=connecting])').waitFor({state:'attached'})
}
export async function showChat(page){
  await terminalReady(page)
  await page.locator('#threadBar [data-act=raw]').click()
  await page.locator('#chat').waitFor()
}
export async function preference(page,action){
  if(!await page.locator('#side:not([inert])').isVisible())await page.locator('.reveal').click()
  await page.locator('button.preferences').click()
  await page.locator('#preferences [data-act="'+action+'"]').click()
}
export function launchFile(app) {
  return new Promise((ok,fail)=>{
    const client=net.createConnection(app.pipe)
    let s=''
    client.on('data',v=>s+=v)
    client.on('end',()=>ok(s.trim()))
    client.once('error',fail)
  })
}
export async function ticket(app) {
  return fs.readFileSync(await launchFile(app),'utf8').match(/#ouvrir=([\w-]+)/)[1]
}
export async function demo() {
  const f=fixture()
  const app=await serve(f.cfg)
  return {...app,...f,close:async()=>{await app.close();f.remove()}}
}
export function privateFixture(){
  const f=fixture()
  delete f.cfg.desktop
  const host='desktop.example.ts.net',login='owner@example.org'
  const socket=path.join(f.cfg.runtime,'private.sock')
  const phone={ID:'phone',UserID:1,OS:'android',DNSName:'mobile.example.ts.net.',Online:true,TailscaleIPs:['100.64.0.2','fd7a:115c:a1e0::2']}
  const laptop={ID:'laptop',UserID:1,OS:'linux',DNSName:'laptop.example.ts.net.',Online:true,TailscaleIPs:['100.64.0.3']}
  const status={Self:{ID:'desktop',DNSName:host+'.',UserID:1,Online:true},BackendState:'Running',
    User:{1:{LoginName:login}},Peer:{phone,laptop}}
  const route={TCP:{443:{HTTPS:true}},Web:{[host+':443']:{Handlers:{'/':{Proxy:'unix:'+socket}}}}}
  const headers={host:'localhost','x-forwarded-host':host,'x-forwarded-proto':'https','x-forwarded-for':phone.TailscaleIPs[0],
    'tailscale-user-login':login,origin:'https://'+host,'content-type':'application/json'}
  Object.assign(f.cfg,{tailscale:true,allowExtended:true,readTailscale:async args=>args[0]==='serve'?route:status})
  return {...f,socket,host,status,route,phone,laptop,headers}
}
export function demoUsage(app){
  app.cfg.bin.pro=path.join(app.cfg.home,'bin','agy2.mjs')
  fs.copyFileSync(app.cfg.bin.agy,app.cfg.bin.pro)
  app.cfg.billingHelper=path.join(app.cfg.home,'unused-demo-helper')
  const at=Date.now(),start=new Date(at).toISOString().slice(0,7)+'-01'
  const row=(label,left,hours)=>({label,left,reset:hours?at+hours*3600000:null})
  const groups=(a,b,c,d)=>[
    {name:'Gemini',rows:[row('5 h',a,4),row('Semaine',b,109)]},
    {name:'Autres modèles',rows:[row('5 h',c),row('Semaine',d)]}
  ]
  const values={
    codex:{groups:[{name:'',rows:[row('5 h',76,3),row('Semaine',54,91)]}]},
    cc:{groups:[{name:'',rows:[row('Session',85),row('Semaine',65,60),row('Semaine · Sonnet',18,60)]}]},
    agy:{groups:groups(89,56,40,9)},pro:{groups:groups(100,97,100,100)},
    baseten:{start,total:2.43,subtotal:3.43,credits:1,models:[{name:'Flash',amount:2.82},{name:'Beam',amount:0.61}]},
    opencode:{start,providers:[{id:'baseten',today:0.09,amount:2.82,count:80},{id:'kimi-code-plan-global',count:42,amount:0},{id:'minimax-coding-plan',count:12,amount:0}]}
  }
  const accounts={agy:'studio@example.com',pro:'personal@example.org'}
  app.workspace.usageCache=new Map(Object.entries(values).map(([k,data])=>[k,{data,at,checked:at,account:accounts[k]}]))
}
// Processus de test Linux, avec ou sans pseudo-terminal. Aucun appel au vrai outil.
export async function otherCodex(f,{tty=true,args=[],files=[],mode='a'}={}){
  const exe=path.join(f.cfg.home,'bin','codex')
  if(!fs.existsSync(exe))fs.symlinkSync(process.execPath,exe)
  const code='const fs=require("node:fs"); for(const name of JSON.parse(process.env.LOGS))fs.openSync(name,process.env.MODE);console.log("ready");setTimeout(()=>{},25000)'
  const argv=['-e',code,'--',...args]
  const options={cwd:f.cfg.home,env:{...f.cfg.env,MODE:mode,LOGS:JSON.stringify(files)}}
  const proc=tty?pty.spawn(exe,argv,options):spawn(exe,argv,options)
  const ended=tty?new Promise(r=>proc.onExit(r)):once(proc,'exit')
  const ready=tty?new Promise(r=>proc.onData(r)):once(proc.stdout,'data').then(([v])=>String(v))
  const output=await Promise.race([ready,ended.then(()=>'')])
  if(!output.includes('ready'))throw Error('Processus de test indisponible.')
  return {pid:proc.pid,async close(){proc.kill('SIGTERM');await ended}}
}
