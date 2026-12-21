import {tr} from './locale.js'
import { $, keys, notify, icon, label } from './ui.js'

let socket, active, terminal, fit, observer, reconnect, currentProof, listeners
let mode=false, showPanel=false, screen='', lastWait='', lastResize='', n=0
let pending=null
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
  if(!terminal||!mode||!$('#xterm').clientWidth)return
  try { fit.fit() }catch{return}
  const resized=terminal.cols+':'+terminal.rows
  if(lastResize!==resized) {
    lastResize=resized
    push({op:'resize',...size()})
  }
}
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
function attach(){
  clearTimeout(reconnect)
  if(!active)return
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/socket')
  socket=ws
  const context=active
  ws.onopen=()=>{if(ws===socket)push({op:'attach',proof:currentProof,key:active.key})}
  let first=true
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
      if(!active.dsh&&m.live.state==='waiting'&&(!wasWaiting||wasTrust!==active.trust||lastWait!==active.key)){
        lastWait=active.key
        showPanel=true
        listeners.onView()
      }else if(wasTrust&&!active.trust&&showPanel&&active.state!=='waiting'){
        showPanel=false
        listeners.onView()
      }
      if(first&&mode)push({op:'view',raw:true,...size()})
      first=false
      drawScreen()
      listeners.onState(active)
    }
    if(m.event==='replay'&&terminal&&mode){terminal.reset();terminal.write(m.value,()=>{recalc();terminal.focus()})}
    if(m.event==='data'&&terminal&&mode)terminal.write(m.value)
    if(m.event==='exit'){listeners.onExit(m);socket=null;detach()}
    if(m.event==='detached'){setRaw(false);notify(tr('Terminal affiché dans un autre onglet.'))}
    if(m.event==='error'){ws.posted=null;hideClear();notify(tr(m.error),true);if(!active.dsh)toggleScreen(true,!active.trust)}
  }
  ws.onclose=e=>{
    if(ws!==socket||!active)return
    hideClear()
    if(e.code===4001){listeners.onLock();return}
    if(e.code===4003){detach();listeners.onRestricted();return}
    if(e.code===4004){listeners.onExit();return}
    listeners.offline()
    reconnect=setTimeout(attach,1300)
  }
}
export function connect(session,proof,callbacks) {
  if(session?.key===active?.key&&active)return
  detach()
  if(!session)return
  listeners=callbacks
  currentProof=proof
  active={...session}
  $('#interaction').classList.toggle('dsh',!!active.dsh)
  $('#interaction [data-act=raw]').hidden=$('#inlineKeys').hidden=!!active.dsh
  $('#inlineKeys').innerHTML=$('#termKeys').innerHTML=keys(active.tool==='codex')
  $('#termHead').innerHTML='<b>'+icon('square-terminal',17)+label(active)+'</b><button data-act="raw">'+icon('messages-square',16)+' '+tr('Voir le fil')+'</button>'
  attach()
}
function removeRaw(){
  observer?.disconnect()
  observer=null
  terminal?.dispose()
  terminal=null
  fit=null
  $('#xterm').replaceChildren()
  mode=false
  $('#term').hidden=true
  $('#chat').hidden=false
  lastResize=''
}
export function detach(){
  clearTimeout(reconnect)
  if(socket){const old=socket;socket=null;old.close()}
  removeRaw()
  lastWait=''
  screen=''
  active=null
  currentProof=null
  hideClear()
  showPanel=false
  $('#interaction').hidden=true
  $('#plainScreen').textContent=''
}
export const isRaw=()=>mode
export const isPanel=()=>showPanel
export const refreshScreen=drawScreen
export const connected=()=>!!active&&open()
export const terminalKey=()=>active?.key
export async function setRaw(enable) {
  if(active?.dsh){if(enable)toggleScreen();return}
  if(enable===mode)return
  if(!enable){
    push({op:'view',raw:false})
    removeRaw()
    listeners?.onView()
    listeners?.onChat()
    return
  }
  if(!active)return
  const key=active.key
  const [{Terminal},{FitAddon}]=await Promise.all([import('/xterm.js'),import('/fit.js'),document.fonts.load('14px Mono')])
  if(!active||active.key!==key||terminal)return
  mode=true
  $('#chat').hidden=true
  $('#term').hidden=false
  terminal=new Terminal({fontSize:matchMedia('(max-width:680px)').matches?12:14,fontFamily:'Mono,monospace',
    scrollback:3000,lineHeight:1.16,cursorBlink:true,allowProposedApi:false,allowTransparency:false,
    theme:{background:'#14191e',foreground:'#e6ebf0',cursor:'#86e9ba',selectionBackground:'#354d57',blue:'#7daff9',cyan:'#6ed5ed',green:'#98d990',red:'#ff8d8d',brightBlack:'#93a2b3'}})
  fit=new FitAddon()
  terminal.loadAddon(fit)
  terminal.open($('#xterm'))
  terminal.attachCustomKeyEventHandler(e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='v')return false
    if(e.type==='keydown'&&e.shiftKey&&e.key==='ArrowLeft') {
      e.preventDefault()
      push({op:'key',key:'shiftLeft'})
      return false
    }
    if(e.type==='keydown'&&e.ctrlKey&&e.key.toLowerCase()==='c'&&terminal.hasSelection()){
      e.preventDefault()
      navigator.clipboard.writeText(terminal.getSelection()).catch(()=>notify(tr('Copie indisponible.'),true))
      return false
    }
    return true
  })
  terminal.onData(data=>push({op:'input',data}))
  fit.fit()
  push({op:'view',raw:true,...size()})
  observer=new ResizeObserver(()=>requestAnimationFrame(recalc))
  observer.observe($('#xterm'))
  listeners.onView()
  terminal.focus()
}
export function toggleScreen(on=!showPanel,focus=true){
  showPanel=on
  drawScreen()
  if(on&&focus)$('#plainScreen').focus({preventScroll:true})
  if(on)$('#plainScreen').scrollTop=$('#plainScreen').scrollHeight
  listeners?.onView()
}
export function keypress(key){
  if(!active||!open())return notify(tr('Le terminal doit être ouvert.'),true)
  if(!mode&&!showPanel&&!active.dsh)toggleScreen(true)
  push({op:'key',key})
  if(mode)terminal.focus()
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
  push({op:'control',action})
}
