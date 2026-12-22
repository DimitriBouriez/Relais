import {tr} from './locale.js'
import {$,btn,icon,copy} from './ui.js'

export function viewer(items,index){
  const dialog=$('#dialog')
  if(dialog.open)return
  const frame=document.createElement('div')
  frame.className='mediaFrame'
  frame.innerHTML='<header><h2></h2>'+btn('copyPath','copy',tr('Copier le chemin'))+
    btn('zoom','zoom-in',tr('Agrandir'))+btn('cancel','x',tr('Fermer'),'autofocus')+'</header>'+
    '<div class="mediaStage"></div><footer>'+btn('previous','chevron-left',tr('Média précédent'))+
    '<span aria-live="polite"></span>'+btn('next','chevron-right',tr('Média suivant'))+'</footer>'
  const stage=frame.querySelector('.mediaStage'),counter=frame.querySelector('footer span')
  const control=name=>frame.querySelector('[data-act='+name+']')
  const zoom=control('zoom')
  frame.querySelector('footer').hidden=items.length===1
  dialog.replaceChildren(frame)
  dialog.setAttribute('aria-label',tr('Aperçu du fichier'))
  let content
  function release(){
    if(!content)return
    content.onerror=content.onload=content.onloadedmetadata=null
    content.pause?.()
    content.removeAttribute('src')
    content.load?.()
    stage.replaceChildren()
  }
  function magnify(event){
    const r=content.getBoundingClientRect()
    const large=stage.classList.toggle('zoomed')
    if(large){
      const x=event?event.clientX-r.left:r.width/2,y=event?event.clientY-r.top:r.height/2
      const scale=Math.max(2,Math.min(4,content.naturalWidth/r.width))
      content.style.width=Math.round(r.width*scale)+'px'
      stage.scrollLeft=x*scale-stage.clientWidth/2
      stage.scrollTop=y*scale-stage.clientHeight/2
    }else content.style.width=''
    zoom.title=large?tr('Adapter à l’écran'):tr('Agrandir')
    zoom.setAttribute('aria-label',zoom.title)
    zoom.innerHTML=icon(large?'zoom-out':'zoom-in')
  }
  function show(i,play=false){
    release()
    index=(i+items.length)%items.length
    const {name,kind,ref}=items[index],video=kind==='video'
    frame.querySelector('h2').textContent=name
    counter.textContent=(index+1)+' / '+items.length
    stage.className='mediaStage'
    zoom.hidden=true
    zoom.title=tr('Agrandir')
    zoom.setAttribute('aria-label',zoom.title)
    zoom.innerHTML=icon('zoom-in')
    const status=document.createElement('p')
    status.setAttribute('role','status')
    status.textContent=tr('Chargement…')
    content=document.createElement(video?'video':'img')
    content.hidden=true
    stage.replaceChildren(content,status)
    content.onerror=()=>{
      content.hidden=zoom.hidden=true
      status.textContent=tr('Fichier indisponible ou format non pris en charge par ce navigateur.')
      status.hidden=false
    }
    const ready=()=>{
      content.hidden=false
      status.hidden=true
      zoom.hidden=video
    }
    if(video){
      content.controls=content.playsInline=true
      content.preload='metadata'
      content.onloadedmetadata=ready
      content.setAttribute('aria-label',name)
    }else{
      content.alt=name
      content.onload=ready
      content.onclick=magnify
    }
    content.src='/api/media/'+ref
    if(video&&play)content.play().catch(()=>{})
  }
  control('copyPath').onclick=async()=>{
    const {raw}=items[index]
    const ok=await copy(/^file:/i.test(raw)?decodeURIComponent(raw.slice(7)):raw)
    if(ok){
      control('copyPath').innerHTML=icon('check')
      setTimeout(()=>control('copyPath').innerHTML=icon('copy'),1300)
    }
  }
  control('previous').onclick=()=>show(index-1)
  control('next').onclick=()=>show(index+1)
  zoom.onclick=()=>magnify()
  frame.onkeydown=e=>{
    if(e.target.tagName==='VIDEO'||items.length<2||e.altKey||e.ctrlKey||e.metaKey||stage.classList.contains('zoomed'))return
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault()
      show(index+(e.key==='ArrowRight'?1:-1))
    }
  }
  dialog.addEventListener('close',()=>{release();frame.remove()},{once:true})
  dialog.showModal()
  show(index,true)
}
