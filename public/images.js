import {tr} from './locale.js'
import {$,h,icon,btn,notify} from './ui.js'

const accepted=new Set(['image/png','image/jpeg','image/webp'])
export function imageBox({limits,current,changed,canAttach,focus}){
  const drafts=new Map()
  const holder=$('#pictures'), picker=$('#pickImages'), attach=$('[data-act=attach]')
  const receipt=$('#sentPictures')
  let sent
  const editor=$('.editor')
  let chooserID
  const get=id=>drafts.get(id)||[]
  const busy=()=>$('#draft').readOnly||$('#draft').disabled
  function dismiss(){
    if(sent)for(const item of sent)URL.revokeObjectURL(item.url)
    sent=null
    receipt.replaceChildren()
    receipt.hidden=true
  }
  function remove(id,chosen,keepPreview=false){
    if(keepPreview&&current()===id&&chosen.every(item=>get(id).includes(item))){
      dismiss()
      // The first reply can replace the temporary ID. The app dismisses
      // this preview when leaving the thread or changing the live terminal.
      sent=chosen
      receipt.innerHTML='<span>'+tr('Dernier envoi')+'</span>'+chosen.map(thumb).join('')+
        btn('dismissImages','x',tr('Masquer l’aperçu'))
    }
    const keep=[]
    for(const entry of get(id)) {
      if(chosen.includes(entry)){
        if(!sent?.includes(entry))URL.revokeObjectURL(entry.url)
      }
      else keep.push(entry)
    }
    if(keep.length)drafts.set(id,keep)
    else drafts.delete(id)
    if(current()===id)draw()
  }
  function thumb({url},i){
    const label='Image '+(i+1)
    return '<button type="button" class="thumb" title="'+tr('Agrandir')+' '+label.toLowerCase()+'" data-zoom="'+i+'">'+
      '<img src="'+h(url)+'" alt="'+label+'"></button>'
  }
  function draw(){
    const items=get(current())
    if(sent&&items.length)dismiss()
    receipt.hidden=!sent
    holder.hidden=!items.length
    attach.hidden=!canAttach()
    attach.disabled=$('#draft').disabled||items.length>=limits.count
    if(holder.children.length!==items.length||items.some(({url},i)=>holder.children[i].querySelector('img').src!==url))
      holder.innerHTML=items.map((entry,i)=>'<div class="picture">'+thumb(entry,i)+
        btn('detachImage','x',tr('Retirer')+' image '+(i+1),'data-remove="'+i+'"')+'</div>').join('')
    changed()
  }
  function add(files,id=current()){
    if(!id||current()!==id||!files.length)return
    if(!canAttach())return notify(tr('Cette session DSH n’accepte pas les images.'),true)
    if(busy())return notify(tr('Le champ de saisie n’est pas encore disponible.'),true)
    const previous=get(id)
    if(files.some(f=>!accepted.has(f.type)||!f.size))return notify(tr('Choisis une image PNG, JPEG ou WebP.'),true)
    if(previous.length+files.length>limits.count)return notify(tr('Jusqu’à')+' '+limits.count+' '+tr('images par message.'),true)
    const total=[...previous.map(p=>p.file),...files].reduce((n,f)=>n+f.size,0)
    if(total>limits.bytes)return notify(tr('Les images dépassent')+' '+limits.bytes/1048576+' '+tr('Mo au total.'),true)
    const next=files.map(file=>({file,url:URL.createObjectURL(file)}))
    drafts.set(id,[...previous,...next])
    draw()
    $('#draft').focus({preventScroll:true})
    holder.scrollIntoView({block:'nearest'})
  }
  function zoom(item,position){
    const d=$('#dialog')
    d.setAttribute('aria-label',tr('Aperçu de la capture'))
    d.innerHTML='<header><h2>Image '+(position+1)+'</h2>'+btn('cancel','x',tr('Fermer'))+'</header>'+
      '<div class="largePicture"><img alt="'+tr('Aperçu de la capture')+'" src="'+h(item.url)+'"></div>'
    d.showModal()
  }
  receipt.onclick=e=>{
    const button=e.target.closest('button')
    if(!sent||!button)return
    if(button.dataset.zoom!==undefined)zoom(sent[+button.dataset.zoom],+button.dataset.zoom)
    else {dismiss();focus()}
  }
  holder.onclick=e=>{
    const button=e.target.closest('button')
    if(!button||busy())return
    const id=current()
    if(button.dataset.remove!==undefined){
      remove(id,[get(id)[+button.dataset.remove]])
      focus()
    }
    if(button.dataset.zoom!==undefined)zoom(get(id)[+button.dataset.zoom],+button.dataset.zoom)
  }
  attach.onclick=()=>{if(!busy()){chooserID=current();picker.click()}}
  picker.onchange=()=>{add([...picker.files],chooserID);picker.value=''}
  document.addEventListener('paste',e=>{
    if(!current()||$('#shell').hidden||$('#dialog').open||!$('#copyText').hidden||!e.clipboardData)return
    const files=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'))
    if(!files.length)return
    e.preventDefault()
    e.stopImmediatePropagation()
    add(files)
  },true)
  const hasFiles=e=>e.dataTransfer?.types.includes('Files')
  document.addEventListener('dragover',e=>{
    if(!hasFiles(e))return
    e.preventDefault()
    if(current()&&canAttach()&&!$('#dialog').open&&$('#copyText').hidden&&!busy())editor.classList.add('dropping')
  })
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)editor.classList.remove('dropping')})
  document.addEventListener('drop',e=>{
    editor.classList.remove('dropping')
    if(!hasFiles(e))return
    e.preventDefault()
    if(current()&&!$('#dialog').open&&$('#copyText').hidden&&!$('#shell').hidden)add([...e.dataTransfer.files])
  })
  return {draw,get,remove,drafts,dismiss,clear(){
    dismiss()
    for(const entries of drafts.values())for(const item of entries)URL.revokeObjectURL(item.url)
    drafts.clear()
    holder.replaceChildren()
    holder.hidden=true
    picker.value=''
  }}
}
