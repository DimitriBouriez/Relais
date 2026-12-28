import {tr} from './locale.js'
import { $, keys, notify, copy } from './ui.js'

let socket, active, terminal, fit, observer, reconnect, currentProof, listeners
let mode=false, showPanel=false, screen='', lastWait='', lastResize='', n=0
let autoView=false,subscribed=false,ready=false,events
let pending=null,preferredSize,followPanel=true
try{
  const saved=Number(localStorage.getItem('relais.terminalSize'))
  if(Number.isInteger(saved)&&saved>=10&&saved<=22)preferredSize=saved
}catch{}
const fontSize=()=>preferredSize??(matchMedia('(max-width:680px)').matches?12:15)
const size=()=>({cols:terminal?.cols||110,rows:terminal?.rows||30})
const open=()=>socket?.readyState===WebSocket.OPEN
function push(obj) {
  if(!open())return false
  socket.send(JSON.stringify(obj))
  return true
}
function hideClear() {
  pending=null
  $('#draft').readOnly=false
  $('#compose').removeAttribute('aria-busy')
}
function recalc() {
  if(!terminal||!mode||!$('#xterm').clientWidth||!$('#xterm').clientHeight)return
  // Conserver les mêmes dimensions que le PTY, même quand le clavier réduit la fenêtre.
  const wanted=fontSize()
  let px=wanted
  for(;px>=10;px--){
    if(terminal.options.fontSize!==px)terminal.options.fontSize=px
    const box=fit.proposeDimensions()
    if(!box)return
    if(px===10||box.cols>=28&&box.rows>=8){
      terminal.resize(Math.max(28,Math.min(300,box.cols)),Math.max(8,Math.min(120,box.rows)))
      break
    }
  }
  $('#termReset').textContent=px
  $('#termSmaller').disabled=px<=10
  $('#termLarger').disabled=px>=22||px<wanted
  const resized=terminal.cols+':'+terminal.rows
  if(ready&&lastResize!==resized) {
    lastResize=resized
    push({op:'resize',...size()})
  }
}
function panelSelection(){
  const s=getSelection(),area=$('#plainScreen')
  return showPanel&&s&&!s.isCollapsed&&area.contains(s.anchorNode)&&area.contains(s.focusNode)?s.toString():''
}
const panelText=$('#plainScreen')
panelText.addEventListener('scroll',()=>{
  if(panelText.clientHeight)followPanel=panelText.scrollHeight-panelText.clientHeight-panelText.scrollTop<32
})
new ResizeObserver(()=>{
  if(active?.dsh&&showPanel&&followPanel&&!panelSelection())panelText.scrollTop=panelText.scrollHeight
}).observe(panelText)
function drawScreen(){
  const panel=$('#interaction')
  panel.hidden=!showPanel||!active
  if(panel.hidden)return
  const area=$('#plainScreen')
  panel.classList.toggle('trust',!!active.trust)
  $('#questionLabel').textContent=active.trust?tr('Faire confiance à ce dossier ?'):active.dsh?tr('Activité DSH'):active.attention?tr('Question en attente'):active.state==='waiting'?tr('Le terminal attend une réponse'):tr('Écran du terminal')
  if(area.textContent!==screen&&!(getSelection()?.toString()&&area.contains(getSelection()?.anchorNode))){
    const near=area.scrollHeight-area.clientHeight-area.scrollTop<32
    area.textContent=screen||tr('Le terminal démarre…')
    if(near||active.state==='waiting')area.scrollTop=area.scrollHeight
  }
}
function status(){
  if(!mode)return
  const el=$('#termStatus')
  el.dataset.state=ready?active.state:'connecting'
  const caption=!ready?tr('Démarrage…'):active.state==='waiting'?tr('Réponse attendue'):tr('En direct')
  if(el.textContent!==caption)el.textContent=caption
  $('#termSelect').disabled=!ready
  $('#termKeys').inert=!ready||!$('#copyText').hidden
}
function requestView(){
  if(!mode||!terminal||!subscribed)return
  lastResize=terminal.cols+':'+terminal.rows
  push({op:'view',raw:true,automatic:autoView,...size()})
}
function attach(){
  clearTimeout(reconnect)
  if(!active)return
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/socket')
  socket=ws
  const context=active
  ws.onopen=()=>{if(ws===socket)push({op:'attach',proof:currentProof,key:active.key})}
  subscribed=false
  ws.onmessage=e=>{
    const m=JSON.parse(e.data)
    if(m.event==='ack'&&ws.posted?.seq===m.seq){
      if(ws===socket&&pending===m.seq)hideClear()
      listeners.onSent(context,ws.posted.text,ws.posted.pictures)
      ws.posted=null
      return
    }
    if(ws!==socket||!active)return
    if(m.event==='screen') {
      const wasWaiting=active.state==='waiting',wasTrust=active.trust
      Object.assign(active,m.live)
      screen=m.lines
      if(active.dsh&&autoView&&screen.trim().includes('\n')){
        // ACP n'a pas d'écran natif. Montrer l'activité dès la première sortie.
        toggleScreen(true,false)
      }else if(!active.dsh&&m.live.state==='waiting'&&(!wasWaiting||wasTrust!==active.trust||lastWait!==active.key)){
        lastWait=active.key
        showPanel=true
        listeners.onView()
      }else if(wasTrust&&!active.trust&&showPanel&&active.state!=='waiting'){
        showPanel=false
        listeners.onView()
      }
      if(!subscribed){subscribed=true;requestView()}
      status()
      drawScreen()
      listeners.onState(active)
    }
    if(m.event==='replay'&&terminal&&mode){
      const current=terminal
      current.reset()
      current.write(m.value,()=>{
        if(current!==terminal||ws!==socket||!open())return
        ready=true
        recalc()
        status()
        focusTerminal()
      })
    }
    if(m.event==='data'&&terminal&&mode)terminal.write(m.value)
    if(m.event==='exit'){listeners.onExit(m);socket=null;detach()}
    if(m.event==='detached'){setRaw(false);notify(tr('Terminal affiché dans un autre onglet.'))}
    if(m.event==='error'){ws.posted=null;hideClear();notify(tr(m.error),true);if(!active.dsh)toggleScreen(true,!active.trust)}
  }
  ws.onclose=e=>{
    if(ws!==socket||!active)return
    ready=subscribed=false
    if(mode)autoView=true
    status()
    hideClear()
    if(e.code===4001){listeners.onLock();return}
    if(e.code===4003){detach();listeners.onRestricted();return}
    if(e.code===4004){listeners.onExit();return}
    listeners.offline()
    reconnect=setTimeout(attach,1300)
  }
}
export function connect(session,proof,callbacks,preferTerminal) {
  if(session?.key===active?.key&&active)return
  detach()
  if(!session)return
  listeners=callbacks
  currentProof=proof
  active={...session}
  $('#interaction').classList.toggle('dsh',!!active.dsh)
  $('#interaction [data-act=raw]').hidden=$('#inlineKeys').hidden=!!active.dsh
  $('#inlineKeys').innerHTML=$('#termKeys').innerHTML=keys(active.tool==='codex')
  attach()
  autoView=preferTerminal
  showDefault()
}
export function showDefault(){
  if(autoView&&active&&!active.dsh&&!mode&&!document.hidden)setRaw(true,true)
}
function removeRaw(){
  events?.abort()
  events=null
  observer?.disconnect()
  observer=null
  mode=ready=false
  terminal?.dispose()
  terminal=null
  fit=null
  $('#xterm').replaceChildren()
  freeze(false)
  $('#term').hidden=true
  $('#chat').hidden=false
  lastResize=''
}
export function detach(){
  clearTimeout(reconnect)
  autoView=subscribed=false
  if(socket){const old=socket;socket=null;old.close()}
  removeRaw()
  lastWait=''
  screen=''
  active=null
  currentProof=null
  hideClear()
  showPanel=false
  $('#interaction').hidden=true
  $('#copyPanel').hidden=true
  $('#plainScreen').textContent=''
}
export const isRaw=()=>mode
export const isPanel=()=>showPanel
export const refreshScreen=drawScreen
export const connected=()=>!!active&&open()
export const terminalKey=()=>active?.key
export async function setRaw(enable,automatic=false) {
  if(active?.dsh){if(enable)toggleScreen();return}
  autoView=automatic
  if(enable===mode)return
  if(!enable){
    push({op:'view',raw:false})
    removeRaw()
    listeners?.onView()
    listeners?.onChat()
    return
  }
  if(!active)return
  const context=active
  mode=true
  $('#chat').hidden=true
  $('#term').hidden=false
  status()
  listeners.onView()
  try{
    const [{Terminal},{FitAddon}]=await Promise.all([import('/xterm.js'),import('/fit.js'),document.fonts.load('14px Mono')])
    if(active!==context||!mode||terminal)return
    mount(Terminal,FitAddon)
  }catch{
    if(active!==context||!mode)return
    setRaw(false)
    notify(tr('Terminal indisponible.'),true)
  }
}
function mount(Terminal,FitAddon){
  events=new AbortController()
  terminal=new Terminal({fontSize:fontSize(),fontFamily:'Mono,monospace',
    scrollback:3000,lineHeight:1.22,cursorBlink:true,minimumContrastRatio:4.5,allowProposedApi:false,allowTransparency:false,
    altClickMovesCursor:false,macOptionClickForcesSelection:true,
    theme:{background:'#14191e',foreground:'#e6ebf0',cursor:'#86e9ba',selectionBackground:'#93edc8',selectionForeground:'#101e23',selectionInactiveBackground:'#73c3aa',blue:'#7daff9',cyan:'#6ed5ed',green:'#98d990',red:'#ff8d8d',brightBlack:'#93a2b3'}})
  fit=new FitAddon()
  terminal.loadAddon(fit)
  terminal.open($('#xterm'))
  selectOnDrag(terminal,events.signal)
  scrollOnTouch(terminal,events.signal)
  terminal.onSelectionChange(updateCopy)
  terminal.attachCustomKeyEventHandler(e=>{
    if(!ready||!$('#copyText').hidden)return false
    const ctrl=e.ctrlKey||e.metaKey
    if(ctrl&&e.key.toLowerCase()==='v')return false
    if(ctrl&&(e.key.toLowerCase()==='c'||e.key==='Insert')&&(terminal.hasSelection()||e.shiftKey||e.metaKey)){
      // Laisser le navigateur déclencher l'événement copy de xterm, même si
      // l'accès direct au presse-papiers lui est refusé.
      if(!e.shiftKey&&e.key.toLowerCase()==='c')return false
      if(e.type==='keydown'){
        e.preventDefault()
        if(terminal.hasSelection())copy(terminal.getSelection())
      }
      return false
    }
    if(e.type==='keydown'&&e.shiftKey&&e.key==='ArrowLeft') {
      e.preventDefault()
      push({op:'key',key:'shiftLeft'})
      return false
    }
    return true
  })
  terminal.onData(data=>{if(ready)push({op:'input',data})})
  terminal.onBinary(data=>{if(ready)push({op:'input',data,mouse:true})})
  recalc()
  requestView()
  observer=new ResizeObserver(()=>requestAnimationFrame(recalc))
  observer.observe($('#xterm'))
}
function focusTerminal(){
  if(ready&&$('#copyText').hidden&&!$('#dialog').open&&!matchMedia('(pointer:coarse)').matches)terminal.focus()
}
function zoom(by){
  if(!terminal)return
  preferredSize=by?terminal.options.fontSize+by:undefined
  try{
    if(by)localStorage.setItem('relais.terminalSize',preferredSize)
    else localStorage.removeItem('relais.terminalSize')
  }catch{}
  recalc()
  focusTerminal()
}

function scrollOnTouch(term,signal){
  const area=term.element.querySelector('.xterm-screen')
  let start,y
  area.addEventListener('touchstart',e=>{
    start=e.touches.length===1?e.touches[0]:null
    y=start?.clientY
  },{passive:true,signal})
  area.addEventListener('touchmove',e=>{
    if(!start||!ready||e.touches.length!==1||!$('#copyText').hidden)return
    const finger=e.touches[0]
    if(Math.abs(finger.clientY-start.clientY)<6)return
    if(e.cancelable)e.preventDefault()
    const mouse=['vt200','drag','any'].includes(term.modes.mouseTrackingMode)
    const step=area.clientHeight/term.rows
    if(!step)return
    const lines=Math.trunc((y-finger.clientY)/step)
    if(!lines)return
    y-=lines*step
    // L'écran plein est souvent géré par l'outil. Ne jamais simuler des flèches
    // sur les menus qui ne demandent pas la souris.
    if(!mouse)return term.scrollLines(lines)
    for(let i=0;i<Math.min(6,Math.abs(lines));i++){
      area.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
        clientX:start.clientX,clientY:start.clientY,deltaMode:WheelEvent.DOM_DELTA_LINE,deltaY:Math.sign(lines)}))
    }
  },{passive:false,signal})
  for(const name of ['touchend','touchcancel'])area.addEventListener(name,()=>{start=null},{signal})
}

// Certaines applications captent la souris. Distinguer clic et glissement
// avant de leur envoyer quoi que ce soit, puis laisser xterm gérer la sélection.
function selectOnDrag(term,signal){
  const area=term.element.querySelector('.xterm-screen')
  let press
  area.addEventListener('mousedown',e=>{
    // Le clic droit envoyé au programme effacerait la sélection avant
    // l'ouverture du menu natif du navigateur. Laisser passer contextmenu.
    if(e.button===2&&term.hasSelection()&&term.modes.mouseTrackingMode!=='none'){
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if(!e.isTrusted||e.button!==0||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||term.modes.mouseTrackingMode==='none')return
    e.preventDefault()
    e.stopPropagation()
    term.focus()
    press=e
  },{capture:true,signal})
  function resolve(e){
    if(!press)return
    if(e.type==='mousemove'&&!(e.buttons&1)){press=null;return}
    const {clientX,clientY,detail}=press
    const drag=Math.hypot(clientX-e.clientX,clientY-e.clientY)>=3
    if(!drag&&e.type==='mousemove')return
    press=null
    if(!ready||!$('#copyText').hidden)return
    const select=drag||detail>1,mac=/Mac/.test(navigator.platform)
    area.dispatchEvent(new MouseEvent('mousedown',{view:window,bubbles:true,cancelable:true,
      clientX,clientY,buttons:1,detail,shiftKey:select&&!mac,altKey:select&&mac}))
  }
  document.addEventListener('mousemove',resolve,{capture:true,signal})
  document.addEventListener('mouseup',resolve,{capture:true,signal})
  // En mode "any", un simple survol en allant vers Copier effacerait la sélection.
  area.addEventListener('mousemove',e=>{
    if(!e.buttons&&term.hasSelection())e.stopPropagation()
  },{capture:true,signal})
  // xterm peut omettre l'événement si on resélectionne les mêmes cellules.
  document.addEventListener('mouseup',updateCopy,{signal})
  window.addEventListener('blur',()=>{press=null},{signal})
}
function updateCopy(){
  const box=$('#copyText'),button=$('#termCopy')
  const selected=box.hidden?terminal?.hasSelection():box.selectionEnd>box.selectionStart
  button.hidden=box.hidden&&!selected
  button.disabled=!selected
  const key=$('#termKeys [data-key=interrupt]')
  if(key){
    key.title=selected?tr('Copier'):tr('Interrompre')
    key.setAttribute('aria-label',key.title)
  }
}
function freeze(on){
  const box=$('#copyText')
  if(on&&(!ready||!terminal))return
  $('#xterm').inert=on
  $('#termKeys').inert=on||!ready
  $('#termStatus').hidden=$('#termZoom').hidden=$('#termSelect').hidden=on
  $('#termAll').hidden=$('#termBack').hidden=box.hidden=!on
  if(on){
    // Seul le tampon affiché est lisible. Les retours visuels ne coupent pas les chemins.
    const b=terminal.buffer.active,lines=[]
    for(let i=0;i<b.length;i++){
      const line=b.getLine(i)
      if(i&&!line.isWrapped)lines.push('\n')
      lines.push(line.translateToString(!b.getLine(i+1)?.isWrapped))
    }
    box.value=lines.join('').trimEnd()
    box.style.fontSize=terminal.options.fontSize+'px'
    box.focus({preventScroll:true})
    box.setSelectionRange(0,0)
    box.scrollTop=b.viewportY===b.baseY?box.scrollHeight:b.viewportY*parseFloat(getComputedStyle(box).lineHeight)
  }else{
    box.value=''
    focusTerminal()
  }
  updateCopy()
}
$('#termSmaller').onclick=()=>zoom(-1)
$('#termReset').onclick=()=>zoom(0)
$('#termLarger').onclick=()=>zoom(1)
$('#termSelect').onclick=()=>freeze(true)
$('#termBack').onclick=()=>freeze(false)
$('#termAll').onclick=()=>{$('#copyText').select();updateCopy()}
$('#termCopy').onmousedown=$('#copyPanel').onmousedown=e=>e.preventDefault()
$('#termCopy').onclick=()=>{
  const box=$('#copyText')
  const value=box.hidden?terminal?.getSelection():box.value.slice(box.selectionStart,box.selectionEnd)
  if(value)copy(value)
}
$('#copyPanel').onclick=()=>{
  const value=panelSelection()
  if(value)copy(value)
}
$('#copyText').onselect=updateCopy
$('#term').addEventListener('keydown',e=>{
  if(!$('#copyText').hidden&&e.key==='Escape'){e.preventDefault();freeze(false)}
})
document.addEventListener('selectionchange',()=>{
  if(showPanel&&!mode)$('#copyPanel').hidden=!panelSelection()
  if(!$('#copyText').hidden)updateCopy()
})
export function toggleScreen(on=!showPanel,focus=true){
  if(active?.dsh)autoView=false
  followPanel=true
  showPanel=on
  $('#copyPanel').hidden=true
  drawScreen()
  if(on&&focus)$('#plainScreen').focus({preventScroll:true})
  if(on)$('#plainScreen').scrollTop=$('#plainScreen').scrollHeight
  listeners?.onView()
  if(active?.dsh&&!on)listeners?.onChat()
}
export function keypress(key){
  if(!active||!open())return notify(tr('Le terminal doit être ouvert.'),true)
  if(mode&&(!ready||!$('#copyText').hidden))return
  if(key==='interrupt'){
    const selected=mode?terminal.getSelection():panelSelection()
    if(selected)return copy(selected)
    if(mode&&terminal.hasSelection())return
  }
  if(!mode&&!showPanel&&!active.dsh)toggleScreen(true)
  push({op:'key',key})
  if(mode)focusTerminal()
  else if(key!=='interrupt')$('#plainScreen').focus({preventScroll:true})
}
export function post(text,pictures=[]) {
  if(pending)return
  if(!connected()){notify(tr('Connexion en cours. Ton texte a été conservé.'),true);return}
  pending=++n
  socket.posted={text,seq:pending,pictures}
  $('#draft').readOnly=true
  const data={op:'message',text,seq:pending}
  if(pictures.length){
    $('#compose').setAttribute('aria-busy','true')
    const files=pictures.map(p=>p.file)
    const header=JSON.stringify({...data,sizes:files.map(f=>f.size)})+'\n'
    try{socket.send(new Blob([header,...files]))}
    catch{socket.posted=null;hideClear();notify(tr('Envoi impossible. Les images restent dans le brouillon.'),true)}
  }else push(data)
}
export async function nativeMenu(action) {
  if(!connected())return notify(tr('Terminal indisponible.'),true)
  if(active.state==='waiting') {toggleScreen(true);return notify(tr('Réponds d’abord à la question affichée.'))}
  await setRaw(true)
  if(mode&&terminal)push({op:'control',action})
}
