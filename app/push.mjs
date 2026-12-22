import fs from 'node:fs'
import {join} from 'node:path'
import {generateVAPIDKeys,sendNotification} from 'web-push'

// Accept browser-issued endpoints only. No user-supplied host, headers,
// request body or redirect target is forwarded by the application.
const service=/^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm\/send|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/|web\.push\.apple\.com\/)[a-zA-Z0-9_:.-]{16,3072}$/
const key=(value,size)=>typeof value==='string'&&value.length===Math.ceil(size*4/3)&&/^[\w-]+$/.test(value)&&
  Buffer.from(value,'base64url').length===size&&Buffer.from(value,'base64url').toString('base64url')===value
function subscription(value){
  const {endpoint,keys}=value||{}
  if(typeof endpoint!=='string'||!service.test(endpoint)||!key(keys?.p256dh,65)||!key(keys?.auth,16))
    throw Error('Service de notifications non pris en charge.')
  return {endpoint,keys:{p256dh:keys.p256dh,auth:keys.auth}}
}

export class Push {
  constructor(cfg,devices,log){
    this.devices=devices
    this.log=log
    this.file=join(cfg.state,'push-keys.json')
    this.send=cfg.sendPush||sendNotification
  }
  keys(create=false){
    const stat=fs.lstatSync(this.file,{throwIfNoEntry:false})
    if(!stat&&create){
      const pair=generateVAPIDKeys()
      fs.writeFileSync(this.file,JSON.stringify(pair),{flag:'wx',mode:0o600})
      return pair
    }
    if(stat?.isFile()&&stat.uid===process.getuid()&&!(stat.mode&0o077)&&stat.size<=1024){
      let pair
      try{pair=JSON.parse(fs.readFileSync(this.file,'utf8'))}catch{}
      if(key(pair?.publicKey,65)&&key(pair?.privateKey,32))return {publicKey:pair.publicKey,privateKey:pair.privateKey}
    }
    throw Error('Clés de notification indisponibles sur le PC.')
  }
  options(){
    return {TTL:180,timeout:8000,urgency:'high',vapidDetails:{
      subject:'https://github.com/DimitriBouriez/Relais',...this.keys()
    }}
  }
  async manage(peer,b){
    const record=this.devices.enrolled(peer)
    if(!record)throw Error('Accès privé refusé.')
    if(b.action==='key')return {publicKey:this.keys(true).publicKey}
    if(b.confirm!==true||!['enable','disable','test'].includes(b.action))throw Error('Action inconnue.')
    if(b.action==='test'){
      if(!record.push)throw Error('Abonnement aux notifications invalide.')
      await this.deliver(record,JSON.stringify({test:true}),this.options())
      return true
    }
    let push
    if(b.action==='enable'){
      push=subscription(b.subscription)
      if(b.publicKey!==this.keys().publicKey||this.devices.records.some(r=>r!==record&&r.push?.endpoint===push.endpoint))
        throw Error('Abonnement aux notifications invalide.')
    }
    this.devices.save(this.devices.records.map(r=>r===record?{...r,push}:r))
    return {enabled:!!push}
  }
  async deliver(record,payload,options){
    const devices=this.devices
    try{
      const result=await this.send(subscription(record.push),payload,options)
      this.log('notification','envoi '+result.statusCode)
    }catch(error){
      const status=Number(error.statusCode)||0
      this.log('notification','échec '+status)
      if([404,410].includes(status)&&devices.enrolled(record)?.push===record.push)
        devices.save(devices.records.map(r=>r.push===record.push?{...r,push:undefined}:r))
      throw Error('Envoi impossible. Vérifie les notifications du navigateur.')
    }
  }
  async notify(term,workspace){
    const devices=this.devices
    if(!devices.records.some(r=>r.push))return
    const question=term.question
    const net=await devices.network.current(true)
    if(!net.site||!question||term.question!==question||term.dead||term.closing)return
    const options=this.options()
    // The random question marker expires when the prompt changes. A restricted
    // terminal never shares a marker, conversation identifier or prompt.
    await Promise.allSettled(devices.records.map(async record=>{
      if(!record.push||record.site!==net.site||!net.peers.has(record.id))return
      const payload=JSON.stringify(workspace.remoteAllowed(term,devices.extended(record))?{question}:{pc:true})
      await this.deliver(record,payload,options)
    }))
  }
}
