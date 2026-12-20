// Ouvre uniquement l'écran de démarrage, sans identifiants, question ni approbation.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {Term} from '../app/terminal.mjs'
import {tools,binaries,launchArgs,prepare} from '../app/tools.mjs'

const bin=binaries(process.env)
for(const tool of tools) {
  if(!bin[tool]){console.log(tool,'not installed, skipped');continue}
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'relais-accueil-'))
  let term
  try {
    const dir=name=>{const target=path.join(home,name);fs.mkdirSync(target,{mode:0o700,recursive:true});return target}
    const env={
      PATH:process.env.PATH,HOME:home,USER:os.userInfo().username,LANG:'C.UTF-8',COLORTERM:'truecolor',
      TERM:'xterm-256color',TMPDIR:dir('tmp'),XDG_RUNTIME_DIR:dir('run'),XDG_DATA_HOME:dir('data'),
      XDG_STATE_HOME:dir('state'),XDG_CONFIG_HOME:dir('config'),XDG_CACHE_HOME:dir('cache'),
      CODEX_HOME:dir('.codex'),CLAUDE_CONFIG_DIR:dir('.claude'),DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1'
    }
    const options={tool,folder:home,pro:false,full:false}
    if(tool==='dsh'){
      const start=async row=>new Term({launch:await prepare(options,row,{env,bin,home}),options,env,previous:new Set()})
      term=await start()
      const id=term.id,settings=term.dsh.catalog()
      if(term.info().dsh.canSwitch){
        await term.dsh.setPermissions('workspace-write','read-only')
        await term.dsh.setPermissions('read-only','workspace-write')
      }
      const alternative=settings.efforts.find(x=>x.id!==settings.effort)?.id
      if(alternative)await term.dsh.configure(settings.model,alternative)
      const ended=once(term,'end')
      term.stop()
      await ended
      term=await start({id})
      assert.equal(term.id,id)
      assert.equal(term.state,'idle')
      if(alternative)assert.equal(term.info().effort,alternative)
      console.log(tool,{acp:true,resumed:true,models:settings.models.length,efforts:settings.efforts.length})
      continue
    }
    const native=tool==='cc'?randomUUID():tool==='opencode'?'ses_'+randomUUID().replaceAll('-','').slice(0,26):null
    const args=launchArgs(options,native,true)
    if(tool==='opencode')args.unshift('--standalone')
    term=new Term({launch:{exe:bin[tool],args,native},options,env,previous:new Set()})
    const start=Date.now()
    while(!term.dead&&!term.screen.trim()&&Date.now()-start<12000)await delay(100)
    await delay(800)
    console.log(tool,{lignes:term.screen.split('\n').filter(l=>l.trim()).length,état:term.state,
      actif:!term.dead,collage:!term.dead&&term.buffer.modes.bracketedPasteMode,
      accueil:/sign in|login|log in|connect|welcome|trust|choose|bienvenue|theme|session|OpenCode/i.test(term.screen)})
    assert(term.screen.trim()&&!term.dead,'Accueil non affiché pour '+tool)
  }finally{
    if(term&&!term.dead){
      const ended=once(term,'end')
      term.stop()
      await ended
    }
    fs.rmSync(home,{force:true,recursive:true})
  }
}
