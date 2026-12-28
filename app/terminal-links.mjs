import path from 'node:path'
import {hostname} from 'node:os'
import {terminalFile,terminalTypes} from './media.mjs'

// Only recognize links in the server's own terminal buffer. A browser can
// choose a scroll position, never a path or a command to run on the host.
const web=/\bhttps?:\/\/[^\s<>"\x60\\\x00-\x1f]+/gi
// Separate the path prefix from the suffix so file names can contain spaces
// without linking the preceding sentence. Stop at a second absolute path.
const suffix='\\.(?:'+Object.keys(terminalTypes).join('|')+')'
const directory=/(?:file:\/\/[^/\s]*\/|~?\/|\.\.?\/|[\p{L}\d_@-][^\s/\\<>"\x60]*\/)(?!\/)/u
const tail=/(?:(?!\s(?:[~.]?\/|https?:|file:))[^\x00-\x1f\x7f<>"\x60\[\]]){1,2048}?/
const bare=/[\p{L}\d_@-][^\s/\\<>"\x60\[\]]{0,255}?/u
const boundary=/(?=$|[\s\])}>,;:!?"'\x60]|\.(?:\s|$))/
const files=new RegExp(/(?:^|[\s[({<"'=\x60])/.source+'((?:'+directory.source+tail.source+'|'+bare.source+')'+suffix+')'+boundary.source,'giu')
const quoted=new RegExp(/(["'\x60])/.source+'('+/[^/\\\x00-\x1f\x7f<>"\x60]{1,255}?/.source+suffix+')\\1','gi')
const localHosts=new Set(['','localhost',hostname().toLowerCase()])
const unsafe=/[\x00-\x1f\x7f\\\u202a-\u202e\u2066-\u2069]/

function targetOf(session,cfg,folder,raw){
  if(!raw||raw.length>4096||unsafe.test(raw))return
  if(/^https?:\/\//i.test(raw)){
    const url=URL.parse(raw)
    if(!url||url.username||url.password)return
    return {target:raw,href:url.href}
  }
  let file=raw
  if(/^file:\/\//i.test(file)){
    // Codex includes the local hostname in OSC 8 file URLs.
    const slash=file.indexOf('/',7)
    if(slash<0||!localHosts.has(file.slice(7,slash).toLowerCase())||/[?#]|%2f/i.test(file))return
    try{file=decodeURIComponent(file.slice(slash))}catch{return}
  }else if(file.startsWith('~/'))file=cfg.home+file.slice(1)
  else if(/^[a-z][\w+.-]*:/i.test(file))return
  if(!file||unsafe.test(file)||file.startsWith('//')||!folder)return
  if(!path.isAbsolute(file))file=path.resolve(folder,file)
  if(!Object.hasOwn(terminalTypes,path.extname(file).slice(1).toLowerCase()))return
  return {target:file,href:terminalFile(session,cfg,folder,file)}
}

function trimUrl(url){
  let s=url.replace(/[.,;:!?'’»]+$/u,'')
  for(const [left,right] of ['()','[]','{}']){
    if(s.endsWith(right)&&s.split(right).length>s.split(left).length)s=s.slice(0,-1)
  }
  return s
}

// xterm's serializer drops OSC 8 destinations. Read them from the original
// cells, including after a reconnect. Plain text works without this extension.
function explicitLinks(term,line,row,add){
  const service=term.buffer?._core?._oscLinkService
  if(!term.hasOscLinks||!service?.getLinkData||!line)return
  let id=0,start=0
  const cell=term.buffer.buffer.active.getNullCell()
  for(let col=0;col<=term.buffer.cols;col++){
    // Reused cells can retain the previous attributes when this flag is off.
    const next=col<term.buffer.cols&&line.getCell(col,cell)?.hasExtendedAttrs?.()?cell.extended.urlId:0
    if(next===id)continue
    if(id){
      const from=line.translateToString(false,0,start).length
      add(row,from,from+line.translateToString(false,start,col).length,service.getLinkData(id)?.uri)
    }
    id=next
    start=col
  }
}

export function terminalLinks(session,cfg,term,offset=0){
  if(!session||term.dead)return []
  const b=term.buffer?.buffer.active
  const top=b?b.baseY-offset:0
  if(top<0||!b&&offset)return []
  const rows=b?Array.from({length:term.buffer.rows},(_,i)=>b.getLine(top+i)):null
  const text=rows?rows.map(r=>r?.translateToString(true,0,term.buffer.cols)||''):term.screen.split('\n')
  const result=[]
  const folder=term.options.folder
  function add(row,start,end,raw){
    if(result.length>=128||end<=start||result.some(l=>l.row===row&&start<l.end&&end>l.start))return
    const target=targetOf(session,cfg,folder,raw)
    if(target)result.push({row,start,end,label:text[row].slice(start,end),...target})
  }
  for(let i=0;i<text.length&&result.length<128;i++){
    const parts=[]
    let s=''
    do{
      const part=text[i]
      explicitLinks(term,rows?.[i],i,add)
      const skip=parts.length&&!rows?.[i]?.isWrapped?part.length-part.trimStart().length:0
      parts.push({row:i,skip,at:s.length})
      s+=part.slice(skip)
      // Some TUIs wrap a long token themselves and indent the continuation.
      const next=text[i+1]
      if(!rows||!next?.trim()||s.length>=4096)break
      if(!rows[i+1].isWrapped){
        // After a resize the backing line can still be wider than the screen.
        const gap=term.buffer.cols-part.length
        if(!s.includes('/')||/[\s)]$/.test(part)||/^ *(?:[●\u2022❯›]|- |https?:|file:|~\/)/i.test(next))break
        const word=next.trimStart().split(/\s/,1)[0]
        if(gap>Math.min(24,word.length))break
        if(gap>0&&!/(?:https?|file):\/\/\S+$/i.test(s))s+=' '
      }
      i++
    }while(true)
    if(!s.includes('.')&&!s.includes('://'))continue
    function span(start,raw){
      const end=start+raw.length
      for(const {row,skip,at} of parts){
        const left=Math.max(skip,start-at+skip),right=Math.min(text[row].length,end-at+skip)
        if(left<right)add(row,left,right,raw)
      }
    }
    for(const match of s.matchAll(web))span(match.index,trimUrl(match[0]))
    for(const match of s.matchAll(quoted))span(match.index+1,match[2])
    for(const match of s.matchAll(files))span(match.index+match[0].length-match[1].length,match[1])
  }
  return result.sort((a,b)=>a.row-b.row||a.start-b.start)
}
