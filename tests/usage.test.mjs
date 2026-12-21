import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {fixture} from './fixture.mjs'
import {agyUsage,billingUsage,ccUsage,codexUsage,deepseekUsage,openUsage,readUsage} from '../app/usage.mjs'

const now=Date.parse('2026-12-20T01:14:00Z')
test('DeepSeek keeps currencies separate and distinguishes zero credit from an incomplete result',()=>{
  const data={is_available:false,balance_infos:[{currency:'CNY',total_balance:'0.00',granted_balance:'0.00',topped_up_balance:'0.00'}]}
  assert.deepEqual(deepseekUsage(data),{available:false,balances:[{currency:'CNY',total:'0.00',granted:'0.00',paid:'0.00'}]})
  const item=data.balance_infos[0]
  assert.equal(deepseekUsage({...data,balance_infos:[item,{...item,currency:'USD'}]}).balances.length,2)
  for(const list of [[],[item,item],[{...item,currency:'other'}],[{...item,total_balance:null}],[{...item,granted_balance:'1.00$'}]]){
    assert.throws(()=>deepseekUsage({...data,balance_infos:list}))
  }
})
test('Codex conserve les fenêtres réellement fournies et écarte les données du compte',()=>{
  const primary={usedPercent:7,windowDurationMins:10080,resetsAt:1798322742}
  const single={rateLimits:{primary,secondary:null,credits:{balance:1234}},accountId:'secret'}
  const expected={groups:[{name:'',rows:[{label:'Semaine',left:93,reset:1798322742000}]}]}
  assert.deepEqual(codexUsage(single),expected)
  assert.deepEqual(codexUsage({...single,rateLimitsByLimitId:{codex:{limitId:'codex',primary}}}),expected)
  assert.equal(codexUsage({rateLimits:{primary:{...primary,usedPercent:100,windowDurationMins:300}}}).groups[0].rows[0].left,0)
  assert.throws(()=>codexUsage({rateLimits:{primary:{...primary,usedPercent:null}}}))
})
test('Antigravity distingue groupes, pourcentage restant nul et donnée absente',()=>{
  const group={name:'Gemini Models',buckets:[{window:'weekly',remaining_fraction:0.91,reset_time:'2026-12-22T00:00:00Z'},
    {window:'5h',remaining_fraction:0},{window:'monthly'}]}
  const data=agyUsage({command:{data:{groups:[group]}},response:'ne pas renvoyer'})
  assert.deepEqual(data,{groups:[{name:'Gemini',rows:[{label:'5 h',left:0,reset:null},{label:'Semaine',left:91,reset:Date.parse('2026-12-22T00:00:00Z')}]}]})
  assert.throws(()=>agyUsage({command:{data:{groups:[]}}}))
})
test('La commande /usage conserve les limites de la session et des modèles, sans les autres statistiques',()=>{
  const tz=Intl.DateTimeFormat().resolvedOptions().timeZone
  const screen=['  Settings  Status   Config   Usage   Stats','  Current session','    0% used',
    '  Current week (all models)','   ███ 6% used',' Resets Dec 23, 12pm ('+tz+')',
    ' Current week (Sonnet)','  100% used',' Resets Dec 23, 12am ('+tz+')',
    'Nothing over 10% in this period',' Usage credits',' 12% used'].join('\n')
  assert.deepEqual(ccUsage(screen,now),{groups:[{name:'',rows:[
    {label:'Session',left:100,reset:null},{label:'Semaine',left:94,reset:new Date(2026,11,23,12).getTime()},
    {label:'Semaine · Sonnet',left:0,reset:new Date(2026,11,23,0).getTime()}
  ]}]})
  assert.equal(ccUsage('Current week\n  75% used',now),undefined)
  assert.equal(ccUsage('Quick safety check',now),undefined)
  const year=ccUsage(screen.replaceAll('Dec 23','Jan 2'),new Date(2026,11,31,16).getTime())
  assert.equal(year.groups[0].rows[1].reset,new Date(2027,0,2,12).getTime())
})
test('Le total Baseten vient du fournisseur après crédits et ne contient aucune donnée de clé ou d’équipe',()=>{
  const api={total:'0.39',subtotal:'2.40',credits_used:'2.01',breakdown:[{model_name:'Flash',subtotal:'2.40',team_id:'privé'}]}
  assert.deepEqual(billingUsage({model_apis_usage:api,training_usage:{total:150}},now),{
    start:'2026-12-01',total:0.39,subtotal:2.4,credits:2.01,models:[{name:'Flash',amount:2.4}]})
  assert.equal(billingUsage({model_apis_usage:{...api,total:'0.00'}},now).total,0)
  for(const total of [undefined,null,'',false,'nan',-1])assert.throws(()=>billingUsage({model_apis_usage:{...api,total}},now))
  assert.throws(()=>billingUsage({},now))
})
test('OpenCode compte chaque réponse du mois UTC par fournisseur et laisse les autres bases à part',t=>{
  const f=fixture()
  t.after(f.remove)
  const db=new DatabaseSync(join(f.cfg.home,'.local/share/opencode/opencode.db'))
  const statement=db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?,?)')
  const put=(at,id,cost,type='assistant')=>statement.run('id','séance',1,type,at,JSON.stringify({
    model:{providerID:id},cost,content:[{text:'sans contenu dans le relevé'}],tokens:{input:123}
  }))
  put(Date.parse('2026-11-30T23:59:59Z'),'baseten',500)
  put(Date.parse('2026-12-01T00:00:00Z'),'baseten',0.25)
  put(now,'baseten',0.05)
  put(now,'baseten',250,'user')
  put(now,'kimi-code-plan-global',0)
  put(now,'demo',null)
  put(now+3600000,'baseten',100)
  db.close()
  assert.deepEqual(openUsage(f.cfg,now),{start:'2026-12-01',providers:[
    {id:'baseten',count:2,today:0.05,amount:0.3,missing:0},
    {id:'kimi-code-plan-global',count:1,today:0,amount:0,missing:0},
    {id:'demo',count:1,today:0,amount:0,missing:1}
  ]})
})
test('La consultation est limitée aux sources prévues et les erreurs ne divulguent pas les chemins',async t=>{
  const f=fixture()
  t.after(f.remove)
  const logs=[],w={cfg:f.cfg,log:(...args)=>logs.push(args)}
  for(const source of ['constructor','__proto__','https://invalid/',{a:1},'acces'])await assert.rejects(readUsage(w,source))
  assert.deepEqual(await readUsage(w,'pro'),{error:'absent'})
  const [a,b]=await Promise.all([readUsage(w,'opencode'),readUsage(w,'opencode')])
  assert.equal(a,b)
  assert.equal(logs.length,1)
  assert.equal(await readUsage(w,'opencode',true),a)
  const err=await readUsage(w,'baseten')
  assert.equal(err.error,'disabled')
  assert(!JSON.stringify([err,logs]).includes(f.cfg.home))
  assert.equal(await readUsage(w,'baseten'),err)
  w.cfg.data=join(f.cfg.home,'absent')
  w.usageCache??=new Map()
  w.usageCache.set('opencode',{...a,checked:0})
  const stale=await readUsage(w,'opencode')
  assert(stale.error&&stale.data)
  assert.equal(w.usageCache.get('opencode'),stale)
  w.usageCache.set('opencode',{...a,data:{...a.data,start:'1990-01-01'}})
  assert.equal((await readUsage(w,'opencode')).data,undefined)
})
