import {constants as flags,promises as fs} from 'node:fs'
import {execFile} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import path from 'node:path'
import {pipeline} from 'node:stream/promises'
import {pathToFileURL} from 'node:url'
import {promisify} from 'node:util'

const run=promisify(execFile)

const types={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',
  avif:'image/avif',mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm'}
const html='text/html; charset=utf-8'
export const terminalTypes={...types,pdf:'application/pdf',zip:'application/zip',html,htm:html}
const local=/(?:^|[\s[({<"'\x60])((?:file:\/\/\/|~?\/)(?!\/)[^\x00-\x1f\x7f<>"\x60\[\]]{1,2048}?\.(?:png|jpe?g|webp|gif|avif|mp4|m4v|mov|webm))(?=$|[\s\])}>,;:!?"'\x60]|\.(?:\s|$))/gi
const hidden=/(?:^|\/)\.|[\x00-\x1f\x7f\\]/

function scope({home,projectRoot},folder){
  if(!projectRoot&&(!folder||!folder.startsWith(home+'/')))return
  const root=path.resolve(projectRoot||folder)
  if(root==='/'||root===home||hidden.test(root))return
  return root
}

// Keep terminal navigation separate from embedded media in saved messages.
// The server supplies both kinds of paths. A browser never submits a filename.
function handle(files,file,mime){
  const entry=files.get(file)||{ref:randomBytes(24).toString('base64url'),file,mime}
  files.delete(file)
  files.set(file,entry)
  if(files.size>1024)files.delete(files.keys().next().value)
  return entry.ref
}

export function terminalFile(session,cfg,folder,file){
  const root=scope(cfg,folder)
  const ext=path.extname(file).slice(1).toLowerCase()
  if(!root||!file.startsWith(root+'/')||hidden.test(file)||path.resolve(file)!==file||
    !Object.hasOwn(terminalTypes,ext))return ''
  return '/api/file/'+handle(session.terminalFiles??=new Map(),file,terminalTypes[ext])
}

export function linkMedia(session,cfg,folder,messages){
  const {home}=cfg,root=scope(cfg,folder)
  if(!root)return
  for(const m of messages){
    if(!m.text?.includes('/'))continue
    const items=new Map()
    for(const found of m.text.matchAll(local)){
      if(items.size>=24)break
      const raw=found[1]
      // In [label](target), only the target identifies the file.
      if(m.text.startsWith('](',found.index+found[0].length))continue
      let file=raw
      if(/^file:/i.test(raw)){
        if(/[?#]|%2f/i.test(raw))continue
        try{file=decodeURIComponent(raw.slice(7))}catch{continue}
      }else if(raw.startsWith('~/'))file=home+raw.slice(1)
      if(hidden.test(file)||!file.startsWith(root+'/')||path.resolve(file)!==file)continue
      const mime=types[path.extname(file).slice(1).toLowerCase()]
      if(!mime)continue
      const ref=handle(session.media??=new Map(),file,mime)
      if(!items.has(file))items.set(file,{ref,name:path.basename(file),kind:mime.split('/')[0],raw})
    }
    if(items.size)m.media=[...items.values()]
  }
}

function matches(mime,b){
  const brand=b.toString('latin1',8,12),box=b.toString('latin1',4,8)==='ftyp'
  switch(mime){
    case html:return /^\uFEFF?\s*<(?:!doctype\s+html|html)(?:\s|>)/i.test(b.toString('utf8'))
    case 'application/pdf':return /^%PDF-\d\.\d/.test(b.toString('latin1',0,8))
    case 'application/zip':return ['504b0304','504b0506'].includes(b.toString('hex',0,4))
    case 'image/png':return b.toString('hex',0,8)==='89504e470d0a1a0a'&&b.toString('latin1',12,16)==='IHDR'
    case 'image/jpeg':return b.toString('hex',0,3)==='ffd8ff'
    case 'image/gif':return /^GIF8[79]a/.test(b.toString('latin1',0,6))
    case 'image/webp':return b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,15)==='WEBPVP8'
    case 'image/avif':return box&&['avif','avis'].includes(brand)
    case 'video/mp4':case 'video/quicktime':return box&&/^(?:iso\w|mp4\w|avc1|M4V |qt  |dash|MSNV)$/.test(brand)
    case 'video/webm':return b.toString('hex',0,4)==='1a45dfa3'&&b.includes('webm')
  }
}

function rangeOf(value,size){
  if(!value)return [0,size-1]
  const pair=/^bytes=(\d*)-(\d*)$/i.exec(value)
  if(!pair)return
  const start=pair[1]?Number(pair[1]):Math.max(0,size-Number(pair[2]))
  const end=pair[1]&&pair[2]?Math.min(Number(pair[2]),size-1):size-1
  if(Number.isSafeInteger(start)&&start<=end)return [start,end]
}

// Both the private launcher and an opted-in local HTML link open a file URI.
export async function openInBrowser(cfg,file){
  const uri=pathToFileURL(file).href
  const opts={env:cfg.env,cwd:cfg.home,timeout:12000}
  try{
    await run('gio',['open',uri],opts)
  }catch(e){
    if(e.code!=='ENOENT')throw Error('Could not open the default browser')
    await run('xdg-open',[uri],opts).catch(()=>{throw Error('Install gio or xdg-open to launch the browser')})
  }
}

async function checkedFile({file,mime}){
  if(await fs.realpath(file)!==file)return
  const fd=await fs.open(file,flags.O_RDONLY|flags.O_NOFOLLOW|flags.O_NONBLOCK)
  let valid=false
  try{
    const info=await fd.stat()
    // Check the opened descriptor as well, including a parent directory swapped during open.
    if(!info.isFile()||info.uid!==process.getuid()||info.nlink!==1||info.size<16||
      await fs.readlink('/proc/self/fd/'+fd.fd)!==file)return
    const head=Buffer.alloc(256)
    const {bytesRead}=await fd.read(head,0,head.length,0)
    if(!matches(mime,head.subarray(0,bytesRead)))return
    valid=true
    return {fd,size:info.size}
  }finally{if(!valid)await fd.close()}
}

export async function openTerminalHtml(session,cfg,ref){
  let opened
  try{
    if(!session||session.device||cfg.openLocalHtml!==true||typeof ref!=='string')throw Error()
    const entry=[...session.terminalFiles.values()].find(x=>x.ref===ref)
    if(entry?.mime!==html)throw Error()
    opened=await checkedFile(entry)
    if(!opened||session.closed||session.until<=Date.now())throw Error()
    await openInBrowser(cfg,entry.file)
    return true
  }catch{
    throw Error('Impossible d’ouvrir cette page HTML. Un clic droit copie son chemin.')
  }finally{await opened?.fd.close().catch(()=>{})}
}

export async function streamMedia(req,res,session,ref,navigate=false){
  const fail=code=>{
    if(!navigate){res.writeHead(code);res.end();return}
    res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'})
    res.end(/^fr/i.test(req.headers['accept-language'])?
      'Fichier indisponible. Vérifie le chemin et rouvre le lien dans Relais.':
      'File unavailable. Check the path and reopen the link in Relais.')
  }
  if(!session)return fail(401)
  const files=navigate?session.terminalFiles:session.media
  const entry=files&&[...files.values()].find(x=>x.ref===ref)
  if(!entry||req.headers['sec-fetch-site']!=='same-origin')return fail(404)
  const dest=req.headers['sec-fetch-dest']
  const document=dest==='document'&&req.headers['sec-fetch-mode']==='navigate'
  const video=dest==='video'&&entry.mime.startsWith('video/')
  if(navigate?!(document||video):dest!==entry.mime.split('/')[0])return fail(404)
  const streams=session.streams??=new Set()
  if(streams.size>=12)return fail(429)
  streams.add(res)
  let opened
  try{
    const {file,mime}=entry
    opened=await checkedFile(entry)
    if(!opened)return fail(404)
    if(res.destroyed||session.closed||session.until<=Date.now())return fail(401)
    const partial=mime!==html&&req.headers.range
    const {fd,size}=opened,range=rangeOf(partial,size)
    res.setHeader('Accept-Ranges',mime===html?'none':'bytes')
    if(!range){
      res.setHeader('Content-Range','bytes */'+size)
      return fail(416)
    }
    const [start,end]=range
    if(navigate){
      // Local HTML is a static preview in an opaque origin. No scripts,
      // storage, forms, external assets or access to the application.
      if(mime===html)res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
      const disposition=mime==='application/zip'?'attachment':'inline'
      const name=encodeURIComponent(path.basename(file)).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))
      res.setHeader('Content-Disposition',disposition+"; filename*=UTF-8''"+name)
    }
    if(partial)res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
    res.writeHead(partial?206:200,{'Content-Type':mime,'Content-Length':end-start+1})
    await pipeline(fd.createReadStream({start,end,autoClose:false}),res)
  }catch{
    if(!res.headersSent&&!res.destroyed)fail(404)
    else res.destroy()
  }finally{
    streams.delete(res)
    await opened?.fd.close().catch(()=>{})
  }
}
