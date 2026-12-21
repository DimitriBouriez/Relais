import {strict as assert} from 'node:assert'
import fs from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {demo,ticket,display} from './fixture.mjs'

const app=await demo(),browser=await chromium.launch()
const page=await browser.newPage({locale:'fr-FR',viewport:{width:1250,height:800}})
page.setDefaultTimeout(7500)
const errors=[]
page.on('pageerror',err=>errors.push(err.message))
const w=app.workspace
const tab=id=>page.locator('#tabs .openTab[data-id="'+id+'"]')
const close=id=>page.locator('#tabs [data-act=closeTab][data-target="'+id+'"]').click()
const removed=id=>tab(id).waitFor({state:'detached'})
const both=()=>page.getByRole('button',{name:'Fermer les deux'}).click()
const dialog=page.locator('#dialog')
const open=async id=>{
  await page.goto(app.origin+'/#'+id)
  await page.locator('#tabs .selected [data-id="'+id+'"]').waitFor()
}
const choice=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('relais.tabClose')))
try{
  const [first,second,third,history]=[0,5,8,2].map(n=>app.ids[n])
  fs.writeFileSync(join(app.cfg.home,'idle'),'')
  for(const id of [first,second,third])await w.start({tool:'codex',id})
  for(let i=0;i<80&&[...w.terms.values()].some(t=>t.state!=='idle');i++)await wait(100)
  assert([...w.terms.values()].every(t=>t.state==='idle'))
  await page.goto(app.origin+'/#ouvrir='+await ticket(app))
  await page.locator('a.record').first().waitFor()
  await open(history)
  await close(history)
  await removed(history)
  assert(!await dialog.isVisible())
  for(const id of [first,second,third])await open(id)
  await page.locator('#draft').fill('Brouillon du fil actif')
  await close(first)
  await dialog.getByRole('heading',{name:'Fermer aussi le terminal ?'}).waitFor()
  assert.match(await dialog.locator('.contextLine b').innerText(),/Boutique/)
  assert.equal(await dialog.locator('.explain:visible,.contextLine small,.note').count(),0)
  await page.setViewportSize({width:700,height:215})
  assert(await dialog.locator('.formBody').evaluate(el=>el.scrollHeight<=el.clientHeight&&el.scrollWidth<=el.clientWidth))
  await page.setViewportSize({width:1250,height:800})
  await dialog.locator('[name=remember]').check()
  await both()
  await removed(first)
  assert.equal(await choice(),'stop')
  assert.equal(page.url(),app.origin+'/#'+third)
  assert.equal(await page.locator('#draft').inputValue(),'Brouillon du fil actif')
  await page.locator('#draft').fill('')
  await page.reload()
  await tab(second).waitFor()
  await tab(second).click({button:'middle'})
  await removed(second)
  assert(!await dialog.isVisible())
  await page.waitForFunction(()=>document.querySelectorAll('#currentRuns .runLink').length===1)
  assert(!w.term(first)&&!w.term(second)&&w.term(third))
  const term=w.term(third)
  await page.setViewportSize({width:360,height:720})
  await page.locator('#draft').fill('Ne pas envoyer')
  await close(third)
  await dialog.locator('.explain').filter({hasText:'brouillon'}).waitFor()
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth))
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#draft').inputValue(),'Ne pas envoyer')
  await page.locator('#draft').fill('')
  // The other browser starts work just as the saved preference requests a stop.
  const call=w.rpc.bind(w)
  let changed=false
  w.rpc=async b=>{
    if(!changed&&b.op==='stop'&&b.onlyIfIdle){
      changed=true
      await display(term,'Working... (esc to interrupt)')
    }
    return call(b)
  }
  await close(third)
  await dialog.locator('.explain').filter({hasText:'interrompre'}).waitFor()
  assert(changed&&!term.closing&&await tab(third).isVisible())
  await both()
  await removed(third)
  await page.locator('#home').waitFor()
  await page.waitForFunction(()=>!document.querySelector('#currentRuns .runLink'))
  assert.equal(w.terms.size,0)
  assert.equal(await choice(),'stop')
  assert([first,second,third].every(id=>w.rows.has(id)))
  assert.deepEqual(errors,[])
  console.log('Close choices, exact terminal, saved preference, mobile draft, busy guard and history verified')
}finally{
  await browser.close()
  await app.close()
}
