import test from 'node:test'
import {strict as assert} from 'node:assert'
import fs from 'node:fs'
import {join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fixture,ticket} from './fixture.mjs'
import {linkMedia} from '../app/media.mjs'
import {serve} from '../app/server.mjs'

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
