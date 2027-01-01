// Read formatting hints from the current thread. Never put transcript text or
// markup in the terminal. The PTY remains the only source of displayed cells.
export function answerStyle(messages,activity=false){
  let text=''
  const bold=[]
  const blocks=messages.querySelectorAll('.msg.assistant .prose :is(p,li,h1,h2,h3,h4,h5,h6)')
  for(let i=blocks.length-1;i>=0&&text.length<64000&&i>=blocks.length-300;i--){
    const block=blocks[i]
    if(block.querySelector('code,pre,a,button,li,p')||block.closest('table,blockquote')||block.textContent.length>8000)continue
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT)
    let node
    while(node=walker.nextNode()){
      if(node.nodeName==='BR')text+='\n'
      if(node.nodeType!==3)continue
      const strong=node.parentElement.closest('strong,h1,h2,h3,h4,h5,h6')
      const mark=activity&&strong?.tagName==='STRONG'?'**':''
      const part=mark+node.data.replace(/\xa0/g,' ')+mark
      if(strong)bold.push([text.length,text.length+part.length])
      text+=part
    }
    text+='\n'
  }
  return line=>{
    const start=line.match(/^ *(?:[●\u2022⏺-] +)?/)[0].length
    const body=line.slice(start).trimEnd().replace(/\xa0/g,' ')
    if(body.length<6||!/\p{L}/u.test(body)||/^(?:[$>›❯]|[+-] )| {3}|https?:|[/\\]|[|{}<>]/i.test(body))return
    const at=text.indexOf(body)
    if(at<0||text.indexOf(body,at+1)!==-1)return
    const end=at+body.length
    if((at&&text[at-1]!=='\n'||text[end]!=='\n')&&(body.length<20||!body.includes(' ')))return
    return {start,end:start+body.length,bold:bold.filter(([a,b])=>b>at&&a<end).map(([a,b])=>[a-at+start,b-at+start])}
  }
}

function styled(value,style,offset=0){
  const out=document.createDocumentFragment()
  let pos=0
  function add(from,to,strong){
    const a=Math.max(pos,from-offset,style.start-offset),b=Math.min(to-offset,style.end-offset,value.length)
    if(b<=a)return
    if(pos<a)out.append(value.slice(pos,a))
    const part=document.createElement(strong?'b':'span')
    part.className='answerText'
    part.textContent=value.slice(a,b)
    out.append(part)
    pos=b
  }
  for(const [a,b] of style.bold){
    add(style.start,a,false)
    add(a,b,true)
  }
  add(style.start,style.end,false)
  if(pos<value.length)out.append(value.slice(pos))
  return out
}

// ACP activity has browser selection and no terminal grid. Leave links alone.
export function styleActivity(area,match){
  for(const node of [...area.childNodes]){
    if(node.nodeType!==3)continue
    const out=document.createDocumentFragment()
    let changed=false
    for(const [i,line] of node.data.split('\n').entries()){
      if(i)out.append('\n')
      const style=match(line)
      if(style)changed=true
      out.append(style?styled(line,style):line)
    }
    if(changed)node.replaceWith(out)
  }
}

// Translate the pointer on a proportional line back to the original cell.
// Each eligible character is exactly one UTF-16 unit and one terminal cell.
function column(row,x){
  const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT)
  const range=document.createRange()
  let part,pos=0
  while(part=walker.nextNode()){
    range.selectNodeContents(part)
    if(x>=range.getBoundingClientRect().right){pos+=part.length;continue}
    let start=0,end=part.length-1
    while(start<end){
      const mid=(start+end)>>1
      range.setStart(part,mid)
      range.setEnd(part,mid+1)
      if(x<range.getBoundingClientRect().right)end=mid
      else start=mid+1
    }
    range.setStart(part,start)
    range.setEnd(part,start+1)
    const r=range.getBoundingClientRect()
    // Keep clicks in the same character and selections in the same half-cell.
    return pos+start+(x<r.left+r.width/2 ? .25 : .75)
  }
  return pos
}

export function terminalReading(term,messages,signal){
  const area=term.element.querySelector('.xterm-screen'),rows=area.querySelector('.xterm-rows')
  if(!rows)return
  let match=answerStyle(messages),links=new Set(),drag=false,pending=false
  const cell=term.buffer.active.getNullCell()
  // Keep the terminal's own glyphs and coordinates. Only paint the selected
  // text, leaving indentation, column gaps and screen padding unpainted.
  function trimHighlight(row){
    const gap=/(^[ \u00a0]+|[ \u00a0]{2,}|[ \u00a0]+$)/
    for(const run of row.querySelectorAll('.xterm-decoration-top')){
      const color=run.style.backgroundColor
      if(!color||!gap.test(run.textContent))continue
      run.style.backgroundColor=''
      for(const node of [...run.childNodes]){
        if(node.nodeType!==3){node.style.backgroundColor=color;continue}
        node.replaceWith(...node.data.split(gap).filter(Boolean).map(text=>{
          if(!text.trim())return text
          const ink=document.createElement('span')
          ink.style.fontWeight='inherit'
          ink.style.backgroundColor=color
          ink.textContent=text
          return ink
        }))
      }
    }
  }
  function draw(row,y){
    row.classList.remove('answerLine')
    const buffer=term.buffer.active,index=buffer.viewportY+y
    if(links.has(y)||index===buffer.baseY+buffer.cursorY||row.querySelector('.xterm-cursor,.xterm-dim,.xterm-italic,[class*="xterm-underline"],[class*="xterm-bg-"]'))return
    const value=row.textContent
    if(!/^[\x20-\x7e\xa0-\u024f\u1e00-\u1eff\u2010-\u2027\u202f\u20ac●⏺]+$/.test(value))return
    const style=match(value)
    if(!style)return
    const line=buffer.getLine(index)
    if(!line||value.trimEnd().replace(/\xa0/g,' ')!==line.translateToString(true).trimEnd().replace(/\xa0/g,' '))return
    for(let i=0;i<value.length;i++){
      if(line.getCell(i,cell)?.getWidth()!==1||cell.getChars().length>1)return
    }
    let offset=0
    for(const run of row.children){
      const content=run.textContent
      if(offset<style.end&&offset+content.length>style.start)
        run.replaceChildren(styled(content,style,offset))
      offset+=content.length
    }
    row.classList.add('answerLine')
    return true
  }
  // xterm also replaces rows on selection, focus and blur, outside onRender.
  const observer=new MutationObserver(changes=>{
    const dirty=new Set()
    for(const {target} of changes)if(target.parentElement===rows)dirty.add(target)
    if(!dirty.size)return
    // Measure after all DOM writes. Preserve the grid if a wide phrase would clip.
    const changed=Array.from(rows.children).filter((row,i)=>dirty.has(row)&&draw(row,i))
    for(const row of changed.filter(el=>el.scrollWidth>el.clientWidth+1)){
      row.classList.remove('answerLine')
      for(const run of row.children)run.textContent=run.textContent
    }
    if(term.hasSelection())for(const row of dirty)trimHighlight(row)
  })
  observer.observe(rows,{childList:true,subtree:true})
  signal.addEventListener('abort',()=>observer.disconnect())
  function mapPoint(e){
    if(!e.isTrusted||e.button!==0||!area.contains(e.target))return
    if(e.type==='mousedown')drag=true
    else if(!drag||e.type==='mousemove'&&!(e.buttons&1))return
    const box=area.getBoundingClientRect()
    const row=rows.children[Math.floor((e.clientY-box.top)*term.rows/box.height)]
    if(!row?.classList.contains('answerLine')||e.clientX<box.left||e.clientX>box.right)return
    const x=box.left+column(row,e.clientX)*box.width/term.cols
    Object.defineProperty(e,'clientX',{value:x})
  }
  function history(){
    if(drag){pending=true;return}
    match=answerStyle(messages)
    term.refresh(0,term.rows-1)
  }
  function endDrag(){
    drag=false
    if(pending){pending=false;history()}
  }
  for(const type of ['mousedown','mousemove','mouseup'])document.addEventListener(type,mapPoint,{capture:true,signal})
  document.addEventListener('mouseup',endDrag,{signal})
  window.addEventListener('blur',endDrag,{signal})
  return {
    history,
    linked(next){
      if(links.size===next.size&&[...next].every(i=>links.has(i)))return
      links=next
      term.refresh(0,term.rows-1)
    }
  }
}
