#!/usr/bin/env node
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {serve,localCfg,ensurePrivate} from '../app/server.mjs'

const run=promisify(execFile)
const cli=process.argv.slice(2)
const mode=cli[0]
if(cli.length>1||mode&&!['--open','--server-only','--help'].includes(mode))throw Error('Use npm start -- --help')
if(mode==='--help'){
  console.log('npm start                    Start Relais or reopen the running instance')
  console.log('npm start -- --open          Open an existing instance in the default browser')
  console.log('npm start -- --server-only   Run in the foreground without opening a browser')
  process.exit(0)
}

function requestFile(pipe){
  return new Promise((resolve,reject)=>{
    const channel=net.createConnection(pipe)
    let response=''
    channel.setTimeout(4000,()=>channel.destroy(Error('Launcher timed out')))
    channel.once('error',reject)
    channel.setEncoding('utf8')
    channel.on('data',data=>{
      response+=data
      if(response.length>4096)channel.destroy(Error('Invalid launcher response'))
    })
    channel.on('end',()=>resolve(response.trimEnd()))
  })
}

async function openBrowser(config){
  const file=await requestFile(path.join(config.runtime,'ouvrir.sock'))
  if(path.dirname(file)!==config.runtime||!/^ouvrir-[\w-]{16}\.html$/.test(path.basename(file)))throw Error('Invalid launcher file')
  const stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)throw Error('Private launcher file required')
  // Only the path to the temporary file goes to the desktop. Never print the ticket.
  const uri=pathToFileURL(file).href
  const opts={env:config.env,cwd:config.home,timeout:12000}
  try{
    await run('gio',['open',uri],opts)
  }catch(e){
    if(e.code!=='ENOENT')throw Error('Could not open the default browser')
    await run('xdg-open',[uri],opts).catch(()=>{throw Error('Install gio or xdg-open to launch the browser')})
  }
}

async function start(){
  if(process.platform!=='linux'||process.getuid()===0)throw Error('Use a regular Linux desktop account')
  const cfg=localCfg()
  ensurePrivate(cfg.runtime)
  if(mode!=='--server-only'){
    for(let i=0;i<50;i++){
      try{return await openBrowser(cfg)}catch(e){
        if(!['ENOENT','ECONNREFUSED'].includes(e.code))throw e
        if(!mode)break
        await delay(100)
      }
    }
    if(mode==='--open')throw Error('Start Relais first with npm start')
  }
  const app=await serve(cfg)
  console.log('Relais is running locally at '+app.origin)
  console.log('Run npm start again to unlock your browser. Ctrl+C stops all hosted terminals.')
  let stopping=false
  const stop=async()=>{
    if(stopping)return
    stopping=true
    await app.close()
    process.exit(0)
  }
  process.on('SIGINT',stop)
  process.on('SIGTERM',stop)
  if(mode!=='--server-only'){
    try{await openBrowser(cfg)}catch(e){await app.close();throw e}
  }
}
start().catch(e=>{
  console.error('Relais:',e.code||e.message)
  process.exit(1)
})
