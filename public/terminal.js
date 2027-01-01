import {tr} from './locale.js'
import { $, keys, notify, copy } from './ui.js'
import {cleanCopy,unpaddedLines,linkLayer,linkedText} from './terminal-text.js'
import {answerStyle,styleActivity,terminalReading} from './terminal-reading.js'

let socket, active, terminal, fit, observer, reconnect, currentProof, listeners
let mode=false, showPanel=false, screen='', lastWait='', lastResize='', n=0
let autoView=false,subscribed=false,ready=false,events
let pending=null,preferredSize,followPanel=true
let links=[],paintLinks,panelLinks=''
let reading,activityStyle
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
function selectedText(panel=false){
  const box=$('#copyText')
  if(panel){
    const text=panelSelection()
    if(!text)return ''
    const range=getSelection().getRangeAt(0).cloneRange()
    range.collapse(true)
    range.setStart(panelText,0)
    return cleanCopy(text,range.toString().split('\n').at(-1))
  }
  if(!box.hidden){
    const start=box.selectionStart
    return cleanCopy(box.value.slice(start,box.selectionEnd),box.value.slice(0,start).split('\n').at(-1))
  }
  return terminal?liveCopy(terminal,terminal.getSelection()):''
}
function liveCopy(term,text){
  const start=term.getSelectionPosition()?.start
  if(!start)return ''
  const prefix=term.buffer.active.getLine(start.y)?.translateToString(false,0,start.x)
  return cleanCopy(text,prefix)
}
const panelText=$('#plainScreen')
function terminalLink({target,href}){
  const link=document.createElement('a')
  link.className='terminalLink'
  link.draggable=false
  link.title=target+'\n'+tr('Clic droit pour copier')
  link.setAttribute('aria-label',target)
  const file=/^\/api\/file\/([\w-]{32})$/.exec(href)
  if(file||/^https?:\/\//i.test(href)){
    link.href=href
    link.target='_blank'
    link.rel='noopener noreferrer'
  }
  link.addEventListener('click',e=>{
    if(terminal?.hasSelection()||panelSelection())return e.preventDefault()
    if(e.isTrusted&&file&&/\.html?$/i.test(target)&&listeners.openHtml(file[1]))return e.preventDefault()
    if(!link.href){
      e.preventDefault()
      notify(tr('Ce fichier est hors du dossier autorisé. Tu peux copier son chemin.'),true)
    }
  })
  return link
}
for(const node of [$('#xterm'),panelText])node.addEventListener('contextmenu',event=>{
  const link=event.target.closest('.terminalLink')
  if(!link||terminal?.hasSelection()||panelSelection())return
  event.preventDefault()
  event.stopPropagation()
  copy(link.getAttribute('aria-label'))
},{capture:true})
// The native context menu and Ctrl+C must use the same text as the buttons.
for(const node of [$('#term'),panelText])node.addEventListener('copy',event=>{
  if(!event.clipboardData)return
  const text=selectedText(node===panelText)
  if(!text)return
  event.clipboardData.setData('text/plain',text)
  event.preventDefault()
  event.stopPropagation()
},{capture:true})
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
  const signature=JSON.stringify(links)
  if((area.textContent!==screen||panelLinks!==signature)&&!panelSelection()){
    const near=area.scrollHeight-area.clientHeight-area.scrollTop<32
    linkedText(area,screen||tr('Le terminal démarre…'),links,terminalLink)
    if(active.dsh&&activityStyle)styleActivity(area,activityStyle)
    panelLinks=signature
    if(near||active.state==='waiting')area.scrollTop=area.scrollHeight
  }
}
export function historyChanged(){
  if(active?.dsh){
    activityStyle=answerStyle($('#messages'),true)
    panelLinks=''
    drawScreen()
  }else reading?.history()
}
function status(){
  if(!mode)return
  const el=$('#termStatus')
  el.dataset.state=ready?active.state:'connecting'
  $('#term').classList.toggle('waiting',active.state==='waiting')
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
  ws.onopen=()=>{if(ws===socket)push({op:'attach',proof:currentProof,key:active.key,links:true})}
  subscribed=false
  ws.onmessage=e=>{
    const m=JSON.parse(e.data)
    if(m.event==='ack'&&ws.posted?.seq===m.seq){
      if(ws===socket&&pending===m.seq)hideClear()
      listeners.onSent(context,ws.posted.text,ws.posted.pictures,ws.posted.draft)
      ws.posted=null
      return
    }
    if(ws!==socket||!active)return
    if(m.event==='screen') {
      const wasWaiting=active.state==='waiting',wasTrust=active.trust
      Object.assign(active,m.live)
      screen=m.lines
      links=m.links||[]
      paintLinks?.(links)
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
      ws.viewId=m.viewId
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
    if(m.event==='links')paintLinks?.(m.links,m.offset)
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
  paintLinks=null
  reading=null
  observer?.disconnect()
  observer=null
  mode=ready=false
  terminal?.dispose()
  terminal=null
  fit=null
  $('#xterm').replaceChildren()
  $('#historyEdge').hidden=true
  freeze(false)
  $('#term').hidden=$('#termHead').hidden=$('#termStatus').hidden=true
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
  activityStyle=null
  links=[]
  panelLinks=''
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
export const viewId=key=>mode&&open()&&active?.key===key?socket.viewId:undefined
export async function setRaw(enable,automatic=false,anchor=null) {
  if(active?.dsh){if(enable)toggleScreen();return}
  autoView=automatic
  if(enable===mode)return
  if(!enable){
    push({op:'view',raw:false})
    removeRaw()
    listeners?.onView()
    listeners?.onChat(anchor)
    return
  }
  if(!active)return
  const context=active
  mode=true
  $('#chat').hidden=true
  $('#term').hidden=$('#termHead').hidden=$('#termStatus').hidden=false
  status()
  listeners.onView()
  try{
    const [{Terminal},{FitAddon}]=await Promise.all([import('/xterm.js'),import('/fit.js'),document.fonts.load('14px Mono'),
      document.fonts.load('700 14px Mono').catch(()=>{}),document.fonts.load('14px Inter').catch(()=>{})])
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
    theme:{background:'#191f23',foreground:'#d6e0e1',cursor:'#86e9ba',selectionBackground:'#93edc8',selectionForeground:'#101e23',selectionInactiveBackground:'#73c3aa',blue:'#96bffc',cyan:'#85d5d9',green:'#95eac3',brightGreen:'#a6f1c8',yellow:'#f2c682',brightYellow:'#ffd396',red:'#ff9d98',brightBlack:'#9eafb3'}})
  fit=new FitAddon()
  terminal.loadAddon(fit)
  // Use one clickable area for both OSC 8 and plain text links.
  terminal.parser.registerOscHandler(8,()=>true)
  terminal.open($('#xterm'))
  reading=terminalReading(terminal,$('#messages'),events.signal)
  paintLinks=linkLayer(terminal,terminalLink,offset=>push({op:'links',offset}),events.signal,reading?.linked)
  paintLinks(links)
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
        if(terminal.hasSelection())copy(selectedText())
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
export function focusTerminal(forMenu=false){
  if(!terminal||!$('#copyText').hidden||$('#dialog').open||matchMedia('(pointer:coarse)').matches)return
  if(forMenu||ready&&!$('#term #compose'))terminal.focus()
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
  const edge=$('#historyEdge')
  const atTop=()=>ready&&term.buffer.active.type==='normal'&&term.modes.mouseTrackingMode==='none'&&
    term.buffer.active.baseY>0&&!term.buffer.active.viewportY&&active.state!=='waiting'&&
    !term.hasSelection()&&$('#copyText').hidden&&!$('#term #compose')&&$('#messages .msg:not(.sending)')
  let start,y,fromTop,lastScroll=0
  term.onScroll(()=>{
    edge.hidden=!atTop()
    lastScroll=performance.now()
  })
  // Only continue across the boundary if a visible line unambiguously
  // identifies a saved message. Never scroll an application's own menus.
  function earlier(explicit){
    if(!atTop()){edge.hidden=true;return false}
    const normalize=s=>s.replace(/\s+/g,' ').trim()
    const saved=[...document.querySelectorAll('#messages .msg:not(.sending) .prose')].map(el=>[el,normalize(el.textContent)])
    for(let i=0;i<Math.min(term.rows,10);i++){
      const line=normalize(term.buffer.active.getLine(i).translateToString(true)).replace(/^[●\u2022⏺›❯>-] +/,'')
      if(line.length<18)continue
      const found=saved.filter(([,text])=>text.includes(line))
      if(found.length!==1)continue
      const item=found[0][0]
      setRaw(false,false,item.closest('details:not([open])')||item.closest('.msg'))
      return true
    }
    if(explicit)setRaw(false)
    return explicit
  }
  edge.addEventListener('click',()=>earlier(true),{signal})
  term.element.addEventListener('wheel',e=>{
    const now=performance.now(),again=now-lastScroll>260
    lastScroll=now
    if(e.deltaY>=0||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||!again||edge.hidden)return
    if(earlier(false)){e.preventDefault();e.stopPropagation()}
  },{capture:true,passive:false,signal})
  area.addEventListener('touchstart',e=>{
    start=e.touches.length===1?e.touches[0]:null
    fromTop=!edge.hidden&&atTop()
    y=start?.clientY
  },{passive:true,signal})
  area.addEventListener('touchmove',e=>{
    if(!start||!ready||e.touches.length!==1||!$('#copyText').hidden)return
    const finger=e.touches[0]
    if(Math.abs(finger.clientY-start.clientY)<6)return
    if(e.cancelable)e.preventDefault()
    if(fromTop&&finger.clientY-start.clientY>54){
      fromTop=false
      if(earlier(false))return
    }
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
    const link=e.target.closest('.terminalLink')
    // Le clic droit envoyé au programme effacerait la sélection avant
    // l'ouverture du menu natif du navigateur. Laisser passer contextmenu.
    if(e.button===2&&(link||term.hasSelection()&&term.modes.mouseTrackingMode!=='none')){
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if(!e.isTrusted||e.button!==0||!link&&(e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||term.modes.mouseTrackingMode==='none'))return
    e.preventDefault()
    e.stopPropagation()
    term.focus()
    press=e
  },{capture:true,signal})
  function resolve(e){
    if(!press)return
    if(e.type==='mousemove'&&!(e.buttons&1)){press=null;return}
    const {clientX,clientY,detail,target}=press
    const drag=Math.hypot(clientX-e.clientX,clientY-e.clientY)>=3
    if(!drag&&e.type==='mousemove')return
    press=null
    if(!ready||!$('#copyText').hidden)return
    if(!drag&&target.closest('.terminalLink')){
      term.clearSelection()
      return
    }
    const select=drag||detail>1,mac=/Mac/.test(navigator.platform)
    area.dispatchEvent(new MouseEvent('mousedown',{view:window,bubbles:true,cancelable:true,
      clientX,clientY,buttons:1,detail,shiftKey:select&&!mac,altKey:select&&mac}))
  }
  document.addEventListener('mousemove',resolve,{capture:true,signal})
  document.addEventListener('mouseup',resolve,{capture:true,signal})
  // En mode "any", un simple survol en allant vers Copier effacerait la sélection.
  area.addEventListener('mousemove',e=>{
    if(!e.buttons&&(term.hasSelection()||e.target.closest('.terminalLink')))e.stopPropagation()
  },{capture:true,signal})
  // xterm peut omettre l'événement si on resélectionne les mêmes cellules.
  document.addEventListener('mouseup',updateCopy,{signal})
  // xterm also selects a textarea for the context menu and Linux middle-click.
  // Only touch its full selection, never an input method's pending text.
  function nativeCopy(){
    const box=term.textarea
    if(!box?.value||box.selectionStart||box.selectionEnd!==box.value.length||!term.hasSelection())return
    if(box.value!==term.getSelection().replace(/\r\n/g,'\n'))return
    const text=liveCopy(term,box.value)
    if(text===box.value)return
    box.value=text
    box.setSelectionRange(0,text.length)
  }
  document.addEventListener('mouseup',nativeCopy,{signal})
  term.element.addEventListener('contextmenu',nativeCopy,{signal})
  window.addEventListener('blur',()=>{press=null},{signal})
}
function updateCopy(){
  const box=$('#copyText'),button=$('#termCopy')
  const selected=box.hidden?terminal?.hasSelection():box.selectionEnd>box.selectionStart
  $('#xterm').classList.toggle('selecting',!!selected)
  button.hidden=!selected
  button.disabled=!selected
  const key=$('#termKeys [data-key=interrupt]')
  if(key){
    key.title=selected?tr('Copier'):tr('Interrompre')
    key.setAttribute('aria-label',key.title)
  }
}
export function freeze(on){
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
    box.value=unpaddedLines(lines.join('')).join('\n').trimEnd()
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
$('#termBack').onclick=()=>freeze(false)
$('#termAll').onclick=()=>{$('#copyText').select();updateCopy()}
$('#termCopy').onmousedown=$('#copyPanel').onmousedown=e=>e.preventDefault()
$('#termCopy').onclick=()=>{
  const value=selectedText()
  if(value)copy(value)
}
$('#copyPanel').onclick=()=>{
  const value=selectedText(true)
  if(value)copy(value)
}
$('#copyText').onselect=updateCopy
$('main').addEventListener('keydown',e=>{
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
    const selected=selectedText(!mode)
    if(selected)return copy(selected)
    if(mode&&terminal.hasSelection())return
  }
  if(!mode&&!showPanel&&!active.dsh)toggleScreen(true)
  push({op:'key',key})
  if(mode)focusTerminal()
  else if(key!=='interrupt')$('#plainScreen').focus({preventScroll:true})
}
export function post(text,pictures=[],draft) {
  if(pending)return
  if(!connected()){notify(tr('Connexion en cours. Ton texte a été conservé.'),true);return}
  pending=++n
  socket.posted={text,seq:pending,pictures,draft}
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
  const target=active
  await setRaw(true)
  if(active!==target||!mode||!terminal)return
  // Closing the dialog restores focus to its opener, even when the terminal is already live.
  if(!$('#copyText').hidden)freeze(false)
  focusTerminal(true)
  push({op:'control',action})
}
