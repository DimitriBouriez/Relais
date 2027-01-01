// Trim padding on logical lines, after the terminal has joined soft wraps.
export function unpaddedLines(value){
  return value.split(/\r?\n/).map(line=>line.trimEnd())
}

// Terminal applications often indent a paragraph to align it with a prompt.
// Include the missing prefix of a partial first line when measuring the margin.
export function cleanCopy(value,prefix=''){
  // Keep the blank rows inside a passage and the gaps between table columns.
  const rows=unpaddedLines(value)
  const start=rows.findIndex(Boolean)
  if(start<0)return value
  const lines=rows.slice(start,rows.findLastIndex(Boolean)+1)
  if(start)prefix=''
  const indent=s=>s.match(/^[ \u00a0]*/)[0].length
  const first=prefix+lines[0]
  let margin=Infinity
  for(let i=0;i<lines.length;i++){
    const line=i?lines[i]:first
    if(!lines[i])continue
    // A prompt marker may occupy the first two cells of the gutter.
    const marker=line.match(/^ *[●\u2022❯›] +/)?.[0]
    const n=marker?marker.length:indent(line)
    margin=Math.min(margin,n)
    if(!margin)break
  }
  if(margin)for(let i=0;i<lines.length;i++){
    const n=i?margin:Math.max(0,margin-prefix.length)
    lines[i]=lines[i].slice(Math.min(indent(lines[i]),n))
  }
  return lines.join(value.includes('\r\n')?'\r\n':'\n')
}

// Keep native selection and the PTY text intact. Only the clickable cells
// get a transparent link above them. Match the label again after a redraw.
function columns(line,{start,end,label}){
  if(line?.translateToString(true).slice(start,end)!==label)return
  let left=0,pos=0
  for(let col=0;col<line.length;){
    const cell=line.getCell(col),width=cell.getWidth()||1
    if(pos===start)left=col
    pos+=(cell.getChars()||' ').length
    col+=width
    if(pos===end)return [left,col-left]
  }
}

export function linkLayer(term,makeLink,scroll,signal,linkedRows){
  const layer=document.createElement('div')
  layer.className='terminalLinks'
  term.element.querySelector('.xterm-screen').append(layer)
  let live=[],visible=[],last='',timer,offset=0
  const distance=()=>term.buffer.active.baseY-term.buffer.active.viewportY
  function draw(){
    const b=term.buffer.active
    const boxes=[]
    for(const item of visible){
      const span=columns(b.getLine(b.viewportY+item.row),item)
      if(span)boxes.push([item,...span])
    }
    const signature=JSON.stringify([term.cols,term.rows,boxes])
    if(signature===last)return
    last=signature
    linkedRows?.(new Set(boxes.map(([item])=>item.row)))
    layer.replaceChildren(...boxes.map(([item,x,width])=>{
      const el=makeLink(item)
      el.style.left=100*x/term.cols+'%'
      el.style.width=100*width/term.cols+'%'
      el.style.top=100*item.row/term.rows+'%'
      el.style.height=100/term.rows+'%'
      return el
    }))
  }
  term.onRender(()=>{
    const next=distance()
    if(next!==offset){
      offset=next
      visible=next?[]:live
      clearTimeout(timer)
      if(next)timer=setTimeout(()=>scroll(offset),60)
    }
    if(visible.length||layer.childElementCount)draw()
  })
  signal.addEventListener('abort',()=>clearTimeout(timer))
  return (links,at=0)=>{
    if(!at)live=links
    if(at!==distance())return
    visible=links
    draw()
  }
}

export function linkedText(node,text,items,makeLink){
  if(!items.length){node.textContent=text;return}
  const lines=text.split('\n'),out=document.createDocumentFragment()
  let i=0
  for(const [row,line] of lines.entries()){
    if(row)out.append('\n')
    let pos=0
    while(i<items.length&&items[i].row===row){
      const item=items[i++]
      if(line.slice(item.start,item.end)!==item.label)continue
      const link=makeLink(item)
      link.textContent=item.label
      out.append(line.slice(pos,item.start),link)
      pos=item.end
    }
    out.append(line.slice(pos))
  }
  node.replaceChildren(out)
}
