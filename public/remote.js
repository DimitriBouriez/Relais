import {tr,locale} from './locale.js'
import {$,h,icon,btn,copy,notify} from './ui.js'

const deviceIcon=os=>['android','ios'].includes(os)?'smartphone':'laptop'
const date=new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'})
const title=()=>tr('Accès à distance')
const empty=()=>tr('Connecte ton autre appareil au même compte Tailscale, puis actualise la liste.')

function drawCode(canvas,pixels){
  const n=pixels.length,scale=6
  canvas.width=canvas.height=(n+8)*scale
  const g=canvas.getContext('2d')
  g.fillStyle='white'
  g.fillRect(0,0,canvas.width,canvas.height)
  g.fillStyle='#11191c'
  pixels.forEach((line,y)=>{
    for(let x=0;x<n;x++)if(line[x]==='1')g.fillRect((x+4)*scale,(y+4)*scale,scale,scale)
  })
}

export function manage(api){
  const d=$('#dialog')
  if(d.open)return
  const call=(action,args={})=>api({op:'devices',action,...args})
  d.setAttribute('aria-label',title())
  d.innerHTML='<header><h2>'+title()+'</h2>'+btn('cancel','x',tr('Fermer'))+'</header>'+
    '<div class="deviceBody formBody"></div><p class="formError" role="alert" hidden></p>'
  const body=d.querySelector('.deviceBody'),error=d.querySelector('.formError')
  let pending,timer,busy=false
  const open=()=>d.open&&body.isConnected
  function cancel(){
    clearInterval(timer)
    if(pending)call('cancel',{ref:pending.ref}).catch(()=>{})
    pending=null
  }
  function showError(e){
    if(open()){error.hidden=false;error.textContent=e.message||tr('Accès privé indisponible.')}
  }
  async function act(fn){
    if(busy)return
    busy=true;error.hidden=true
    try{await fn()}catch(e){showError(e)}finally{busy=false}
  }
  d.addEventListener('close',cancel,{once:true})
  const heading=(p,description)=>'<span class="deviceIcon">'+icon(deviceIcon(p.os),20)+'</span>'+
    '<div><b>'+h(p.name)+'</b><small>'+h(description)+'</small></div>'
  const address=origin=>'<div class="privateAddress"><div><small>'+tr('Adresse privée')+'</small><b>'+h(origin)+'</b></div>'+
    btn('copyPrivate','copy',tr('Copier l’adresse'))+'</div>'
  const link=origin=>{const b=body.querySelector('[data-act=copyPrivate]');if(b)b.onclick=()=>copy(origin).catch(showError)}
  const back=()=>'<button class="textBtn" data-back>'+icon('arrow-left',16)+tr('Retour')+'</button>'
  const connectBack=()=>{body.querySelector('[data-back]').onclick=()=>act(()=>list())}
  async function list(refresh=false){
    cancel()
    const {peers,records,origin,error:status,allowExtended}=await call('list',{refresh})
    if(!open())return
    const issue=({offline:tr('Tailscale est indisponible. Vérifie la connexion du PC.'),
      route:tr('Configure Tailscale Serve sur le PC en suivant le guide d’installation.'),
      funnel:tr('Accès bloqué. Désactive la publication publique dans Tailscale.')})[status]
    const paired=records.map((p,i)=>{
      const detail=(!p.known&&!status)?tr('Appareil absent du réseau'):p.last?
        tr('Dernière connexion')+' '+date.format(p.last):tr('Clé créée')
      const rights=p.extended||allowExtended&&p.known?
        '<button class="textBtn deviceRights'+(p.extended?' granted':'')+'" data-extended="'+i+'">'+icon(p.extended?'shield-alert':'shield',15)+
        (p.extended?tr('Droits étendus'):tr('Droits habituels'))+icon('chevron-right',14)+'</button>':''
      return '<div class="deviceRow">'+heading(p,detail)+rights+'<button class="textBtn removeDevice" data-remove="'+i+'">'+tr('Retirer')+'</button></div>'
    }).join('')
    const add=peers.sort((a,b)=>Number(b.online)-Number(a.online)).map((p,i)=>
      '<div class="deviceRow">'+heading(p,({android:'Android',ios:'iOS',windows:'Windows',linux:'Linux',macOS:'macOS'})[p.os]||p.os)+
      '<button class="lightBtn" data-add="'+i+'" '+(p.online?'':'disabled')+'>'+(p.online?tr('Associer'):tr('Hors ligne'))+'</button></div>').join('')
    body.innerHTML=(status?'<p class="deviceWarning">'+h(issue)+'</p>':address(origin))+
      (paired?'<section><h3>'+tr('Appareils autorisés')+'</h3>'+paired+'</section>':'')+
      '<section><h3>'+tr('Ajouter un appareil')+btn('reloadDevices','refresh-cw',tr('Actualiser'))+'</h3>'+
      (add||'<p class="note">'+empty()+'</p>')+'</section>'+
      '<p class="deviceNote">'+icon('shield-check',17)+tr('Par défaut, un appareil associé peut lire les fils et piloter les terminaux en droits habituels.')+'</p>'
    link(origin)
    body.querySelector('[data-act=reloadDevices]').onclick=()=>act(()=>list(true))
    for(const b of body.querySelectorAll('[data-add]'))b.onclick=()=>act(async()=>{
      const p=peers[Number(b.dataset.add)]
      pending=await call('invite',{id:p.id})
      if(!open()){cancel();return}
      pairing(p,pending)
    })
    for(const b of body.querySelectorAll('[data-extended]'))b.onclick=()=>{
      const p=records[Number(b.dataset.extended)],enabled=!p.extended
      const question=enabled?tr('Autoriser les droits étendus ?'):tr('Revenir aux droits habituels ?')
      const text=enabled?tr('Cet appareil pourra piloter les terminaux en droits étendus, y compris ceux déjà ouverts. Ils peuvent modifier des fichiers hors du projet sans demander. La clé d’accès sera requise pour lancer ou activer ce mode.'):
        tr('Les terminaux en droits étendus resteront ouverts. Cet appareil pourra seulement lire leurs conversations.')
      body.innerHTML='<div class="deviceRow">'+heading(p,question)+'</div><p class="explain">'+text+'</p>'+
        '<p class="note">'+tr('L’appareil devra se reconnecter. Les brouillons non envoyés seront perdus.')+'</p>'+
        '<div class="deviceButtons">'+back()+'<button class="primary'+(enabled?' extended':'')+'" data-confirm>'+
        (enabled?tr('Autoriser les droits étendus'):tr('Revenir aux droits habituels'))+'</button></div>'
      connectBack()
      body.querySelector('[data-confirm]').onclick=()=>act(async()=>{
        await call('extended',{id:p.id,added:p.added,enabled,confirm:true})
        notify(tr('Droits de l’appareil mis à jour.'))
        await list()
      })
    }
    for(const b of body.querySelectorAll('[data-remove]'))b.onclick=()=>{
      const p=records[Number(b.dataset.remove)]
      body.innerHTML='<div class="deviceRow">'+heading(p,tr('Retirer cet appareil ?'))+'</div>'+
        '<p class="explain">'+tr('Sa session sera fermée. Il faudra l’associer à nouveau pour revenir. Tes terminaux continueront de fonctionner.')+'</p>'+
        '<div class="deviceButtons">'+back()+'<button class="primary danger" data-confirm>'+tr('Retirer l’accès')+'</button></div>'
      connectBack()
      body.querySelector('[data-confirm]').onclick=()=>act(async()=>{
        await call('revoke',{id:p.id,confirm:true})
        notify(tr('Accès retiré.'))
        await list()
      })
    }
  }
  function pairing(peer,invite){
    body.innerHTML='<div class="deviceRow">'+heading(peer,tr('Association à usage unique'))+back()+'</div>'+
      '<div class="scanDevice"><canvas aria-label="QR code" role="img"></canvas><div>'+
      '<h3>'+tr('Scanne ce code')+'</h3><p>'+tr('Utilise l’appareil choisi, puis crée ta clé d’accès.')+'</p>'+
      '<span class="lifetime">'+icon('timer',15)+'<time></time></span></div></div>'+
      '<div class="manualDevice"><h3>'+tr('Sans caméra')+'</h3><p>'+tr('Ouvre cette adresse sur l’appareil et saisis le code.')+'</p>'+
      address(invite.origin)+'<strong>'+invite.code.slice(0,4)+' '+invite.code.slice(4)+'</strong></div>'
    connectBack()
    link(invite.origin)
    drawCode(body.querySelector('canvas'),invite.pixels)
    const time=body.querySelector('time')
    const tick=()=>{
      const left=Math.max(0,Math.ceil((invite.until-Date.now())/1000))
      time.textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')
    }
    tick()
    timer=setInterval(()=>{
      if(!open()){cancel();return}
      tick()
      act(async()=>{
        const status=await call('list')
        if(!open()||pending!==invite||status.active===invite.ref&&Date.now()<invite.until)return
        const ok=status.records.some(r=>r.id===peer.id)
        cancel()
        await list()
        notify(ok?tr('Appareil associé.'):tr('Le code a expiré ou a été annulé.'),!ok)
      })
    },2000)
  }
  d.showModal()
  body.textContent=tr('Lecture en cours…')
  act(()=>list(true))
}

export async function confirmExtended(api,request,form){
  const d=$('#dialog'),controller=new AbortController()
  const cancel=()=>controller.abort()
  const active=()=>d.open&&form?.isConnected&&!controller.signal.aborted
  const canceled=()=>Error(tr('Validation annulée ou expirée. Réessaie.'))
  if(!active())throw canceled()
  d.addEventListener('close',cancel,{once:true})
  const fields=form.querySelector('.formBody')
  fields.inert=true
  try{
    const {options}=await api({op:'confirmExtended',action:'begin',request})
    if(!active())throw canceled()
    const key=await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options),
      signal:controller.signal}).catch(()=>{throw canceled()})
    if(!key||!active())throw canceled()
    return await api({op:'confirmExtended',action:'finish',response:key.toJSON()})
  }finally{
    fields.inert=false
    d.removeEventListener('close',cancel)
  }
}

async function device(action,data={}){
  const res=await fetch('/api/device',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data})})
  if(!res.ok)throw Error(tr('Accès refusé. Vérifie le code ou relance l’association sur le PC.'))
  return res.json()
}

// The QR fragment never reaches the proxy or HTTP logs. Replace it before
// starting a ceremony. Creating a passkey does not grant a browser session.
export async function unlock(done){
  const ticket=location.hash.match(/^#associer=([\w-]{32})$/)?.[1]
  if(location.hash.startsWith('#associer='))history.replaceState(null,'','/')
  const gate=$('#gate')
  gate.classList.add('privateGate')
  gate.innerHTML='<div class="unlockCard"><div class="unlockBrand"><img alt="" src="/logo.svg" width="36" height="36">Relais</div>'+
    '<div class="unlockBody"></div><p class="unlockError" role="alert" hidden></p>'+
    '<div class="unlockFoot">'+icon('shield-check',15)+tr('Accès privé')+' · Tailscale</div></div>'
  const body=gate.querySelector('.unlockBody'),error=gate.querySelector('.unlockError')
  const retry=message=>{
    body.innerHTML='<h1>'+tr('Accès privé indisponible.')+'</h1><p>'+h(message)+'</p><button class="lightBtn">'+tr('Actualiser')+'</button>'
    body.querySelector('button').onclick=()=>location.reload()
  }
  if(!window.PublicKeyCredential?.parseCreationOptionsFromJSON||!PublicKeyCredential.parseRequestOptionsFromJSON||
    !PublicKeyCredential.prototype.toJSON)return retry(tr('Utilise un navigateur à jour qui prend en charge les clés d’accès.'))
  function form(paired,created=false){
    const manual=!paired&&!ticket
    const action=paired?tr('Déverrouiller'):tr('Créer ma clé d’accès')
    const message=paired?(created?tr('Ta clé est créée. Confirme ton identité pour ouvrir Relais.'):
      tr('Confirme ton identité avec ta clé d’accès pour retrouver tes conversations.')):
      manual?tr('Saisis le code affiché sur ton PC pour associer cet appareil.'):
        tr('Crée une clé d’accès pour retrouver tes conversations depuis cet appareil.')
    body.innerHTML='<div class="keyBadge">'+icon(created?'circle-check':paired?'fingerprint':'key-round',29)+'</div>'+
      '<h1>'+h(paired?(created?tr('Appareil associé'):tr('Retrouver mes fils')):tr('Associer cet appareil'))+'</h1>'+
      '<p>'+h(message)+'</p><form>'+
      (manual?'<label>'+tr('Code à 8 chiffres')+'<input autocomplete="one-time-code" inputmode="numeric" name="pin" maxlength="9" pattern="[0-9]{4} ?[0-9]{4}" required></label>':'')+
      '<button class="primary" type="submit">'+icon(paired?'fingerprint':'key-round',18)+action+'</button></form>'
    const f=body.querySelector('form'),button=f.querySelector('button')
    f.onsubmit=async e=>{
      e.preventDefault()
      if(button.disabled)return
      error.hidden=true
      button.disabled=true
      try{
        const {options}=paired?await device('login'):await device('register',{code:ticket||f.elements.pin.value.replace(/\s/g,'')})
        const credential=paired?
          await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)}):
          await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})
        const result=await device('finish',{response:credential.toJSON()})
        if(paired&&result.proof)return done(result.proof)
        if(result.paired)return form(true,true)
        throw Error(tr('Accès privé indisponible.'))
      }catch(e){
        error.hidden=false
        error.textContent=e.name==='NotAllowedError'?tr('Validation annulée ou expirée. Réessaie.'):
          e.name==='Error'?e.message:tr('Clé d’accès indisponible. Vérifie le verrouillage de ton appareil.')
      }finally{button.disabled=false}
    }
  }
  try{
    const status=await device('status')
    form(status.paired)
  }catch{retry(tr('Vérifie Tailscale et l’autorisation de cet appareil sur le PC.'))}
}
