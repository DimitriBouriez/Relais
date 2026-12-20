import {strict as assert} from 'node:assert'
import {chromium} from 'playwright'
import {fixture,ticket} from './fixture.mjs'
import {serve} from '../app/server.mjs'

const f=fixture()
delete f.cfg.desktop
const app=await serve(f.cfg)
const browser=await chromium.launch()
try{
  const page=await browser.newPage({locale:'en-GB',viewport:{width:1366,height:840}})
  page.setDefaultTimeout(7500)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.goto(app.origin)
  await page.locator('#gateHelp').waitFor()
  assert.match(await page.locator('#gateHelp').textContent(),/npm start/)
  await page.goto('about:blank')
  await page.goto(app.origin+'/#ouvrir='+await ticket(app))
  await page.locator('a.record').first().waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'),'en')
  assert.equal(await page.locator('#query').getAttribute('placeholder'),'Search conversations')
  assert.equal(await page.locator('[data-nav=desk]').count(),0)
  assert.equal(await page.locator('[data-nav=active] span').first().textContent(),'Active terminals')
  await page.locator('a.record').first().click()
  await page.locator('#messages .prose').first().waitFor()
  assert.match(await page.locator('#messages').textContent(),/Peux-tu vérifier/)
  assert.equal(await page.locator('[data-act=send]').getAttribute('aria-label'),'Resume')
  await page.locator('[data-act=handoff]').first().click()
  assert.equal(await page.locator('dialog').getAttribute('aria-label'),'Hand off')
  assert.equal(await page.locator('[name=rights]').count(),0)
  const draft=await page.locator('[name=context]').inputValue()
  assert.match(draft,/Continue working in this folder/)
  assert.match(draft,/Peux-tu vérifier/)
  await page.keyboard.press('Escape')
  assert.equal(app.workspace.terms.size,0)
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox',{name:'Jump to a conversation'}).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('[data-act=send]').click()
  await page.locator('dialog [type=submit]').click()
  await page.locator('[data-act=permissions]').click()
  assert.equal(await page.locator('dialog').getAttribute('aria-label'),'Conversation permissions')
  assert.match(await page.locator('.accessNote .note').textContent(),/draft stays/)
  assert.match(await page.locator('.accessChoices').textContent(),/Read only/)
  await page.keyboard.press('Escape')
  assert.deepEqual(errors,[])
  console.log('English controls, original messages, private defaults and editable handoff verified')
}finally{
  await browser.close()
  await app.close()
  f.remove()
}
