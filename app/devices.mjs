import fs from 'node:fs'
import {join} from 'node:path'
import {randomBytes,randomInt} from 'node:crypto'
import qr from 'qrcode-generator'
import {
  generateRegistrationOptions,generateAuthenticationOptions,
  verifyRegistrationResponse,verifyAuthenticationResponse
} from '@simplewebauthn/server'
import {tailnet,identify} from './tailnet.mjs'

const invitationLife=180000
const challengeLife=90000
const invalid=()=>{throw Error('Accès privé refusé.')}
const validID=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,2048}$/.test(s)

function read(file){
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat)return []
  if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077)||stat.size>256000)invalid()
  const records=JSON.parse(fs.readFileSync(file,'utf8'))
  if(!Array.isArray(records)||records.length>32||records.some(r=>!r.site||!r.id||
    !validID(r.credential)||!validID(r.publicKey)||!validID(r.user)||!Number.isSafeInteger(r.counter)))invalid()
  return records
}

function matrix(url){
  const code=qr(0,'M')
  code.addData(url)
  code.make()
  const line=Array.from({length:code.getModuleCount()},(_,i)=>i)
  return line.map(r=>line.map(c=>Number(code.isDark(r,c))).join(''))
}

export class Devices{
  constructor(cfg,disconnect){
    this.network=tailnet(cfg)
    this.disconnect=disconnect
    this.allowExtended=cfg.allowExtended===true
    this.file=join(cfg.state,'devices.json')
    this.records=read(this.file)
    this.pending=new Map()
    this.limit=new Map()
  }
  save(records){
    const tmp=this.file+'.'+randomBytes(8).toString('hex')+'.tmp'
    fs.writeFileSync(tmp,JSON.stringify(records),{flag:'wx',mode:0o600})
    try{fs.renameSync(tmp,this.file)}finally{fs.rmSync(tmp,{force:true})}
    this.records=records
  }
  sweep(){
    const now=Date.now()
    if(this.invite?.until<=now)this.invite=null
    for(const [key,c] of this.pending)if(c.until<=now)this.pending.delete(key)
    for(const [key,c] of this.limit)if(c.until<=now)this.limit.delete(key)
  }
  enrolled(peer){
    return this.records.find(r=>r.site===peer.site&&r.id===peer.id)
  }
  extended(peer){
    return this.allowExtended&&this.enrolled(peer)?.extended===true
  }
  invited(peer){
    const i=this.invite
    return i?.site===peer.site&&i.id===peer.id&&i.until>Date.now()?i:null
  }
  async identify(req){
    const net=await this.network.current()
    const peer=identify(net,req)
    return peer&&(this.enrolled(peer)||this.invited(peer))?peer:null
  }
  cancel(owner){
    for(const [id,job] of this.pending)if(job.approval?.owner===owner)this.pending.delete(id)
    if(!this.invite||this.invite.owner!==owner)return
    this.pending.delete(this.invite.id)
    this.invite=null
  }
  async manage(b,owner){
    this.sweep()
    if(b.action==='extended'){
      const net=b.enabled===true?await this.network.current(true):null
      const device=this.records.find(r=>r.id===b.id&&r.added===b.added)
      if(!device||!Number.isSafeInteger(b.added)||owner?.closed||b.confirm!==true||typeof b.enabled!=='boolean'||
        (device.extended===true)===b.enabled||
        b.enabled&&(!this.allowExtended||!net.site||net.site!==device.site||!net.peers.has(device.id)))invalid()
      this.save(this.records.map(r=>r===device?{...r,extended:b.enabled||undefined}:r))
      // Re-authenticate on both grant and removal. Keep the passkey and push subscription.
      this.pending.delete(device.id)
      this.disconnect(device.id)
      return true
    }
    if(b.action==='revoke'){
      if(b.confirm!==true||!this.records.some(r=>r.id===b.id))invalid()
      this.save(this.records.filter(r=>r.id!==b.id))
      this.pending.delete(b.id)
      this.disconnect(b.id)
      return true
    }
    if(b.action==='cancel'){
      if(this.invite?.ref===b.ref)this.cancel(owner)
      return true
    }
    const net=await this.network.current(b.refresh===true||b.action==='invite')
    if(b.action==='list'){
      const records=this.records.map(({id,name,os,added,last,site,extended})=>({
        id,name,os,added,last,extended:extended===true,known:net.site===site&&net.peers.has(id)
      }))
      const peers=[...(net.peers?.values()||[])].filter(p=>!records.some(r=>r.id===p.id))
      return {error:net.error,origin:net.origin,peers,records,allowExtended:this.allowExtended,active:this.invite?.ref}
    }
    if(b.action!=='invite'||!net.site||owner?.closed||this.records.length>=32||this.records.some(r=>r.id===b.id))invalid()
    const peer=net.peers.get(b.id)
    if(!peer?.online)invalid()
    const grant={owner,id:peer.id,site:net.site,name:peer.name,os:peer.os,
      ref:randomBytes(12).toString('base64url'),ticket:randomBytes(24).toString('base64url'),
      code:String(randomInt(100000000)).padStart(8,'0'),attempts:0,until:Date.now()+invitationLife}
    const pixels=matrix(net.origin+'/#associer='+grant.ticket)
    this.invite=grant
    return {ref:grant.ref,code:grant.code,pixels,until:grant.until,origin:net.origin}
  }
  async begin(peer,b,approval){
    this.sweep()
    const id=peer.id,record=this.enrolled(peer),invitation=this.invited(peer)
    if(b.action==='status')return {paired:!!record}
    const rate=this.limit.get(id)||{count:0,until:Date.now()+60000}
    this.limit.set(id,rate)
    if(++rate.count>12)invalid()
    let options
    if(b.action==='register'&&invitation&&!record){
      if(b.code!==invitation.ticket&&b.code!==invitation.code){
        if(++invitation.attempts>=5)this.invite=null
        invalid()
      }
      options=await generateRegistrationOptions({
        rpName:'Relais',rpID:peer.host,userName:invitation.name,
        userDisplayName:invitation.name,attestationType:'none',timeout:challengeLife,
        authenticatorSelection:{residentKey:'preferred',userVerification:'required'}
      })
    }else if(b.action==='login'&&record){
      options=await generateAuthenticationOptions({rpID:peer.host,userVerification:'required',
        timeout:challengeLife,allowCredentials:[{id:record.credential}]})
    }else invalid()
    if(approval&&(approval.owner.closed||record!==this.enrolled(peer)||!this.extended(peer)))invalid()
    this.pending.set(id,{challenge:options.challenge,site:peer.site,user:options.user?.id,
      invitation,record,approval,until:Date.now()+challengeLife})
    return {options}
  }
  async finish(peer,response,owner){
    const id=peer.id,job=this.pending.get(id)
    this.pending.delete(id)
    if(!job||job.site!==peer.site||job.until<=Date.now()||!validID(response?.id)||
      job.approval?.owner!==owner||owner?.closed)invalid()
    const {record,invitation}=job
    const params={response,expectedChallenge:job.challenge,expectedOrigin:peer.origin,
      expectedRPID:peer.host,requireUserVerification:true}
    if(invitation){
      if(this.invited(peer)!==invitation)invalid()
      const v=await verifyRegistrationResponse(params)
      if(!v.verified||!v.registrationInfo.userVerified||this.invited(peer)!==invitation||
        job.until<=Date.now()||this.records.length>=32)invalid()
      const {credential}=v.registrationInfo
      if(response.id!==credential.id||this.records.some(r=>r.id===id||r.credential===credential.id))invalid()
      this.save([...this.records,{id,site:peer.site,name:invitation.name,os:invitation.os,
        added:Date.now(),last:null,user:job.user,credential:credential.id,
        publicKey:Buffer.from(credential.publicKey).toString('base64url'),counter:credential.counter}])
      this.invite=null
      // Even the first session requires a signed assertion after key creation.
      return {paired:true}
    }
    if(!record||record!==this.enrolled(peer)||response.id!==record.credential||
      response.response?.userHandle&&response.response.userHandle!==record.user)invalid()
    const v=await verifyAuthenticationResponse({...params,credential:{id:record.credential,
      publicKey:new Uint8Array(Buffer.from(record.publicKey,'base64url')),counter:record.counter}})
    if(!v.verified||!v.authenticationInfo.userVerified||record!==this.enrolled(peer)||job.until<=Date.now()||owner?.closed)invalid()
    this.save(this.records.map(r=>r===record?{...record,last:Date.now(),counter:v.authenticationInfo.newCounter}:r))
    return job.approval?{request:job.approval.request}:{login:true}
  }
}
