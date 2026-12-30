import {tr} from './locale.js'
import {$,h,badge,icon,notify} from './ui.js'
import {modal} from './dialogs.js'

export function notifications({remote,rpc,store,open}){
  const allowed=()=>window.Notification?.permission==='granted'
  const desktop=()=>!remote&&allowed()&&store.get('notifications',false)
  const sound=()=>!remote&&!!window.AudioContext&&store.get('questionSound',false)
  const soundButton=$('[data-act=sound]')
  const shown=new Map()
  let subscribed=false,waiting=[],ready=false,audio
  // Unlock audio on a local gesture, without requesting notification permission.
  function arm(){
    if(!ready||audio?.state==='running'||soundButton.getAttribute('aria-pressed')!=='true')return
    try{
      audio??=new AudioContext()
      if(audio.state==='suspended')audio.resume().catch(()=>{})
    }catch{}
  }
  function soundSetting(){
    soundButton.hidden=remote||!window.AudioContext
    soundButton.setAttribute('aria-pressed',String(sound()))
    if(!sound()){audio?.close().catch(()=>{});audio=null}
  }
  function toggleSound(){
    store.set('questionSound',sound()?null:true)
    soundSetting()
    arm()
  }
  if(!remote){
    for(const event of ['pointerdown','keydown'])document.addEventListener(event,arm,{capture:true})
    window.addEventListener('storage',e=>{if(e.key==='relais.questionSound')soundSetting()})
  }
  function tone(id,item){
    if(!sound()||audio?.state!=='running')return
    function play(){
      const start=audio.currentTime,osc=audio.createOscillator(),gain=audio.createGain()
      osc.frequency.value=740
      gain.gain.setValueAtTime(0,start)
      gain.gain.linearRampToValueAtTime(.09,start+.012)
      gain.gain.exponentialRampToValueAtTime(.0001,start+.24)
      osc.connect(gain).connect(audio.destination)
      osc.start(start)
      osc.stop(start+.25)
    }
    // Keep a single owner while the question is open, including in background tabs.
    if(!navigator.locks)return play()
    navigator.locks.request('relais-sound-'+id,{ifAvailable:true},lock=>{
      if(!lock||shown.get(id)!==item||!sound()||audio?.state!=='running')return
      play()
      return new Promise(resolve=>{item.release=resolve})
    }).catch(()=>{})
  }
  const enabled=()=>remote?subscribed:desktop()
  const bell=()=>$('.bell').classList.toggle('enabled',enabled())
  function local(question){
    const body=question?tr('Un terminal attend ta réponse.'):tr('Les notifications fonctionnent.')
    const alert=new Notification('Relais',{body,icon:'/logo.svg',tag:'relais-'+(question||'test'),silent:!!question&&sound()})
    alert.onclick=()=>{alert.close();window.focus();if(question)open(question)}
    return alert
  }
  function drawList(){
    const list=$('#dialog[open] .questions')
    if(!list)return
    list.innerHTML=waiting.map(t=>'<button type="button" data-question="'+h(t.question)+'">'+badge(t.tool,'tiny')+
      '<span>'+h(t.title||tr('Nouvelle conversation'))+'</span>'+icon('chevron-right',16)+'</button>').join('')
  }
  function update(lives,active,rows){
    const before=waiting
    waiting=lives.filter(t=>t.question&&t.state==='waiting').map(t=>({...t,title:rows.get(t.id)?.title||t.title}))
    const count=$('#questionCount')
    count.hidden=!waiting.length
    count.textContent=String(waiting.length)
    const title=tr('Notifications')+(waiting.length?' ('+waiting.length+')':'')
    $('.bell').title=title
    $('.bell').setAttribute('aria-label',title)
    const name=rows.get(active)?.title
    document.title=(waiting.length?'('+waiting.length+') ':'')+(name?name+' · ':'')+'Relais'
    bell()
    if(before.length!==waiting.length||waiting.some((t,i)=>t.question!==before[i]?.question))drawList()
    for(const [id,item] of shown){
      if(waiting.some(t=>t.question===id))continue
      clearTimeout(item.timer)
      item.release?.()
      item.alert?.close()
      shown.delete(id)
    }
    if(!remote)for(const t of waiting){
      const id=t.question
      if(shown.has(id))continue
      const item={}
      shown.set(id,item)
      if(!ready||!desktop()&&!sound())continue
      const reading=t.id===active&&document.hasFocus()
      item.timer=setTimeout(()=>{
        tone(id,item)
        if(!desktop()||reading||location.hash==='#'+t.id&&document.hasFocus())return
        try{item.alert=local(id)}catch{notify(tr('Envoi impossible. Vérifie les notifications du navigateur.'),true)}
      },1400)
    }
    ready=true
  }
  async function subscribe(){
    const {publicKey}=await rpc({op:'push',action:'key'})
    await navigator.serviceWorker.register('/push-worker.js',{updateViaCache:'none'})
    const registration=await navigator.serviceWorker.ready
    const manager=registration.pushManager
    // Enable is explicit. A subscription still in the browser may already
    // have been retired by the push service and removed from the PC.
    const previous=await manager.getSubscription()
    if(previous)await previous.unsubscribe()
    const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
    const subscription=await manager.subscribe({userVisibleOnly:true,applicationServerKey:key})
    try{
      await rpc({op:'push',action:'enable',publicKey,subscription,confirm:true})
      subscribed=true
    }catch(error){
      await subscription.unsubscribe().catch(()=>{})
      throw error
    }
  }
  async function toggle(on){
    if(on){
      if(!allowed()&&await Notification.requestPermission()!=='granted')
        throw Error(tr('Autorise les notifications dans les réglages de ton navigateur.'))
      if(remote)await subscribe()
      else store.set('notifications',true)
    }else if(remote){
      await rpc({op:'push',action:'disable',confirm:true})
      subscribed=false
      try{
        const reg=await navigator.serviceWorker.getRegistration()
        const sub=await reg?.pushManager.getSubscription()
        await sub?.unsubscribe()
      }catch{}
    }else{
      store.set('notifications',null)
      for(const entry of shown.values())entry.alert?.close()
    }
    bell()
    notify(on?tr('Notifications activées sur cet appareil.'):tr('Notifications désactivées.'))
  }
  function show(){
    const on=enabled()
    const supported=window.Notification&&(!remote||navigator.serviceWorker&&window.PushManager)
    const blocked=!on&&(!supported||Notification.permission==='denied')
    const line=blocked?supported?tr('Autorise les notifications dans les réglages de ton navigateur.'):
      tr('Ce navigateur ne prend pas en charge les notifications.'):
      on?tr('Notifications activées sur cet appareil.'):tr('Me prévenir quand un terminal attend ma réponse.')
    const detail=remote?tr('Même page fermée, le service de ton navigateur transmet une alerte chiffrée, sans titre de fil ni message.'):
      tr('Garde Relais ouvert dans un onglet de ce navigateur.')
    const form=modal(tr('Notifications'),'<div class="questions"></div><p class="explain">'+line+'</p>'+
      (!blocked&&!on?'<p class="note">'+detail+'</p>':''),blocked?tr('Fermer'):on?tr('Désactiver'):tr('Activer'),async()=>{
        if(!blocked)await toggle(!on)
      })
    drawList()
    form.querySelector('.questions').onclick=e=>{
      const id=e.target.closest('button')?.dataset.question
      if(!id)return
      $('#dialog').close()
      open(id)
    }
    const cancel=form.querySelector('footer .lightBtn')
    if(blocked)cancel.hidden=true
    if(on){
      cancel.removeAttribute('data-act')
      cancel.textContent=tr('Tester')
      cancel.onclick=async()=>{
        cancel.disabled=true
        try{
          if(remote)await rpc({op:'push',action:'test',confirm:true})
          else local()
        }catch{notify(tr('Envoi impossible. Vérifie les notifications du navigateur.'),true)}
        finally{cancel.disabled=false}
      }
    }
  }
  if(remote)navigator.serviceWorker?.addEventListener('message',e=>{
    if(e.data?.type==='relais-question'&&/^[0-9a-f-]{36}$/.test(e.data.question))open(e.data.question)
  })
  return {update,show,toggleSound,watch:()=>desktop()||sound(),
    init(cfg){subscribed=!!cfg.pushEnabled;bell();soundSetting()},
    clear(){update([],null,new Map());ready=false;audio?.close().catch(()=>{});audio=null}}
}
