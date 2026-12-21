import {tr} from './locale.js'
import {$,h,badge,icon,notify} from './ui.js'
import {modal} from './dialogs.js'

export function notifications({remote,rpc,store,open}){
  const allowed=()=>window.Notification?.permission==='granted'
  const desktop=()=>!remote&&allowed()&&store.get('notifications',false)
  const shown=new Map()
  let subscribed=false,waiting=[],ready=false
  const enabled=()=>remote?subscribed:desktop()
  const bell=()=>$('.bell').classList.toggle('enabled',enabled())
  function local(question){
    const body=question?tr('Un terminal attend ta réponse.'):tr('Les notifications fonctionnent.')
    const alert=new Notification('Relais',{body,icon:'/logo.svg',tag:'relais-'+(question||'test')})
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
      if(desktop()&&waiting.some(t=>t.question===id))continue
      clearTimeout(item.timer)
      item.alert?.close()
      shown.delete(id)
    }
    if(desktop())for(const t of waiting){
      const id=t.question
      if(shown.has(id))continue
      const item={}
      shown.set(id,item)
      if(!ready||t.id===active&&document.hasFocus())continue
      item.timer=setTimeout(()=>{
        if(!desktop()||location.hash==='#'+t.id&&document.hasFocus())return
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
    let sub=await manager.getSubscription()
    const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
    if(sub){
      const previous=new Uint8Array(sub.options.applicationServerKey)
      if(previous.length!==key.length||previous.some((byte,i)=>key[i]!==byte)){
        await sub.unsubscribe()
        sub=null
      }
    }
    const subscription=sub||await manager.subscribe({userVisibleOnly:true,applicationServerKey:key})
    try{
      await rpc({op:'push',action:'enable',publicKey,subscription,confirm:true})
      subscribed=true
    }catch(error){
      if(!sub)await subscription.unsubscribe().catch(()=>{})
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
      for(const entry of shown.values()){clearTimeout(entry.timer);entry.alert?.close()}
      shown.clear()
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
  return {update,show,desktop,init(cfg){subscribed=!!cfg.pushEnabled;bell()},clear(){update([],null,new Map());ready=false}}
}
