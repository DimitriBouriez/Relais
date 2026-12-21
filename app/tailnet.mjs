import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {isIP} from 'node:net'
import path from 'node:path'

const run=promisify(execFile)
const liveFor=8000

// Only the dedicated user-private Unix listener accepts Serve's identity headers.
// A Serve HTTPS proxy to a Unix socket sets Host to localhost, preserving the
// original host and the single source address in its own forwarded headers.
export function network(status,serve,socket){
  const self=status?.Self
  const host=self?.DNSName?.replace(/\.$/,'').toLowerCase()
  const login=status?.User?.[self?.UserID]?.LoginName
  if(status?.BackendState!=='Running'||!self?.Online||!self.ID||!self.UserID||self.Tags?.length||
    !/^[a-z0-9][a-z0-9-]*\.[a-z0-9-]+\.ts\.net$/.test(host)||!login||!(/^[!-~]+$/.test(login)))return {error:'offline'}
  const key=host+':443',handlers=serve?.Web?.[key]?.Handlers
  if(serve?.AllowFunnel?.[key])return {error:'funnel'}
  if(!serve?.TCP?.['443']?.HTTPS||!handlers||Object.keys(handlers).length!==1||
    handlers['/']?.Proxy!=='unix:'+socket)return {error:'route'}
  const peers=new Map(),addresses=new Map()
  for(const p of Object.values(status.Peer||{})){
    if(!p?.ID||p.ID===self.ID||p.UserID!==self.UserID||p.Tags?.length||p.Expired||
      !Array.isArray(p.TailscaleIPs)||!p.TailscaleIPs.length)continue
    const name=String(p.DNSName||p.HostName||p.OS||'').split('.')[0].slice(0,63)
    const peer={id:p.ID,name,os:String(p.OS||'').slice(0,22),online:!!p.Online}
    peers.set(p.ID,peer)
    for(const ip of p.TailscaleIPs){
      if(isIP(ip))addresses.set(ip,addresses.has(ip)?null:peer)
    }
  }
  return {host,origin:'https://'+host,site:[host,self.ID,self.UserID].join('/'),login,peers,addresses}
}

export function identify(net,req){
  if(!net?.site||req.socket.remoteAddress!=null)return
  const h=req.headers
  if(h.host!=='localhost'||h['x-forwarded-proto']!=='https'||h.forwarded!==undefined||
    (h['x-forwarded-host']!==net.host&&h['x-forwarded-host']!==net.host+':443')||
    h['tailscale-user-login']!==net.login||h['tailscale-funnel-request']!==undefined)return
  const peer=net.addresses.get(h['x-forwarded-for'])
  if(peer)return {id:peer.id,site:net.site,origin:net.origin,host:net.host}
}

export function tailnet(cfg){
  const socket=path.join(cfg.runtime,'private.sock')
  let pending,cached,until=0
  async function read(args){
    const {stdout}=await run('tailscale',args,{env:cfg.env,cwd:cfg.home,timeout:3500,maxBuffer:4e6})
    return JSON.parse(stdout)
  }
  const status=cfg.readTailscale||read
  async function load(){
    try{
      const [info,route]=await Promise.all([status(['status','--json']),status(['serve','status','--json'])])
      return network(info,route,socket)
    }catch{return {error:'offline'}}
  }
  function current(force=false){
    if(pending)return pending
    if(!force&&Date.now()<until)return Promise.resolve(cached)
    pending=load().then(result=>{
      cached=result
      until=Date.now()+(result.site?liveFor:2500)
      pending=null
      return cached
    })
    return pending
  }
  return {socket,current}
}
