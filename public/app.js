import {tr,locale,localizePage} from './locale.js'
import {$, h, icon, btn, badge, label, model, agyModel, level, status, activityMark, day, stamp, notify, copy, copyMediaPath, addMessage, progressGroup, pathLabel, fold, fillIcons} from './ui.js'
import {launchDialog, otherName, controlsModal, harnessSettings, accessButton, accessDialog, refreshAccess, ask, pickThread, linkDialog, modal, usageDialog, conversationDialog} from './dialogs.js'
import * as terminal from './terminal.js'
import {notifications} from './notifications.js'

const store={
  get(key,fallback){try{return JSON.parse(localStorage.getItem('relais.'+key))??fallback}catch{return fallback}},
  set(key,value){if(value==null)localStorage.removeItem('relais.'+key);else localStorage.setItem('relais.'+key,JSON.stringify(value))}
}
const nav={all:['Conversations','messages-square'],active:[tr('Terminaux actifs'),'square-terminal'],star:[tr('Épinglées'),'pin'],desk:[tr('Bureau'),'monitor']}
let proof=store.get('proof',null)
const remote=location.protocol==='https:'
const alerts=notifications({remote,rpc,store,open:openQuestion})
let localOnly=[],lockTimer,openingGate=false
const restricted=id=>remote&&(localOnly.includes(id)||!cfg?.allowExtended&&byId.get(id)?.dshMode==='danger-full-access')
let cfg,pictures,version,rows=[],byId=new Map(),lives=[],tabs=store.get('tabs',[]),state='all',aliases={}
let activeID='',pageSize=45,order='date',terminalOrder='tabs',currentMessages=[],before=null,requested=0,reading=0,loads=0
let selectionScroll=0,remotePending=false,initial=true,pollTimer,offline=false,queryTimer
let deferredMessages='',deferredHome=false,activityTimer
const drafts=new Map(),gone=new Map(),scrolls=new Map(),posted=new Map()
const histories=new Map()
const readingCache=new Map()
const resolve=id=>aliases[id]||id
const thread=()=>byId.get(activeID)
const live=id=>lives.find(r=>r.id===id||r.initial===id)
const tabChoice=()=>store.get('tabClose',null)
const go=id=>{if(location.hash==='#'+id)route();else location.hash=id}
const destination=id=>'data-id="'+h(id)+'" href="#'+h(id)+'"'+(activeID===id?' aria-current="page"':'')
const visibleRow=r=>!r.archived&&!r.background
function normalModel(row){
  const profile=cfg.profiles[row.tool]
  const id=row.model||(row.pro?profile.proModel:profile.model)||''
  if(row.tool==='dsh')return model(id.split('/').slice(1).join('/')||id).replace(/^Deepseek-/i,'DeepSeek ')
  if(row.tool==='agy'){
    const m=agyModel(id)
    return cfg.agyCatalog?.get(!!row.pro)?.get(m.id)?.label||m.label
  }
  return profile.models.find(m=>m.id===id||m.resolved===id)?.label||model(id)
}
function launchSettings(row,t){
  const launch={...row,model:t?.model||row.model,effort:t?.effort||row.effort}
  if(row.tool==='agy'){
    const p=cfg.profiles.agy
    const m=agyModel(launch.model||(row.pro?p.proModel:p.model)||'')
    const saved=agyModel(row.model||'')
    launch.effort=t?.effort||m.effort||(saved.id===m.id&&(row.effort||saved.effort))||''
    launch.fixedEffort=m.fixed
    launch.modelLabel=normalModel(launch)
  }
  return launch
}
const expandedSteps=()=>new Set(Array.from(document.querySelectorAll('#messages .progressGroup[open]'),el=>el.dataset.group))
function capture(){
  if(!activeID)return
  drafts.set(activeID,$('#draft').value)
  if(!terminal.isRaw())scrolls.set(activeID,atEnd()?Infinity:$('#scroll').scrollTop)
  if(currentMessages.length){
    readingCache.delete(activeID)
    if(currentMessages.length<450)readingCache.set(activeID,{messages:currentMessages,before,expanded:expandedSteps()})
    if(readingCache.size>6)readingCache.delete(readingCache.keys().next().value)
  }
}
const mobile=()=>window.matchMedia('(max-width:880px)').matches
const questionShortcut='Shift+ArrowLeft'
const tabSteps={ArrowLeft:-1,ArrowRight:1}
const tabShortcuts=Object.keys(tabSteps).map(key=>'Alt+Shift+'+key).join(' ')
function updateTheme(dark) {
  document.documentElement.dataset.theme=dark?'dark':'light'
  $('[data-act=theme]').setAttribute('aria-pressed',String(dark))
}
async function rpc(payload,path='rpc',signal){
  if(remote&&(payload.op==='start'&&payload.full===true||payload.op==='permissions'&&payload.mode==='full')){
    const form=$('#dialog[open] form')
    const {confirmExtended}=await import('./remote.js')
    return confirmExtended(rpc,payload,form)
  }
  const res=await fetch('/api/'+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Relais':proof||''},body:JSON.stringify(payload),signal})
  if(remote&&(res.status===401||res.status===403)){
    lockScreen()
    throw Error(tr('Navigateur verrouillé.'))
  }
  const data=await res.json()
  if(res.status===401&&path!=='pair'){lockScreen();throw Error(tr('Navigateur verrouillé.'))}
  if(!res.ok)throw Error(tr(data.error)||tr('Demande impossible.'))
  return data
}
function lockScreen(reason='') {
  if(remote&&openingGate)return
  alerts.clear()
  clearTimeout(lockTimer)
  terminal.detach()
  drawPermission()
  drawActivity(null)
  pictures?.clear()
  clearInterval(pollTimer)
  if(store.get('proof',null)===proof)store.set('proof',null)
  proof=null
  currentMessages=[];drafts.clear();posted.clear();readingCache.clear();rows=[];byId.clear()
  histories.clear()
  drawHistory()
  $('#preferences').hidePopover?.()
  $('#threadBar').hidden=true
  $('#shell').hidden=true
  $('#gate').hidden=false
  $('#dialog').close()
  $('#dialog').replaceChildren()
  $('#draft').value=''
  for(const id of ['history','quick','messages','tabs','currentRuns','threadBadge','threadActions','settings','actionHint','toast'])$('#'+id).replaceChildren()
  threadLabels('','')
  $('#query').value=''
  $('#gateText').textContent=reason||tr('Ce navigateur est verrouillé.')
  $('#gateHelp').hidden=false
  document.title='Relais'
  if(remote){
    $('#gateHelp').hidden=true
    $('#gateText').textContent=''
    openingGate=true
    import('./remote.js').then(({unlock})=>unlock(value=>{
      store.set('proof',value)
      location.reload()
    })).catch(()=>{$('#gateText').textContent=tr('Accès privé indisponible.')})
  }
}
function connection(isOffline){
  const changed=offline!==isOffline
  offline=isOffline
  if(changed)drawActivity()
  $('#linkLabel').textContent=isOffline?tr('Hors ligne'):remote?'Tailscale':tr('Poste local')
  $('#alert').hidden=!isOffline
  $('#alert').textContent=isOffline?tr('Connexion interrompue. Le navigateur réessaie automatiquement.'):''
}
function badgeButton(act,symbol,text,count,cls=''){
  return '<button class="navBtn '+(state===act?'chosen ':'')+cls+'" data-nav="'+act+'">'+symbol+'<span>'+h(text)+'</span><small>'+count+'</small></button>'
}
function orderedTerminals(){
  const positions=new Map(tabs.map((id,i)=>[id,i]))
  const rank=t=>positions.get(t.id)??positions.get(t.initial)??tabs.length
  // Keep terminals without tabs in their original order, after the visible tabs.
  return lives.slice().sort((a,b)=>rank(a)-rank(b))
}
function listing(kind) {
  if(kind==='active')return orderedTerminals().map(t=>byId.get(t.id)).filter(Boolean)
  if(kind==='star')return rows.filter(r=>r.star)
  if(kind==='desk')return rows.filter(r=>r.shortcut)
  return rows.filter(visibleRow)
}
function stopButton(t){
  const title=tr('Arrêter le terminal')+' '+label(t)+' '+tr('du fil "')+(byId.get(t.id)?.title||t.title||tr('Nouvelle conversation'))+'"'
  return btn('stopRun','circle-stop',title,'data-run="'+h(t.key)+'"')
}
function side(){
  const item=k=>badgeButton(k,icon(nav[k][1]),nav[k][0],listing(k).length,k==='active'&&lives.some(t=>t.state==='waiting')?'waitingNav':'')
  $('#lists').innerHTML=Object.keys(nav).filter(k=>k!=='desk'||cfg.desktop).map(item).join('')
  $('#currentRuns').innerHTML=lives.length?'<h3>'+tr('Terminaux ouverts')+'</h3>'+orderedTerminals().map(t=>
    '<div class="runEntry"><a class="navBtn runLink '+(activeID===t.id?'chosen':'')+'" '+destination(t.id)+' title="'+h(byId.get(t.id)?.title||label(t))+'">'+badge(t.tool,'tiny')+'<span>'+h(byId.get(t.id)?.title||label(t))+'</span>'+activityMark(t)+'</a>'+stopButton(t)+'</div>').join(''):''
}
function drawTabs(follow=activeID){
  alerts.update(lives,activeID,byId)
  if($('#tabs').classList.contains('reordering'))return
  const present=tabs.filter(id=>byId.has(id))
  const choice=tabChoice()
  $('.homeTab').classList.toggle('selected',!activeID)
  $('#tabs').innerHTML=present.map(id=>{
      const r=byId.get(id),t=live(id)
      const close=!t?tr('Fermer l’onglet'):choice==='keep'?tr('Fermer l’onglet sans arrêter le terminal'):
        choice==='stop'?tr('Fermer l’onglet et arrêter le terminal'):tr('Fermer l’onglet')
      const draft=id!==activeID&&(drafts.get(id)?.trim()||pictures?.get(id).length||histories.has(id))
      const title=r.title+(draft?' '+tr('(brouillon)'):'')+'\n'+label(r)+' / '+pathLabel(r.folder,cfg.home)
      return '<div class="tab '+(id===activeID?'selected':'')+'"><a class="openTab" draggable="false" aria-keyshortcuts="'+tabShortcuts+'" title="'+h(title)+'" '+destination(id)+'>'+badge(r.tool,'tiny')+'<span>'+h(r.title)+'</span>'+(draft?icon('pencil',12):'')+(t?activityMark(t):'')+'</a>'+btn('closeTab','x',close,'data-target="'+h(id)+'"')+'</div>'
    }).join('')
  if(follow)$('#tabs').querySelectorAll('.openTab')[present.indexOf(follow)]?.parentElement.scrollIntoView({block:'nearest',inline:'nearest'})
}
function homeRow(r) {
  const t=live(r.id)
  const preview=r.preview&&r.title!==r.preview?r.preview:pathLabel(r.folder,cfg.home)
  return '<div class="row"><a class="record" '+destination(r.id)+' title="'+h(r.title)+'">'+badge(r.tool)+
    '<div class="rowName"><b>'+h(r.title)+'</b><small>'+h(preview)+'</small></div>'+
    (t?status(t):r.external?'<span class="status">'+tr('Autre terminal')+'</span>':'<span class="provider">'+label(r)+'</span>')+
    '<time title="'+h(stamp(t?.at||r.at,'all'))+'">'+h(stamp(t?.at||r.at))+'</time></a>'+
    '<button class="iBtn pin '+(r.star?'pinned':'')+'" title="'+(r.star?tr('Désépingler'):tr('Épingler'))+'" data-act="star" data-target="'+h(r.id)+'" aria-label="'+(r.star?tr('Désépingler'):tr('Épingler'))+'">'+icon('pin',16)+'</button>'+
    (t&&state==='active'?stopButton(t):'')+'</div>'
}
function drawHome(){
  const q=fold($('#query').value.trim())
  $('#pageTitle').textContent=nav[state][0]
  const shortcuts=rows.filter(r=>visibleRow(r)&&(r.star||r.shortcut)&&!r.old&&!r.missing).sort((a,b)=>Number(b.star)-Number(a.star)||b.at-a.at).slice(0,3)
  $('#quick').innerHTML=state==='all'&&!q&&shortcuts.length?
    '<div class="sectionHead"><h2>'+tr('Accès rapide')+'</h2><button class="textBtn" data-nav="'+(cfg.desktop?'desk':'star')+'">'+(cfg.desktop?tr('Voir le Bureau'):tr('Voir les épingles'))+' '+icon('arrow-up-right',15)+'</button></div><div class="quickGrid">'+
    shortcuts.map(r=>'<a class="shortcut" '+destination(r.id)+' title="'+h(r.title)+'"><div>'+badge(r.tool,'tile')+'<span>'+label(r)+'</span>'+icon('arrow-up-right',17)+'</div><b>'+h(r.title)+'</b><small>'+(r.star?icon('pin',13)+' '+tr('Épinglée'):icon('monitor',13)+' '+tr('Bureau'))+'<time>'+h(stamp(r.at,'card'))+'</time></small></a>').join('')+'</div>':''
  const choice=tabChoice()
  if(state==='active'&&['keep','stop'].includes(choice)){
    const hint=choice==='keep'?tr('Fermer un onglet laisse son terminal ouvert.'):tr('Les terminaux au repos se ferment avec leur onglet.')
    $('#quick').innerHTML='<div class="tabChoice"><span>'+hint+'</span><button class="textBtn" data-act="askClose">'+tr('Me redemander')+'</button></div>'
  }
  const source=q&&state==='all'?rows:listing(state)
  const terms=q.split(/\s+/)
  const shown=source.filter(r=>!q||terms.every(t=>r.search.includes(t)))
  const sort=state==='active'?terminalOrder:order
  if(sort!=='tabs')shown.sort(sort==='date'?(a,b)=>(live(b.id)?.at||b.at)-(live(a.id)?.at||a.at):(a,b)=>a.title.localeCompare(b.title,locale,{numeric:true}))
  const header=q?tr('Résultats'):state==='all'?tr('Historique récent'):state==='active'?tr('Terminaux ouverts'):tr('Discussions')
  const sortButton=sort==='tabs'?icon('panels-top-left',16)+tr('Ordre des onglets'):sort==='date'?icon('arrow-down-wide-narrow',16)+tr('Plus récentes'):icon('arrow-down-a-z',16)+tr('Par titre')
  $('#listHeader').innerHTML='<div class="sectionHead"><h2>'+header+' <small>'+shown.length.toLocaleString(locale)+'</small></h2><button class="textBtn" data-act="sort">'+sortButton+'</button></div>'
  let html='',group=''
  for(const row of shown.slice(0,pageSize)){
    const d=day(live(row.id)?.at||row.at)
    if(sort==='date'&&group!==d){html+='<h3 class="day">'+d+'</h3>';group=d}
    html+=homeRow(row)
  }
  if(!html) {
    const title=q?tr('Aucun résultat'):state==='active'?tr('Aucun terminal ouvert'):state==='star'?tr('Aucune conversation épinglée'):tr('Aucune conversation')
    const text=q?tr('Essaie un autre titre, dossier ou outil.'):state==='active'?tr('Reprends une discussion ou crée un nouveau fil.'):state==='star'?tr('Utilise l’épingle à côté d’une conversation pour la garder ici.'):tr('Les nouvelles discussions apparaîtront ici.')
    html='<div class="empty">'+icon(q?'search-x':'messages-square',32)+'<b>'+title+'</b><span>'+text+'</span><button class="lightBtn" data-act="'+(q?'clear':'home')+'">'+(q?tr('Effacer la recherche'):tr('Retour à l’historique'))+'</button></div>'
  }
  $('#history').innerHTML=html
  $('#more').innerHTML=shown.length>pageSize?'<button class="lightBtn" data-act="more">'+tr('Afficher la suite')+' '+icon('chevron-down',16)+'</button>':''
}
function gotoHome(next='all'){
  state=next
  pageSize=45
  $('#query').value=''
  selectionScroll=0
  setSide(false)
  if(activeID)go('historique')
  else {side();drawHome();$('#home').scrollTop=0}
}
function setSide(show){
  if(mobile()){
    if(!show)$('#preferences').hidePopover?.()
    $('#shell').classList.toggle('openSide',show)
    $('#veil').hidden=!show
    $('#side').inert=!show
  }
}
function resizeSide() {
  $('#side').inert=false;$('#veil').hidden=true;$('#shell').classList.remove('openSide')
  setSide(false)
  $('#shell').classList.toggle('collapsed',!mobile()&&store.get('collapsed',false))
}
function remember(){
  tabs=[...new Set(tabs.map(resolve))].filter(id=>byId.has(id))
  store.set('tabs',tabs)
}
function moveTab(id,to){
  const from=tabs.indexOf(id)
  if(from<0||to<0||to>=tabs.length||to===from)return
  tabs.splice(from,1)
  tabs.splice(to,0,id)
  remember()
  terminalOrder='tabs'
  side()
  if(!activeID&&state==='active')drawHome()
}
function bindTabOrder(){
  const bar=$('#tabs')
  let drag,frame,suppressClick=false
  function preview(){
    const {items,x,grip,from,width}=drag
    const rect=bar.getBoundingClientRect()
    const edge=x-rect.left<32?-1:rect.right-x<32?1:0
    const scroll=bar.scrollLeft
    if(edge)bar.scrollLeft+=edge*9
    const left=Math.max(items[0].left,Math.min(items.at(-1).right-width,x-rect.left+bar.scrollLeft-grip))
    drag.to=from
    for(const [i,slot] of items.entries()){
      let shift=0
      if(i===from)shift=left-slot.left
      else if(i<from&&left<slot.middle){shift=width;drag.to--}
      else if(i>from&&left+width>slot.middle){shift=-width;drag.to++}
      slot.node.style.transform='translateX('+shift+'px)'
    }
    if(bar.scrollLeft!==scroll)frame=requestAnimationFrame(preview)
  }
  function finish(commit){
    if(!drag)return
    const {link,items,from,to,scroll}=drag
    drag=null
    cancelAnimationFrame(frame)
    if(!bar.classList.contains('reordering'))return
    bar.classList.remove('reordering')
    if(!proof)return
    const id=resolve(link.dataset.id)
    if(commit&&items.length===tabs.length&&tabs[from]===id){
      moveTab(id,to)
      drawTabs(id)
    }else{
      drawTabs('')
      bar.scrollTo({left:scroll,behavior:'instant'})
    }
  }
  bar.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return
    suppressClick=false
    if(e.ctrlKey||e.altKey||e.shiftKey||e.metaKey)return
    const item=e.target.closest('.tab')
    if(!item||e.target.closest('button'))return
    // Measure once, before the other tabs slide out of the way.
    const nodes=[...bar.querySelectorAll('.tab')]
    if(nodes.length<2||!nodes.every(el=>el.offsetWidth))return
    const items=nodes.map(node=>{
      const left=node.offsetLeft,width=node.offsetWidth
      return {node,left,middle:left+width/2,right:left+width}
    })
    const link=item.querySelector('.openTab')
    const grip=e.clientX-item.getBoundingClientRect().left
    drag={item,link,items,from:nodes.indexOf(item),width:item.offsetWidth,grip,start:e.clientX,scroll:bar.scrollLeft,pointer:e.pointerId}
    link.setPointerCapture(e.pointerId)
  })
  bar.addEventListener('pointermove',e=>{
    if(drag?.pointer!==e.pointerId)return
    if(!suppressClick){
      if(Math.abs(e.clientX-drag.start)<6)return
      suppressClick=true
      bar.classList.add('reordering')
      drag.item.classList.add('moving')
    }
    drag.x=e.clientX
    cancelAnimationFrame(frame)
    preview()
  })
  bar.addEventListener('click',e=>{
    if(suppressClick&&e.detail){e.preventDefault();e.stopPropagation()}
  },true)
  bar.addEventListener('pointerup',e=>{
    if(drag?.pointer===e.pointerId)finish(e.clientY<=bar.getBoundingClientRect().bottom+24)
  })
  for(const name of ['pointercancel','lostpointercapture'])document.addEventListener(name,e=>{
    if(drag?.pointer===e.pointerId)finish(false)
  })
  for(const name of ['blur','resize','hashchange'])window.addEventListener(name,()=>finish(false))
  document.addEventListener('keydown',e=>{
    if(drag&&e.key==='Escape'){e.preventDefault();finish(false);return}
    if(drag||!e.altKey||!e.shiftKey||!e.target.matches('.openTab')||!Object.hasOwn(tabSteps,e.key))return
    e.preventDefault()
    const id=e.target.dataset.id
    moveTab(id,tabs.indexOf(id)+tabSteps[e.key])
    drawTabs(id)
    bar.querySelectorAll('.openTab')[tabs.indexOf(id)]?.focus({preventScroll:true})
  })
}
function jump(id) {
  setSide(false);go(resolve(id))
}
function switcher(){
  setSide(false)
  const withImages=new Map(drafts)
  for(const id of histories.keys())withImages.set(id,tr('Historique'))
  if(pictures)for(const id of pictures.drafts.keys())withImages.set(id,'Image')
  pickThread({rows,tabs,activeID,lives,drafts:withImages,home:cfg.home,open:jump})
}
function removeTab(id){
  const pos=tabs.indexOf(id)
  if(pos<0)return
  tabs=tabs.filter(k=>k!==id)
  remember()
  if(activeID===id)go(tabs[pos-1]||tabs[0]||'historique')
  else {side();drawTabs()}
}
function terminalHeading(t,compact=false){
  const title=byId.get(t.id)?.title||t.title||tr('Nouvelle conversation')
  const details=h(label(t)+' / '+pathLabel(t.folder,cfg.home))
  return '<div class="contextLine" title="'+details+'">'+badge(t.tool)+'<div><b>'+h(title)+'</b>'+
    (compact?'':'<small>'+details+'</small>')+'</div></div>'
}
async function closeTab(id){
  if(!tabs.includes(id)||$('#dialog').open)return
  const t=live(id),choice=tabChoice()
  if(!t)return removeTab(id)
  const finish=(action,save)=>{
    if(save)store.set('tabClose',action)
    removeTab(resolve(id))
    if(action==='keep')notify(tr('Onglet fermé. Le terminal continue en arrière-plan.'))
    else {notify(tr('Arrêt demandé.'));setTimeout(()=>sync(),200)}
    if(!activeID&&state==='active')drawHome()
  }
  if(choice==='keep')return finish('keep')
  const hasDraft=!!((id===activeID?$('#draft').value:drafts.get(id))?.trim()||pictures?.get(id).length||histories.has(id))
  let busy=t.state!=='idle'||!!(t.trust||t.work||t.attention||t.direct||!t.linked)
  const stopThis=()=>{
    if(!tabs.includes(resolve(id))||live(resolve(id))?.key!==t.key)throw Error(tr('Le terminal a changé. Vérifie le fil avant de réessayer.'))
    return rpc({op:'stop',key:t.key,confirm:true,onlyIfIdle:!busy})
  }
  if(choice==='stop'&&!busy&&!hasDraft){
    if(await stopThis())return finish('stop')
    if(!proof||!tabs.includes(resolve(id))||$('#dialog').open)return
    busy=true
  }
  const warning=tr('Fermer le terminal peut interrompre le travail.')
  const message=t.state==='waiting'?tr('Fermer le terminal annulera la demande en attente.'):
    busy?warning:hasDraft?tr('Ce fil contient un brouillon non envoyé.'):''
  const body=terminalHeading(t,true)+'<p class="explain" role="status">'+message+'</p>'+
    '<label class="saveTabChoice"><input name="remember" type="checkbox">'+tr('Ne plus me demander')+'</label>'
  const form=modal(tr('Fermer aussi le terminal ?'),body,tr('Fermer les deux'),async data=>{
    if(!await stopThis()){
      busy=true
      form.querySelector('.explain').textContent=warning
      return false
    }
    finish('stop',data.has('remember'))
  },true)
  const keep=form.querySelector('footer [data-act=cancel]')
  keep.removeAttribute('data-act')
  keep.textContent=tr('Fermer l’onglet seul')
  keep.onclick=()=>{
    if(form.querySelector('[type=submit]').disabled)return
    finish('keep',form.elements.remember.checked)
    $('#dialog').close()
  }
}
function threadLabels(title,info){
  const name=$('.threadTitle b'),folder=$('.threadTitle small')
  name.title=name.textContent=title
  folder.title=folder.textContent=info
}
function drawHeader(){
  const row=thread()
  if(!row)return
  const t=live(activeID)
  const direct=t?.dsh?terminal.isPanel():terminal.isRaw()
  const action=t?.dsh?'keys':'raw'
  const back=tr('Retour au direct')
  const folder=pathLabel(row.folder,cfg.home)
  const info=label(row)+(row.shortcut?' / '+tr('Bureau'):'')+' / '+folder
  $('#threadBadge').innerHTML=badge(row.tool)
  threadLabels(row.title,info)
  $('#threadActions').innerHTML=btn('rename','pencil',tr('Renommer'))+btn('star','pin',row.star?tr('Désépingler'):tr('Épingler'),'aria-pressed="'+!!row.star+'"')+
    btn('handoff','arrow-left-right',tr('Passer le relais'))+
    (!t?'':direct?btn(action,'history',tr('Relire les messages'),'aria-controls="messages"'):
      '<button data-act="'+action+'" class="lightBtn terminalBtn" aria-label="'+back+'" title="'+back+'">'+icon('activity',17)+'<span>'+back+'</span></button>')+
    '<button class="iBtn ellipsis" data-act="details" title="'+tr('Options du fil')+'" aria-label="'+tr('Options du fil')+'">'+icon('ellipsis')+'</button>'
  drawSettings()
}
function drawSettings(){
  const row=thread()
  if(!row)return
  const t=live(activeID),p=cfg.profiles[row.tool]
  const launch=launchSettings(row,t)
  const effort=level(launch.effort||p.effort)
  const mod=launch.modelLabel||normalModel(launch)
  $('#settings').innerHTML='<button class="setting modelPick" data-act="settings" title="'+h(mod)+'">'+icon('box',16)+'<span>'+h(mod)+'</span>'+icon('chevron-down',14)+'</button>'+
    (launch.fixedEffort?'':'<button class="setting effortPick" data-act="settings" title="'+tr('Effort de raisonnement')+'">'+icon('gauge',16)+'<span>'+h(effort)+'</span></button>')+
    (t&&!t.dsh?'<button class="setting keysPick '+(terminal.isPanel()?'on':'')+'" data-act="keys" title="'+tr('Écran et clavier du terminal')+'" aria-label="'+tr('Touches du terminal')+'">'+icon('keyboard',18)+'</button>':'')+
    (t&&row.tool==='codex'?'<button class="setting hotkey" data-key="shiftLeft" aria-label="'+tr('Maj + flèche gauche')+'" title="'+tr('Question Codex en attente')+'">'+tr('Maj + ←')+'</button>':'')
  if(t&&row.tool==='codex')$('#settings .hotkey').setAttribute('aria-keyshortcuts',questionShortcut)
  const hint=$('#actionHint')
  const close=gone.get(activeID)
  const expired=row.id.startsWith('draft:')&&!t
  const disabled=row.unavailable||row.external||!p.installed||expired
  const exitReason=close?.trust&&close.code===1?tr('Le terminal s’est fermé pendant la confirmation du dossier. Reprends le fil pour réessayer.'):
    close?.restartFailed?tr('La relance a échoué. Vérifie que cette version accepte le mode choisi puis reprends le fil.'):
    tr('Le terminal s’est arrêté (code')+' '+close?.code+').'
  const reason=expired?tr('Ce terminal a été fermé avant la création du fil.'):row.unavailable?tr('Le journal de ce raccourci est introuvable.'):row.external?tr('Fil ouvert dans le terminal')+' '+row.externalTty+' (PID '+row.externalPid+tr('). La reprise sera disponible dès sa fermeture.'):!p.installed?tr('Cet outil est indisponible sur le poste.'):close&&!close.stopped?exitReason:row.missing?tr('Choisis un dossier pour reprendre cette discussion.'):''
  hint.hidden=!reason||!!t
  hint.textContent=reason
  const failure=t?.dsh?.error||(!t&&!reason&&row.dshEnd==='error'?'La dernière demande DSH a échoué.':'')
  if(failure){hint.hidden=false;hint.textContent=tr(failure)}
  if(row.external&&!t)hint.insertAdjacentHTML('beforeend','<button class="textBtn" data-act="refresh">'+icon('refresh-cw',14)+' '+tr('Revérifier')+'</button>')
  $('#draft').disabled=!!disabled&&!t
  drawHistory()
  pictures?.draw()
  const button=$('[data-act=send]')
  button.classList.toggle('resumeBtn',!t)
  button.innerHTML=t?icon('arrow-up',19):icon('play',15)+'<span>'+tr('Reprendre')+'</span>'
  button.disabled=!!disabled&&!t
  const blocked=restricted(activeID)
  $('#compose').hidden=blocked
  if(blocked){
    hint.hidden=false
    hint.textContent=tr('Lecture seule sur cet appareil. Vérifie ses droits dans Accès à distance sur le PC.')
  }
  drawRuntime()
}
function drawActivity(t=live(activeID)){
  const bar=$('#activity'),clock=$('#elapsed')
  const visible=!!t&&!!activeID&&!terminal.isRaw()
  bar.hidden=!visible
  if(!visible){
    clearInterval(activityTimer)
    activityTimer=null
    bar.dataset.mode=''
    $('#activityLabel').textContent=clock.textContent=''
    return
  }
  const waiting=t.state==='waiting'
  const panel=terminal.isPanel()
  const mode=offline||!terminal.connected()?'offline':waiting&&!(t.work&&panel)?'waiting':
    t.work||(t.state==='starting'?'starting':posted.has(activeID)?'sent':'ready')
  const text={offline:tr('Reconnexion au terminal…'),waiting:t.work?tr('Travail en cours, question en attente'):tr('Réponse attendue'),
    starting:tr('Démarrage…'),sent:tr('Message transmis'),thinking:tr('Réflexion en cours'),working:label(t)+' '+tr('travaille'),ready:tr('Prêt')}[mode]
  if(bar.dataset.mode!==mode){
    bar.dataset.mode=mode
    $('#activityMark').innerHTML=mode==='working'||mode==='thinking'?activityMark({work:t.work}):
      icon(({waiting:'circle-help',offline:'wifi-off',ready:'circle-check',sent:'check-check'})[mode]||'loader-circle',16)
  }
  if($('#activityLabel').textContent!==text)$('#activityLabel').textContent=text
  const toggle=$('#activity button')
  const caption=panel?tr('Replier'):t.dsh?tr('Voir l’activité'):waiting?tr('Répondre'):t.work?tr('Voir l’activité'):tr('Voir l’écran')
  toggle.hidden=mode==='offline'
  toggle.setAttribute('aria-expanded',String(panel))
  if(toggle.textContent!==caption)toggle.innerHTML=caption+icon(panel?'chevron-down':'chevron-up',14)
  clock.hidden=!t.since||mode==='offline'
  if(clock.hidden){
    clearInterval(activityTimer)
    activityTimer=null
    clock.textContent=''
  }else{
    clock.dataset.since=t.since
    updateElapsed()
    if(!activityTimer)activityTimer=setInterval(updateElapsed,1000)
  }
}
function updateElapsed(){
  const clock=$('#elapsed')
  const secs=Math.max(0,Math.floor((Date.now()-Number(clock.dataset.since))/1000))
  const minutes=Math.floor(secs/60)
  const value=(minutes>=60?Math.floor(minutes/60)+' h ':'')+(minutes?minutes%60+' min ':'')+
    String(secs%60).padStart(minutes?2:1,'0')+' s'
  if(clock.textContent!==value)clock.textContent=value
}
async function drawPermission(t){
  const box=$('#permission'),request=t?.dsh?.request
  if(request&&box.dataset.request===request)return
  box.dataset.request=request||''
  box.replaceChildren()
  box.hidden=!request
  if(!request)return
  box.textContent=tr('Lecture en cours…')
  const key=t.key
  try{
    const details=await rpc({op:'dshPermission',key,request})
    if(!proof||box.dataset.request!==request)return
    box.innerHTML='<b>'+tr('Autorisation demandée par DSH')+'</b> · '+h(details.title)+
      '<pre tabindex="0">'+h(details.input)+'</pre>'+
      (!details.canAllow?'<p>'+tr('Détails incomplets. Seul le refus est disponible.')+'</p>':'')+
      '<div><button class="lightBtn" type="button" data-deny>'+tr('Refuser')+'</button>'+
      (details.canAllow?'<button class="primary" type="button" data-allow>'+tr('Autoriser une fois')+'</button>':'')+'</div>'
    for(const button of box.querySelectorAll('button'))button.onclick=async()=>{
      if(live(activeID)?.dsh?.request!==request||box.dataset.request!==request)return
      for(const b of box.querySelectorAll('button'))b.disabled=true
      try{
        await rpc({op:'dshDecision',key,request,allow:button.hasAttribute('data-allow')})
        await sync()
      }catch(e){if(box.dataset.request===request){drawPermission();showError(e);await sync(true)}}
    }
  }catch(e){
    if(box.dataset.request===request){
      box.textContent=e.message
      box.insertAdjacentHTML('beforeend',btn('refresh','refresh-cw',tr('Actualiser')))
      box.dataset.request=''
    }
  }
}
function drawRuntime(){
  const t=live(activeID),row=thread()
  refreshAccess(t||null)
  if(!row)return
  drawPermission(t)
  const waiting=t?.state==='waiting'&&!t.dsh
  $('#draft').placeholder=waiting&&!t.trust?tr('Réponds au terminal…'):t?tr('Écris ton message…'):tr('Prépare un message avant de reprendre…')
  const button=$('[data-act=send]')
  if(t)button.disabled=t.dsh?!!t.work:!!t.trust
  const label=t?.trust?tr('Réponds d’abord à la question affichée.'):waiting?tr('Répondre au terminal'):t?tr('Envoyer'):tr('Reprendre')
  $('#compose .under>small').textContent=t?.trust?tr('Choisis avec ↑ ou ↓ puis valide avec Entrée.'):t?tr('Entrée pour envoyer  /  Maj + Entrée pour une ligne'):tr('Entrée pour reprendre et vérifier les réglages')
  button.title=t?label:tr('Ouvrir les réglages de reprise')
  button.setAttribute('aria-label',label)
  drawActivity(t)
  $('#runtime').innerHTML=t?accessButton(t)+
    (t.dsh&&t.work?'<button type="button" class="textBtn" data-key="interrupt" '+(t.dsh.cancelling?'disabled':'')+'>'+icon('circle-stop',14)+' '+tr('Interrompre')+'</button>':'')+
    (!t.linked?'<button class="textBtn" data-act="link" title="'+tr('Rattacher à une conversation')+'">'+icon('link',13)+' '+tr('Rattacher')+'</button>':'')+
    '<button data-act="stop" class="textBtn stop" title="'+tr('Arrêter le terminal')+'">'+icon('square',12)+' '+tr('Arrêter')+'</button>':
    icon('history',14)+' '+tr('Lecture de l’historique')
}
function atEnd(){const e=$('#scroll');return e.scrollHeight-e.scrollTop-e.clientHeight<130}
function bottom(){
  const e=$('#scroll')
  e.scrollTop=e.scrollHeight
  $('#thread .toEnd').hidden=true
}
function showMessages(keep='end',expanded=expandedSteps(),start=0){
  const r=thread()
  if(!r)return
  const area=$('#messages'),scroll=$('#scroll')
  const old=scroll.scrollHeight-scroll.scrollTop, top=scroll.scrollTop
  const fragment=document.createDocumentFragment()
  if(!start&&r.source&&byId.has(r.source)){
    const source=byId.get(r.source)
    const b=document.createElement('a')
    b.className='sourceLink'
    b.dataset.id=source.id
    b.href='#'+source.id
    b.innerHTML=icon('corner-up-left',14)+' '+tr('Fil d’origine')+badge(source.tool,'tiny')+'<span>'+h(source.title)+'</span>'
    fragment.append(b)
  }
  if(!start&&before!==null){
    const b=document.createElement('button')
    b.dataset.act='earlier';b.className='lightBtn earlier';b.textContent=tr('Afficher les messages précédents')
    fragment.append(b)
  }
  if(!currentMessages.length&&!posted.has(activeID)){
    const box=document.createElement('div')
    box.className='empty intro'
    box.innerHTML=badge(r.tool,'large')+'<b>'+h(live(r.id)?tr('Discussion avec')+' '+label(r):tr('Aucun message lisible'))+'</b><span>'+
      (live(r.id)?tr('Ton message sera envoyé dans le terminal de ce PC.'):tr('Le terminal natif peut encore contenir des échanges.'))+'</span>'
    fragment.append(box)
  }
  const dateOf=m=>m?.at?new Date(m.at).toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long',year:'numeric'}):''
  let date=dateOf(currentMessages[start-1])
  for(let i=start;i<currentMessages.length;i++){
    const m=currentMessages[i]
    if(m.at){
      const updated=dateOf(m)
      if(updated!==date) {
        const d=document.createElement('div')
        d.className='dateMarker'
        d.textContent=updated.charAt(0).toUpperCase()+updated.slice(1)
        fragment.append(d)
        date=updated
      }
    }
    if(m.partial){
      let end=i+1
      while(currentMessages[end]?.partial)end++
      // Garder visible le dernier point d'étape tant que la réponse n'est pas terminée.
      if(end===currentMessages.length||r.tool==='cc'&&currentMessages[end]?.role==='user')end--
      if(end-i>=2) {
        fragment.append(progressGroup(currentMessages.slice(i,end),r,expanded))
        i=end-1
        continue
      }
    }
    fragment.append(addMessage(m,r))
  }
  if(start)area.append(fragment)
  else area.replaceChildren(fragment)
  terminal.historyChanged()
  drawPosted()
  if(keep==='end')bottom()
  else if(keep==='earlier')scroll.scrollTop=scroll.scrollHeight-old
  else if(keep==='return')scroll.scrollTop=Number.isFinite(scrolls.get(activeID))?scrolls.get(activeID):scroll.scrollHeight
  else scroll.scrollTop=top
  if(scroll.clientHeight)$('.toEnd').hidden=atEnd()
}
function drawPosted(){
  drawActivity()
  const pending=posted.get(activeID)
  document.querySelectorAll('#messages .sending').forEach(el=>el.remove())
  if(!pending||!thread())return
  $('#messages .intro')?.remove()
  for(const msg of pending.items){
    const el=addMessage(msg,thread())
    el.classList.add('sending')
    el.querySelector('.by').innerHTML=icon('check',14)+' '+tr('Transmis au terminal')
    $('#messages').append(el)
  }
}
function confirmPost(id,messages){
  const pending=posted.get(id),last=messages.at(-1)?.key
  if(!pending||pending.after===last)return
  if(!pending.queued)return posted.delete(id)
  // CC can publish updates between two deliveries. Match each new user entry only once.
  const after=messages.findIndex(m=>m.key===pending.after)
  for(const m of messages.slice(after+1)){
    if(m.role!=='user')continue
    const i=pending.items.findIndex(msg=>msg.prompt===m.text||msg.image&&m.text.includes(msg.prompt||'[Image jointe]'))
    if(i>=0)pending.items.splice(i,1)
  }
  pending.after=last
  if(!pending.items.length)posted.delete(id)
}
async function loadMessages(mode='initial') {
  if(!thread())return
  const id=activeID, seq=++requested
  if(mode==='initial')$('#messages').innerHTML='<div class="loading">'+tr('Lecture du fil…')+'</div>'
  reading=seq
  let p
  try{p=await rpc({op:'messages',id,before:mode==='earlier'?before:null})}
  finally{if(reading===seq)reading=0}
  if(activeID!==id||requested!==seq)return
  if(mode==='earlier'){
    before=p.before
    currentMessages=[...p.messages,...currentMessages]
    showMessages('earlier')
    return
  }
  if(mode==='sync'){
    if(!p.messages.length){
      // An idle event can finish before the first read of a new, empty thread.
      if(!currentMessages.length&&$('#messages .loading'))showMessages('return')
      return
    }
    // Un échange peut s'intercaler avant la dernière ligne déjà affichée.
    const pos=p.before===null?0:currentMessages.findIndex(m=>m.key===p.messages[0].key)
    const samePrefix=pos>=0&&pos+p.messages.length>=currentMessages.length&&p.messages.every((m,i)=>{
      const old=currentMessages[pos+i]
      return !old||m.key===old.key&&m.text===old.text&&m.at===old.at&&m.role===old.role&&m.partial===old.partial&&m.replyId===old.replyId
    })
    if(samePrefix&&pos+p.messages.length===currentMessages.length)return
    // Ajouter les nouveaux messages DSH sans détruire une sélection de texte.
    const start=samePrefix&&thread()?.tool==='dsh'?currentMessages.length:0
    const selected=$('#messages').contains(getSelection()?.anchorNode)&&getSelection()?.toString()
    if(selected&&!start){
      deferredMessages=id
      return
    }
    confirmPost(id,p.messages)
    if(pos>0)currentMessages=[...currentMessages.slice(0,pos),...p.messages]
    else {currentMessages=p.messages;before=p.before}
    showMessages(!selected&&atEnd()?'end':'keep',undefined,start)
    return
  }
  before=p.before
  currentMessages=p.messages
  confirmPost(id,p.messages)
  showMessages('return')
}
function resizeDraft(){
  const d=$('#draft')
  d.style.height='auto'
  d.style.height=Math.max(54,Math.min(innerHeight*.23,d.scrollHeight+3))+'px'
}
function drawHistory(){
  const history=histories.get(activeID)
  const block=$('#draftHistory')
  block.hidden=!history
  block.querySelector('.historyLabel').textContent=history?.label||''
  block.querySelector('[data-act=editHistory]').title=tr('Voir et modifier le texte')
}
function editHistory(){
  const id=activeID,history=histories.get(id)
  if(!history||$('#draft').readOnly)return
  const body='<label>'+tr('Ce texte précédera ta demande.')+
    '<textarea rows="12" maxlength="110000" name="context" spellcheck="false" autocomplete="off" translate="no"></textarea></label>'
  const form=modal(tr('Échanges repris'),body,tr('Appliquer'),data=>{
    if(activeID!==resolve(id)||histories.get(activeID)!==history)return
    const text=data.get('context')
    if(!text.trim())histories.delete(activeID)
    else if(text!==history.text)histories.set(activeID,{text,label:tr('Texte modifié')})
    drawHistory()
    placeComposer()
  })
  form.elements.context.value=history.text
}
function placeComposer(){
  const composer=$('#compose')
  const inTerm=terminal.isRaw()&&(!$('#pictures').hidden||histories.has(activeID)||$('#draft').value.length>0)
  const dock=$(inTerm?'#term':'#promptDock')
  if(composer.parentElement===dock)return
  dock.append(composer)
  resizeDraft()
  if(!inTerm&&terminal.isRaw())terminal.focusTerminal()
}
function focusInput(){
  if(terminal.isRaw()&&!$('#term #compose'))terminal.focusTerminal()
  else $('#draft').focus({preventScroll:true})
}
function rememberDraft(){
  if(!activeID)return
  drafts.set(activeID,$('#draft').value)
  placeComposer()
  resizeDraft()
}
const callbacks={
  onState(t){
    const target=lives.find(s=>s.key===t.key)
    const reply=t.dsh?.replyId&&t.dsh.replyId!==target?.dsh?.replyId
    if(target&&target.id===t.id) {
      const harness=t.dsh&&(JSON.stringify(target.dsh)!==JSON.stringify(t.dsh)||target.model!==t.model||target.effort!==t.effort)
      const changed=target.state!==t.state||target.question!==t.question||target.work!==t.work||target.trust!==t.trust||target.access!==t.access||target.direct!==t.direct
      Object.assign(target,t)
      if(harness){side();drawTabs();drawSettings()}
      else if(changed) {side();drawTabs();drawRuntime()}
      else drawActivity(target)
    }
    if(t.id!==activeID||!target)sync()
    // In the terminal, only refresh formatting when the history index changes.
    else if(!terminal.isRaw()&&(reply||t.state==='idle')&&t.linked)loadMessages('sync').catch(showError)
  },
  onExit(event){
    drawActivity(null)
    if(thread())gone.set(activeID,{code:event?.exitCode??0,stopped:false,trust:event?.trust})
    setTimeout(()=>sync(true),130)
  },
  onLock(){lockScreen()},
  onRestricted(){sync(true).catch(showError)},
  onView(){drawHeader()},
  onChat(anchor){
    if(anchor?.isConnected){
      const scroll=$('#scroll')
      scroll.scrollTop+=anchor.getBoundingClientRect().top-scroll.getBoundingClientRect().top-scroll.clientHeight*.65
      $('.toEnd').hidden=atEnd()
    }else if($('.toEnd').hidden)bottom()
    loadMessages('sync').catch(showError)
  },
  offline(){drawActivity()},
  onSent(target,text,images=[],draft){
    const id=resolve(target.id)
    const question=draft?.question??text
    if(draft?.history&&histories.get(id)===draft.history)histories.delete(id)
    if(images.length)pictures?.remove(id,images,terminal.isRaw()&&target.key===terminal.terminalKey())
    if(drafts.get(id)===question)drafts.delete(id)
    if(!proof||activeID!==id)return
    drawHistory()
    if($('#draft').value===question)$('#draft').value=''
    if(target.state!=='waiting'&&!text.startsWith('/')){
      const prefix=images.length?images.length===1?tr('[Image jointe]')+'\n':'['+images.length+' '+tr('images jointes]')+'\n':''
      const msg={key:'sending',text:prefix+text,at:Date.now(),role:'user',prompt:text.trim(),image:!!images.length}
      const queued=target.tool==='cc'
      const pending=queued&&posted.get(id)||{items:[],queued,after:currentMessages.at(-1)?.key}
      pending.items.push(msg)
      posted.set(id,pending)
      drawPosted()
      setTimeout(function checkDelivery(){
        const key=resolve(id)
        const index=pending.items.indexOf(msg)
        if(posted.get(key)!==pending||index<0)return
        if(queued&&live(key)?.work)return setTimeout(checkDelivery,20000)
        pending.items.splice(index,1)
        if(!pending.items.length)posted.delete(key)
        if(activeID===key&&proof){
          drawPosted()
          notify(tr('Aucun nouvel échange enregistré. Vérifie le terminal.'))
        }
      },20000)
    }
    rememberDraft()
    bottom()
    focusInput()
    setTimeout(()=>sync(),600)
  }
}
function connectLive(){
  const t=live(activeID)
  if(terminal.terminalKey()!==t?.key){
    const draft=$('#draft').value||pictures?.get(activeID).length||histories.has(activeID)
    terminal.connect(t,proof,callbacks,!draft&&!restricted(activeID))
  }
}
async function openQuestion(question){
  if(!proof||!cfg){
    if(!location.hash.startsWith('#associer='))history.replaceState(null,'','/#question='+question)
    return
  }
  await sync()
  if(!proof)return
  if($('#dialog').open)return notify(tr('Ferme la fenêtre en cours pour ouvrir la question.'))
  const t=lives.find(t=>t.state==='waiting'&&t.question===question)
  if(!t)return notify(tr('La demande n’est plus en attente.'))
  jump(t.id)
  if(t.id===activeID&&!t.dsh&&!terminal.isRaw())terminal.toggleScreen(true)
}
async function route(){
  if(!cfg||!proof)return
  capture()
  const route=resolve(location.hash.slice(1))
  const question=route.match(/^question=([0-9a-f-]{36})$/)?.[1]
  const id=question?lives.find(t=>t.state==='waiting'&&t.question===question)?.id||'':byId.has(route)?route:''
  if(question&&!id){
    history.replaceState(null,'','/#historique')
    notify(tr('La demande n’est plus en attente.'))
  }
  if(id&&location.hash!=='#'+id)history.replaceState(null,'','#'+id)
  if(activeID===id&&id){setSide(false);return}
  if(!activeID&&id)selectionScroll=$('#home').scrollTop
  pictures?.dismiss()
  terminal.detach()
  drawPermission()
  deferredMessages=''
  deferredHome=false
  currentMessages=[]
  before=null
  requested++
  activeID=id
  $('#home').hidden=!!id;$('#threadBar').hidden=$('#thread').hidden=!id
  setSide(false)
  if(id) {
    if(!tabs.includes(id))tabs.push(id)
    remember()
    $('#draft').value=drafts.get(id)||''
    resizeDraft()
    gone.delete(id)
    connectLive()
    drawHeader()
    $('#interaction').hidden=true
    const cached=readingCache.get(id)
    if(cached){
      currentMessages=cached.messages
      before=cached.before
      showMessages('return',cached.expanded)
    }
    loadMessages(cached?'sync':'initial').catch(showError)
  } else {
    drawActivity(null)
    document.title='Relais'
    if(route&&route!=='historique')notify(tr('Ce lien ne correspond plus à une conversation disponible.'),true)
    drawHome()
    $('#home').scrollTop=selectionScroll
  }
  side();drawTabs()
}
function ingest(result){
  cfg.ccFolder=result.ccFolder
  if(remote&&typeof result.pushEnabled==='boolean')alerts.init(result)
  if(result.profiles)cfg.profiles=result.profiles
  const signature=()=>JSON.stringify([localOnly,lives.map(r=>[r.key,r.state,r.question,r.work,r.since,r.id,r.title,r.model,r.effort,r.dsh,r.trust,r.access,r.direct])])
  const beforeLive=signature()
  const oldRow=thread()
  const previousKey=live(activeID)?.key
  lives=result.live
  if(previousKey!==live(activeID)?.key)pictures?.dismiss()
  localOnly=result.localOnly||[]
  const statusChanged=beforeLive!==signature()
  if(result.rows){
    version=result.version
    aliases=result.aliases||{}
    rows=result.rows
    byId=new Map()
    for(const r of rows){
      r.search=fold([r.title,r.preview,r.id,label(r),r.tool==='dsh'?'DeepSeek Harness':'',r.folder,r.model,r.model&&normalModel(r)].join(' '))
      byId.set(r.id,r)
    }
    for(const [old,id] of Object.entries(aliases)){
      for(const map of [drafts,histories,posted,scrolls,readingCache,pictures?.drafts])if(map?.has(old)){map.set(id,map.get(old));map.delete(old)}
      if(activeID===old){activeID=id;history.replaceState(null,'','#'+id)}
    }
    remember()
  }
  if(result.errors?.length){
    $('#alert').hidden=false
    $('#alert').textContent=tr('Historique partiel. Lecture impossible pour')+' '+result.errors.join(', ')+'.'
  }
  for(const x of result.exit||[])gone.set(resolve(x.id),x)
  if(initial)return
  if(activeID&&!thread()){
    notify(tr('Terminal fermé. Les discussions enregistrées restent dans l’historique.'))
    activeID='';go('historique')
    return
  }
  if(statusChanged||result.rows){
    side();drawTabs()
    if(!activeID){
      if(!$('#home').contains(getSelection()?.anchorNode)||!getSelection()?.toString())drawHome()
      else deferredHome=true
    }else{
      connectLive()
      const newRow=thread()
      if(result.profiles||statusChanged||['id','title','model','effort','star','external','externalPid','missing','dshEnd'].some(k=>oldRow?.[k]!==newRow[k]))drawHeader()
    }
  }
  // ACP peut annoncer une réponse avant que la lecture du journal ne la voie.
  // Réessayer à la prochaine actualisation, même si l'index n'a pas changé.
  const row=thread(),t=live(activeID),reply=t?.dsh?.replyId
  const missing=reply&&!reading&&Date.now()-t.at<60000&&!currentMessages.some(m=>m.replyId===reply)
  if(row&&(missing||oldRow?.id!==row.id||oldRow?.size!==row.size||oldRow?.at!==row.at))loadMessages('sync').catch(showError)
}
async function sync(force=false){
  if(!proof||(!force&&remotePending))return
  const seq=++loads
  remotePending=true
  try{
    const result=await rpc({op:force?'refresh':'state',version:force?null:version})
    if(!proof||loads!==seq)return
    connection(false)
    ingest(result)
    if(force&&thread())await loadMessages('sync')
  }catch(e){if(proof)connection(true);if(force)showError(e)}
  finally{if(seq===loads)remotePending=false}
}
function showError(e){notify(e.message||tr('Cette action n’a pas abouti.'),true)}
function launch(params={}){
  const source=params.source
  launchDialog({cfg,rows,api:rpc,...params,
    onStart:async (t,draft,context)=>{
      if(source||draft)drafts.set(t.id,draft)
      if(context)histories.set(t.id,context)
      const same=t.id===activeID
      const result=await rpc({op:'state'})
      loads++;remotePending=false
      ingest(result)
      if(!same)jump(t.id)
      else {
        connectLive()
        drawHeader()
        if(!terminal.isRaw())$('#draft').focus({preventScroll:true})
      }
      notify(source?tr('Brouillon préparé. Rien n’a été envoyé.'):same?tr('Terminal repris.'):tr('Terminal ouvert.'))
      if(source&&!same)await route()
      if(source&&activeID===t.id){
        const draftBox=$('#draft')
        draftBox.setSelectionRange(draftBox.value.length,draftBox.value.length)
        draftBox.scrollTop=draftBox.scrollHeight
      }
    },
    onModel:async(model,effort)=>{
      await rpc({op:'model',key:live(activeID).key,model,effort})
      await sync()
      notify(tr('Modèle de la session mis à jour.'))
    }
  })
}
function stop(t=live(activeID)){
  if(!t)return
  const body=terminalHeading(t)+
    '<p class="explain">'+tr('Le terminal sera fermé et toute tâche en cours sera interrompue. Les messages enregistrés resteront dans l’historique.')+'</p>'
  modal(tr('Arrêter ce terminal ?'),body,tr('Arrêter'),async()=>{
    await rpc({op:'stop',key:t.key,confirm:true})
    notify(tr('Arrêt demandé.'))
    setTimeout(()=>sync(),200)
  },true)
}
function permissions(){
  const t=live(activeID)
  if(!t)return
  const {key,access:from}=t
  accessDialog({...t},cfg,async mode=>{
    if(live(activeID)?.key!==key)throw Error(tr('Le terminal est fermé.'))
    const result=await rpc({op:'permissions',key,from,mode,confirmFull:mode==='full',confirmRestart:!t.dsh})
    await sync(true)
    if(live(activeID)?.key===result.key)
      notify(t.dsh?tr('Droits du fil mis à jour.'):tr('Terminal relancé. Vérifie le mode dans le terminal.'))
  })
}
async function settings(){
  const t=live(activeID),r=thread()
  if(!r)return
  if(restricted(activeID))return notify(tr('Action réservée au poste local.'),true)
  if(!t)return launch({row:r})
  if(t.dsh){
    const key=t.key
    const choices=await rpc({op:'dshOptions',key})
    if(live(activeID)?.key!==key||!proof)return
    return harnessSettings(choices,async(model,effort)=>{
      await rpc({op:'model',key,model,effort})
      await sync()
      notify(tr('Modèle de la session mis à jour.'))
    })
  }
  const merged={...launchSettings(r,t),full:t.full}
  controlsModal(merged,action=>terminal.nativeMenu(action).catch(showError),stop,()=>launch({row:merged,onlyModel:true}))
}
function send(){
  const r=thread(),t=live(activeID)
  if(!r||restricted(activeID))return
  if(!t)return launch({row:r})
  if(t.trust){
    terminal.toggleScreen(true,false)
    return notify(tr('Choisis avec ↑ ou ↓ puis valide avec Entrée.'))
  }
  if(t.dsh&&t.work)return notify(tr('Attends la fin de la demande DSH ou interromps-la.'))
  const question=$('#draft').value,history=histories.get(activeID)
  const files=pictures?.get(activeID)||[]
  if(!question.trim()&&!files.length){ $('#draft').focus();return }
  if(history&&t.state==='waiting')return notify(tr('Réponds d’abord à la question affichée.'),true)
  const text=history?history.text.trimEnd()+'\n'+question:question
  if(text.length>120000)return notify(tr('Le texte dépasse 120 000 caractères.'),true)
  terminal.post(text,files,{question,history})
}
function fitThreadOptions(){
  // The sidebar and the terminal view also affect which shortcuts fit.
  for(const item of document.querySelectorAll('#dialog[open] [data-detail]')){
    const shortcut=$('#threadBar [data-act="'+item.dataset.detail+'"]')
    if(shortcut)item.hidden=!!(shortcut.offsetWidth||shortcut.disabled||shortcut.closest('[hidden]'))
  }
}
function details(){
  const r=thread()
  const d=$('#dialog')
  d.setAttribute('aria-label',tr('Options du fil'))
  d.innerHTML='<header><h2>'+tr('Options du fil')+'</h2>'+btn('cancel','x',tr('Fermer'))+'</header><div class="formBody">'+
    [['rename','pencil',tr('Renommer')],['star','pin',r.star?tr('Désépingler'):tr('Épingler')],['freeze','text-cursor',tr('Figer le texte')],
      ['copyLink','link',tr('Copier le lien local')],
      ['metrics','info',tr('Détails de la conversation')],['settings','sliders-horizontal',tr('Modèle et effort')],['handoff','arrow-left-right',tr('Passer le relais')],
      ...(live(r.id)?[['stop','square',tr('Arrêter le terminal')]]:[])].map(([a,i,l])=>'<button class="menuBtn" data-detail="'+a+'">'+icon(i)+h(l)+'</button>').join('')+'</div>'
  d.showModal()
  fitThreadOptions()
  for(const b of d.querySelectorAll('[data-detail]'))b.onclick=()=>{d.close();handle(b.dataset.detail,b).catch(showError)}
}
async function handle(act,element){
  const id=element.dataset.target||activeID, r=byId.get(id)
  switch(act){
    case 'collapse': {
      if(mobile())setSide(!$('#shell').classList.contains('openSide'))
      else store.set('collapsed',$('#shell').classList.toggle('collapsed'))
      break
    }
    case 'home':go('historique');break
    case 'usage':usageDialog(rpc,cfg);break
    case 'notifications':setSide(false);alerts.show();break
    case 'sound':alerts.toggleSound();break
    case 'metrics':{
      const current=launchSettings(r,live(id))
      conversationDialog(current,current.model?normalModel(current):'',rpc)
      break
    }
    case 'switcher':switcher();break
    case 'link':{
      const key=live(activeID)?.key
      if(!key)return
      const items=await rpc({op:'candidates',key})
      if(live(activeID)?.key!==key)return
      if(!items.length){notify(tr('L’outil n’a pas encore enregistré de nouveau fil dans ce dossier.'));break}
      linkDialog(items,async id=>{await rpc({op:'link',key,id});await sync(true);notify(tr('Terminal rattaché au fil.'))})
      break
    }
    case 'theme':{const dark=document.documentElement.dataset.theme!=='dark';store.set('dark',dark);updateTheme(dark);break}
    case 'refresh':
      element.classList.add('spin')
      try{await sync(true);if(!offline)notify(tr('Historiques actualisés'))}finally{element.classList.remove('spin')}
      break
    case 'more':pageSize+=60;drawHome();break
    case 'sort':
      if(state==='active')terminalOrder=({tabs:'date',date:'name',name:'tabs'})[terminalOrder]
      else order=order==='date'?'name':'date'
      drawHome();break
    case 'clear':$('#query').value='';drawHome();$('#query').focus();break
    case 'earlier':await loadMessages('earlier');break
    case 'editHistory':editHistory();break
    case 'removeHistory':
      if(!$('#draft').readOnly){histories.delete(activeID);drawHistory();placeComposer();focusInput()}
      break
    case 'copyMediaPath':
    case 'media':{
      const m=currentMessages.find(msg=>msg.key===element.closest('.msg')?.dataset.mid)
      const i=Number(element.dataset.index)
      if(!m?.media?.[i])break
      if(act==='copyMediaPath')return copyMediaPath(element,m.media[i],cfg.home)
      const {viewer}=await import('./media.js')
      if(proof&&element.isConnected)viewer(m.media,i,cfg.home)
      break
    }
    case 'latest':bottom();break
    case 'new':setSide(false);launch({defaultFolder:thread()?.folder});break
    case 'closeTab':await closeTab(id);break
    case 'askClose':store.set('tabClose',null);drawTabs();drawHome();break
    case 'handoff':
    case 'fork':{
      const handoff=act==='handoff'
      if(!r||element.disabled)return
      element.disabled=true
      element.setAttribute('aria-busy','true')
      try{
        // Relire la dernière réponse avant un transfert, même entre deux actualisations.
        const messages=handoff&&terminal.isRaw()?(await rpc({op:'messages',id,before:null})).messages:currentMessages
        if(!proof||activeID!==id||$('#dialog').open)return
        const m=handoff?messages.findLast(msg=>!msg.partial):
          messages.find(msg=>msg.key===element.closest('.msg')?.dataset.mid)
        if(!m)return notify(tr('Aucun échange disponible pour le relais.'),true)
        const key=m.key
        const fork=await rpc({op:'fork',id,key,handoff})
        if(!proof||activeID!==id||$('#dialog').open)return
        const {target}=fork
        if(target.at!==m.at||target.role!==m.role||target.length!==m.text.length)
          throw Error(handoff?tr('Le fil a changé. Relance le passage de relais.'):tr('Le message de départ a changé. Sélectionne-le à nouveau.'))
        fork.key=key
        const quote=fork.messages.at(-1).text.replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\s+/g,' ')
        fork.quote=quote.length>150?quote.slice(0,149)+'…':quote
        launch({source:launchSettings(r,live(id)),...(handoff?{handoff:fork}:{fork})})
      }finally{
        element.disabled=false
        element.removeAttribute('aria-busy')
      }
      break
    }
    case 'copyMessage':{
      const block=element.closest('.msg')
      await copy(currentMessages.find(m=>m.key===block.dataset.mid)?.text||block.querySelector('.prose').innerText)
      break
    }
    case 'copyCode':await copy(element.closest('.codeTop').nextElementSibling.innerText);break
    case 'copyLink':await copy(location.origin+'/#'+id);break
    case 'star':await rpc({op:'set',id,star:!r.star});await sync(true);notify(r.star?tr('Conversation désépinglée.'):tr('Conversation épinglée.'));break
    case 'rename':otherName(r,async title=>{await rpc({op:'set',id,title});await sync(true)});break
    case 'details':details();break
    case 'freeze':terminal.freeze(true);break
    case 'settings':await settings();break
    case 'permissions':permissions();break
    case 'send':send();break
    case 'stop':stop();break
    case 'stopRun':stop(lives.find(t=>t.key===element.dataset.run)??null);break
    case 'keys':terminal.toggleScreen();break
    case 'hidePanel':terminal.toggleScreen(false);break
    case 'raw':await terminal.setRaw(!terminal.isRaw());break
    case 'devices':
      if(cfg.manageDevices&&!remote)(await import('./remote.js')).manage(rpc)
      break
    case 'lock':
      ask(tr('Verrouiller Relais ?'),remote?tr('Les terminaux resteront ouverts. Les brouillons seront effacés. Ta clé d’accès permettra de revenir.'):tr('Les terminaux continueront de travailler. Les brouillons non envoyés seront effacés. Utilise le lanceur local ou npm start pour rouvrir l’interface.'),tr('Verrouiller'),async()=>{
        await rpc({op:'lock'});lockScreen()
      });break
  }
}

function bind(){
  $('#veil').onclick=()=>setSide(false)
  bindTabOrder()
  new ResizeObserver(fitThreadOptions).observe($('#threadBar'))
  // The tool buttons share this row and can change the width left for tabs.
  const tabsBar=$('#tabs')
  new ResizeObserver(()=>{
    if(!tabsBar.classList.contains('reordering'))tabsBar.querySelector('.selected')?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
  }).observe(tabsBar)
  // La molette et la croix utilisent le même choix, y compris sur un onglet en arrière-plan.
  for(const name of ['mousedown','auxclick'])$('#tabs').addEventListener(name,e=>{
    if(e.button!==1)return
    const link=e.target.closest('.tab')?.querySelector('.openTab')
    if(!link)return
    e.preventDefault()
    if(name==='auxclick')closeTab(link.dataset.id).catch(showError)
  })
  // Ne pas remplacer le texte sous une sélection en cours de copie.
  document.addEventListener('selectionchange',()=>{
    if(!proof||!getSelection()?.isCollapsed)return
    if(deferredHome&&!activeID){deferredHome=false;drawHome()}
    if(deferredMessages&&deferredMessages===activeID){
      deferredMessages=''
      loadMessages('sync').catch(showError)
    }
    if(terminal.isPanel())terminal.refreshScreen()
  })
  document.addEventListener('click',event=>{
    const link=event.target.closest('a[data-id]')
    if(link){
      if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return
      event.preventDefault()
      jump(link.dataset.id)
      return
    }
    const button=event.target.closest('button')
    if(!button||button.disabled)return
    if(button.closest('#preferences')){
      $('#preferences').hidePopover()
      setSide(false)
    }
    if(button.dataset.nav)return gotoHome(button.dataset.nav)
    if(button.dataset.id)return jump(button.dataset.id)
    if(button.dataset.key)return terminal.keypress(button.dataset.key)
    if(button.dataset.act)handle(button.dataset.act,button).catch(showError)
  })
  $('#query').oninput=()=>{clearTimeout(queryTimer);queryTimer=setTimeout(()=>{pageSize=45;drawHome()},65)}
  $('#query').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){clearTimeout(queryTimer);drawHome();const r=$('#history [data-id]');if(r)jump(r.dataset.id)}}
  $('#draft').addEventListener('input',rememberDraft)
  $('#draft').addEventListener('focus',()=>{
    if(mobile())requestAnimationFrame(()=>{
      if(document.activeElement===$('#draft'))$('#compose .editor').scrollIntoView({block:'nearest'})
    })
  })
  $('#draft').addEventListener('keydown',e=>{
    if(e.isComposing)return
    if(e.key==='Enter'&&!e.shiftKey&&(!mobile()||e.ctrlKey||e.metaKey)){
      e.preventDefault();send()
    }
  })
  $('#scroll').onscroll=()=>{if($('#scroll').clientHeight)$('.toEnd').hidden=atEnd()}
  new ResizeObserver(()=>{
    const dock=$('#promptDock')
    if(dock.offsetHeight){
      // Le panneau de questions peut réduire la hauteur du fil.
      if($('.toEnd').hidden)bottom()
      $('.toEnd').style.bottom=(dock.offsetHeight+12)+'px'
      if(document.activeElement===$('#draft'))dock.scrollTop=dock.scrollHeight
    }
  }).observe($('#promptDock'))
  document.addEventListener('keydown',e=>{
    if(!proof||e.isComposing||$('#dialog').open||terminal.isRaw()||e.defaultPrevented)return
    if(e.key==='Escape'){
      if(mobile()&&$('#shell').classList.contains('openSide')){setSide(false);return}
      if(e.target===$('#query'))return
    }
    const edit=e.target.closest('input,textarea,select,[contenteditable]')
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault()
      switcher();return
    }
    if(e.altKey&&e.key.toLowerCase()==='n'){e.preventDefault();launch({defaultFolder:thread()?.folder});return}
    if(e.altKey&&['PageUp','PageDown'].includes(e.key)){
      const all=['historique',...tabs],pos=all.indexOf(activeID||'historique')
      e.preventDefault();go(all[(pos+(e.key==='PageUp'?-1:1)+all.length)%all.length]);return
    }
    if(!live(activeID)||live(activeID).dsh||e.altKey||e.metaKey||e.ctrlKey)return
    if(e.shiftKey&&e.key==='ArrowLeft'&&(!edit||edit===$('#draft')&&!edit.value)){
      e.preventDefault()
      terminal.keypress('shiftLeft')
      return
    }
    if($('#plainScreen')===e.target){
      const map={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',Enter:'enter',Escape:'escape',' ':'space'}
      if(map[e.key]){e.preventDefault();terminal.keypress(map[e.key])}
    }
  })
  window.addEventListener('hashchange',()=>route().catch(showError))
  window.matchMedia('(max-width:880px)').addEventListener('change',resizeSide)
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)return
    terminal.showDefault()
    sync()
    // A background tab may wake after the automatic retries have ended.
    if(thread()?.tool==='dsh'&&!reading)loadMessages('sync').catch(showError)
  })
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
}
async function boot(){
  fillIcons()
  updateTheme(store.get('dark',false))
  const ticket=location.hash.match(/^#ouvrir=([A-Za-z0-9_-]+)$/)?.[1]
  if(ticket&&!remote){
    history.replaceState(null,'','/')
    proof=(await rpc({ticket},'pair')).proof
    store.set('proof',proof)
  }
  if(!proof)return lockScreen()
  const [config,result]=await Promise.all([rpc({op:'config'}),rpc({op:'state'})])
  cfg=config
  alerts.init(cfg)
  $('[data-act=devices]').hidden=remote||!cfg.manageDevices
  if(remote){
    if(!config.remoteUntil||config.remoteUntil<=Date.now())return lockScreen()
    lockTimer=setTimeout(()=>lockScreen(),config.remoteUntil-Date.now())
    connection(false)
  }
  if(cfg.imageLimits){
    const {imageBox}=await import('/images.js')
    pictures=imageBox({limits:cfg.imageLimits,current:()=>activeID,changed:placeComposer,focus:focusInput,
      canAttach:()=>thread()?.tool!=='dsh'||!!live(activeID)?.dsh?.images})
  }
  ingest(result)
  initial=false
  bind()
  $('#gate').hidden=true
  $('#shell').hidden=false
  resizeSide()
  await route()
  let tick=0
  pollTimer=setInterval(()=>{
    ++tick
    if(document.hidden?alerts.watch()&&tick%3===0:lives.length||thread()?.external||remote&&activeID||tick%5===0||offline)sync()
  },1750)
}
window.addEventListener('storage',e=>{
  if(e.key==='relais.proof'&&e.newValue!==e.oldValue)location.reload()
  if(e.key==='relais.tabClose'&&proof&&!initial){
    drawTabs()
    if(!activeID&&state==='active')drawHome()
  }
})
localizePage()
boot().catch(e=>lockScreen(e.message||tr('Ouvre Relais depuis le lanceur du poste.')))
