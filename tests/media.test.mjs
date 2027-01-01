import test from 'node:test'
import {strict as assert} from 'node:assert'
import fs from 'node:fs'
import {join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {get} from 'node:http'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {fixture,ticket,display,desktopOpens} from './fixture.mjs'
import {linkMedia} from '../app/media.mjs'
import {serve} from '../app/server.mjs'
import {hostname} from 'node:os'
import headless from '@xterm/headless'
import {terminalLinks} from '../app/terminal-links.mjs'

test('Terminal destinations come from the buffer, including wrapped paths and native labels',async t=>{
  const cfg={home:'/example',projectRoot:'/example/Projects'}
  const folder=cfg.projectRoot+'/atlas',pdf=folder+'/Fiche finale.pdf'
  const buffer=new headless.Terminal({allowProposedApi:true,cols:110,rows:18})
  t.after(()=>buffer.dispose())
  const session={},term={buffer,hasOscLinks:true,options:{folder}}
  const native='file://'+hostname()+encodeURI(pdf)
  const url='https://example.org/a_(b)?mode=1&n=2#fin'
  const rows=[
    '  \x1b]8;;'+native+'\x07Aperçu\x1b]8;;\x07 et du texte',
    '  ~/Projects/atlas/Fiche finale.pdf',
    '  ./Fiche finale.pdf et "../Inclus.zip"',
    '  '+url+'.',
    '  "Fiche finale.pdf" et '+folder+'/image.webp',
    '  file://other.example.org/blocked.pdf',
    '  file:///example/Projects/atlas/bad%2fname.pdf',
    '  \x1b]8;;data:text/plain,test\x07Refus\x1b]8;;\x07'
  ]
  const write=s=>new Promise(resolve=>buffer.write(s.replace(/\n/g,'\r\n'),resolve))
  await write(rows.join('\n'))
  const links=terminalLinks(session,cfg,term)
  assert.deepEqual(links.map(l=>l.target),[pdf,pdf,pdf,cfg.projectRoot+'/Inclus.zip',url,pdf,folder+'/image.webp'])
  assert.equal(links[0].label,'Aperçu')
  assert.equal(links[0].end-links[0].start,6)
  assert.equal(links[0].href,links[2].href)
  assert.notEqual(links[0].href,terminalLinks({},cfg,term)[0].href)
  assert.equal(links[4].href,url)
  buffer.resize(32,18)
  const raw=pathToFileURL(pdf).href
  await write('\x1b[2J\x1b[H    '+raw.slice(0,28)+'\n    '+raw.slice(28)+'\n  ~/Projects/atlas/Fiche finale.pdf')
  const small=terminalLinks(session,cfg,term)
  assert.equal(small.length,4)
  assert(small.every(x=>x.target===pdf&&x.href===links[0].href))
})

test('Activity links resolve from the project and respect its boundaries',()=>{
  const home='/example',folder=home+'/Work'
  const screen=['./café.png','rapport.zip','../Privé.pdf','~/.config/screen.png',
    '/other/film.mp4','./.hidden/file.pdf','./.secret','/unrelated.html',
    'https://example.org/ok.pdf','file:///example/Work/Mon%20dossier/1.webm'].join('\n')
  const read=(f,cfg={home})=>terminalLinks({},cfg,{options:{folder:f},screen}).filter(l=>l.href)
  assert.deepEqual(read(folder).map(l=>l.target),[folder+'/café.png',folder+'/rapport.zip',
    'https://example.org/ok.pdf',folder+'/Mon dossier/1.webm'])
  assert.deepEqual(read(home).map(l=>l.target),['https://example.org/ok.pdf'])
  assert.equal(read(home,{home,projectRoot:folder}).length,2)
})

test('Terminal files require a session, a navigation and a matching type',{timeout:9000},async t=>{
  const f=fixture(),file=name=>join(f.directory,name)
  const pdf=Buffer.from('%PDF-1.7\n%Example\n%%EOF\n')
  const zip=Buffer.concat([Buffer.from('504b0506','hex'),Buffer.alloc(18)])
  fs.writeFileSync(file('été.pdf'),pdf)
  fs.writeFileSync(file('out.zip'),zip)
  fs.writeFileSync(file('demo.html'),'<!doctype html><title>Local page</title>')
  fs.writeFileSync(file('wrong.pdf'),zip)
  fs.symlinkSync(file('été.pdf'),file('pointer.pdf'))
  const opened=desktopOpens(f.cfg)
  const app=await serve(f.cfg)
  t.after(async()=>{await app.close();f.remove()})
  async function login(){
    const r=await fetch(app.origin+'/api/pair',{method:'POST',headers:{Origin:app.origin,'Content-Type':'application/json'},
      body:JSON.stringify({ticket:await ticket(app)})})
    return {Cookie:r.headers.get('set-cookie').split(';')[0],proof:(await r.json()).proof}
  }
  const a=await login(),b=await login()
  await app.workspace.start({id:f.ids[0],tool:'codex'})
  const term=app.workspace.term(f.ids[0])
  if(!term.screen)await once(term,'change')
  const ws=new WebSocket(app.origin.replace('http:','ws:')+'/api/socket',{origin:app.origin,headers:{Cookie:a.Cookie}})
  await once(ws,'open')
  ws.send(JSON.stringify({op:'attach',key:term.key,proof:a.proof,links:true}))
  await once(ws,'message')
  const names=['été.pdf','out.zip','demo.html','wrong.pdf','pointer.pdf','missing.pdf']
  const next=once(ws,'message')
  await display(term,names.join('\n'))
  const {links}=JSON.parse((await next)[0])
  ws.close()
  assert.equal(links.length,names.length)
  function read(i,extra={}){
    const headers={Cookie:a.Cookie,'Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document',...extra}
    return new Promise((resolve,reject)=>{
      get(app.origin+links[i].href,{headers},res=>{
        const parts=[]
        res.on('data',data=>parts.push(data))
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}))
      }).on('error',reject)
    })
  }
  assert.match(links[0].href,/^\/api\/file\/[\w-]{32}$/)
  assert.equal((await read(0,{Cookie:''})).status,401)
  assert.equal((await read(0,{Cookie:b.Cookie})).status,404)
  assert.equal((await read(0,{'Sec-Fetch-Site':'cross-site'})).status,404)
  assert.equal((await read(0,{'Sec-Fetch-Dest':'image'})).status,404)
  const brief=await read(0)
  assert.equal(brief.headers['content-type'],'application/pdf')
  assert.match(brief.headers['content-disposition'],/^inline; filename\*=UTF-8''%C3%A9t%C3%A9\.pdf$/)
  assert.deepEqual(brief.body,pdf)
  const archive=await read(1)
  assert.match(archive.headers['content-disposition'],/^attachment;/)
  assert.deepEqual(archive.body,zip)
  const html=await read(2,{Range:'bytes=0-15'})
  assert.equal(html.status,200)
  assert.match(html.headers['content-security-policy'],/^sandbox; default-src 'none';/)
  assert.equal(html.headers['x-content-type-options'],'nosniff')
  for(const i of [3,4,5])assert.equal((await read(i)).status,404)

  const ref=links[2].href.split('/').pop()
  async function open(id,session=a){
    const r=await fetch(app.origin+'/api/rpc',{method:'POST',headers:{Origin:app.origin,
      'Content-Type':'application/json',Cookie:session.Cookie,'X-Relais':session.proof},
      body:JSON.stringify({op:'openHtml',ref:id})})
    await r.json()
    return r.status
  }
  assert.equal(await open(ref),400)
  f.cfg.openLocalHtml=true
  assert.equal(await open(ref,b),400)
  assert.equal(await open(ref,{...a,proof:b.proof}),401)
  assert.equal(await open(file('demo.html')),400)
  assert.equal(await open(links[0].href.split('/').pop()),400)
  // The navigation endpoint stays sandboxed. Only the authenticated action opens the original.
  assert.match((await read(2)).headers['content-security-policy'],/^sandbox;/)
  assert.deepEqual(opened(),[])
  assert.equal(await open(ref),200)
  fs.writeFileSync(file('demo.html'),pdf)
  assert.equal(await open(ref),400)
  fs.unlinkSync(file('demo.html'))
  fs.writeFileSync(file('outside.html'),'<!doctype html><title>Other file</title>')
  fs.symlinkSync(file('outside.html'),file('demo.html'))
  assert.equal(await open(ref),400)
  assert.deepEqual(opened(),[pathToFileURL(file('demo.html')).href])
})

test('Only local media targets inside the selected project scope get session handles',()=>{
  const home='/example',folder=home+'/Projects/atelier'
  const text=[
    '[~/Projects/atelier/Montage.mp4](file://'+folder+'/Montage.mp4)',
    '![Photo](file://'+folder+'/Fichiers%20de%20test/fin%20(2).JPG)',
    'Aussi ~/Projects/atelier/Montage.mp4 et '+folder+'/image.webp.',
    '~/Projects/ailleurs/1.png','~/Projects/atelier/.cache/a.jpg','~/Projects/atelier/../autre.jpg',
    'file://'+folder+'/%2E%2e/test.jpg','file://'+folder+'/a%2fb.jpg',folder+'/a.svg',
    'file://server/share/montage.mp4','//server/share/test.png','file://'+folder+'/%00.png',
    '[~/Projects/atelier/1.gif](https://example.org/a.gif)','https://example.org'+folder+'/autre.png'
  ].join('\n')
  const session={},read=(s,f=folder,cfg={home})=>{
    const m={text}
    linkMedia(s,cfg,f,[m])
    return m.media||[]
  }
  const items=read(session)
  assert.deepEqual(items.map(i=>[i.kind,i.name]),[['video','Montage.mp4'],['image','fin (2).JPG'],['image','image.webp']])
  assert.deepEqual(read(session),items)
  assert.notEqual(read({})[0].ref,items[0].ref)
  assert.equal(read({},home).length,0)
  assert.equal(read({},home,{home,projectRoot:dirname(folder)}).length,4)
  assert.equal(read({},home,{home,projectRoot:'/'}).length,0)
})

test('Media streaming is session-bound, seekable, content checked and closed on lock',async t=>{
  const f=fixture(),id=f.ids[0],file=name=>join(f.directory,name)
  const video=Buffer.concat([Buffer.from('000000206674797069736f6d','hex'),Buffer.alloc(500,3)])
  fs.writeFileSync(file('démo 1.mp4'),video)
  fs.writeFileSync(file('false.png'),'<html>This is not a PNG image</html>')
  fs.writeFileSync(join(f.cfg.home,'outside.mp4'),video)
  fs.symlinkSync(join(f.cfg.home,'outside.mp4'),file('link.mp4'))
  fs.symlinkSync(f.cfg.home,file('alias'))
  fs.linkSync(join(f.cfg.home,'outside.mp4'),file('hard.mp4'))
  const names=['démo 1.mp4','false.png','link.mp4','alias/outside.mp4','hard.mp4','absent.png']
  const text=names.map(n=>'[Voir]('+pathToFileURL(file(n)).href+')').join('\n')
  fs.appendFileSync(f.folders[id],JSON.stringify({type:'response_item',payload:{
    type:'message',role:'assistant',content:[{type:'output_text',text}]}})+'\n')
  const app=await serve(f.cfg)
  t.after(async()=>{await app.close();f.remove()})
  const call=(b,auth={},endpoint='rpc')=>fetch(app.origin+'/api/'+endpoint,{method:'POST',
    headers:{Origin:app.origin,'Content-Type':'application/json',...auth},body:JSON.stringify(b)})
  async function login(){
    const r=await call({ticket:await ticket(app)},{},'pair')
    return {Cookie:r.headers.get('set-cookie').split(';')[0],'X-Relais':(await r.json()).proof}
  }
  const auth=await login(),other=await login()
  await call({op:'refresh'},auth)
  const messages=(await (await call({op:'messages',id},auth)).json()).messages
  const items=messages.at(-1).media
  assert.equal(items.length,names.length)
  const read=(i=0,headers={})=>fetch(app.origin+'/api/media/'+items[i].ref,{headers:{
    Cookie:auth.Cookie,'Sec-Fetch-Site':'same-origin','Sec-Fetch-Dest':items[i].kind,...headers}})
  assert.equal((await read(0,{Cookie:''})).status,401)
  assert.equal((await read(0,{Cookie:other.Cookie})).status,404)
  assert.equal((await read(0,{'Sec-Fetch-Site':'cross-site'})).status,404)
  assert.equal((await read(0,{Origin:'https://example.org'})).status,401)
  assert.equal((await read(0,{'Sec-Fetch-Dest':'document'})).status,404)
  for(let i=1;i<items.length;i++)assert.equal((await read(i)).status,404)
  const all=await read()
  assert.equal(all.headers.get('content-type'),'video/mp4')
  assert.equal(all.headers.get('cache-control'),'no-store')
  assert.equal(all.headers.get('accept-ranges'),'bytes')
  assert.deepEqual(Buffer.from(await all.arrayBuffer()),video)
  for(const [range,start,end] of [['0-15',0,15],['200-',200,511],['-8',504,511],['510-999',510,511]]){
    const r=await read(0,{Range:'bytes='+range})
    assert.equal(r.status,206)
    assert.equal(r.headers.get('content-range'),'bytes '+start+'-'+end+'/512')
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),video.subarray(start,end+1))
  }
  for(const range of ['1000-','1-2,3-4','80-30','-0','-']){
    const r=await read(0,{Range:'bytes='+range})
    assert.equal(r.status,416)
    assert.equal(r.headers.get('content-range'),'bytes */512')
  }
  fs.renameSync(file(names[0]),file('moved.mp4'))
  fs.symlinkSync(file('moved.mp4'),file(names[0]))
  assert.equal((await read()).status,404)
  fs.unlinkSync(file(names[0]))
  fs.renameSync(file('moved.mp4'),file(names[0]))
  // Keep the receiver paused so the sparse file is still streaming at lock time.
  fs.truncateSync(file(names[0]),128*1024*1024)
  const reader=(await read()).body.getReader()
  assert.equal((await reader.read()).done,false)
  await call({op:'lock'},auth)
  await assert.rejects(async()=>{
    while(!(await reader.read()).done){}
  })
  assert.equal((await read()).status,401)
})
