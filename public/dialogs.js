import {tr,locale} from './locale.js'
import {$, $$, h, icon, badge, btn, names, engines, label, model, agyModel, effortNames, transferText, forkDraft, forkQuestion, quotedMessages, pathLabel, fold, status, stamp, copy} from './ui.js'

const dialog=$('#dialog')
export function modal(title,body,button=tr('Valider'),action=null,danger=false){
  if(dialog.open)dialog.close()
  dialog.setAttribute('aria-label',title)
  dialog.innerHTML='<form method="dialog"><header><h2>'+h(title)+'</h2>'+btn('cancel','x',tr('Fermer'))+'</header>'+
    '<div class="formBody">'+body+'</div><p class="formError" role="alert" hidden></p>'+
    '<footer><button type="button" class="lightBtn" data-act="cancel">'+tr('Annuler')+'</button>'+
    '<button type="submit" class="primary'+(danger?' danger':'')+'">'+h(button)+'</button></footer></form>'
  const form=dialog.querySelector('form')
  form.onsubmit=async e=>{
    e.preventDefault()
    if(form.classList.contains('summaryMode')||!form.reportValidity())return
    const err=form.querySelector('.formError'),submit=form.querySelector('[type=submit]')
    if(submit.disabled)return
    submit.disabled=true;err.hidden=true
    try {
      const result=await action?.(new FormData(form))
      if(result!==false&&form.isConnected)dialog.close()
    } catch(error) {
      err.hidden=false;err.textContent=error.message||tr('Action impossible.')
    } finally {submit.disabled=false;form.updateAccess?.()}
  }
  dialog.showModal()
  return form
}
dialog.addEventListener('click',e=>{
  if(e.target.closest('[data-act=cancel]'))dialog.close()
  if(e.target===dialog){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()}
})
export function ask(title,body,button,action,danger=false){
  return modal(title,'<p class="explain">'+h(body)+'</p>',button,action,danger)
}

const money=n=>n>0&&n<0.005?'&lt; 0.01$':n.toFixed(2)+'$'
function metricsTable({all={},last,calls,window}){
  const number=n=>n.toLocaleString(locale)
  const ratio=e=>e.input>0&&e.read<=e.input?e.read/e.input:undefined
  const percent=n=>n.toLocaleString(locale,{style:'percent',maximumFractionDigits:1})
  const line=(name,value,format=number,style='')=>{
    const get=e=>typeof value==='function'?value(e):e[value]
    if(!Number.isFinite(get(all))&&!(last&&Number.isFinite(get(last))))return ''
    const cell=e=>'<td>'+(Number.isFinite(get(e))?format(get(e)):tr('n.d.'))+'</td>'
    return '<tr class="'+style+'"><th scope="row">'+name+'</th>'+cell(all)+(last?cell(last):'')+'</tr>'
  }
  const rows=line(tr('En entrée'),'input')+line(tr('dont cache lu'),'read',number,'part')+
    line(tr('dont cache écrit'),'write',number,'part')+line(tr('En sortie'),'output')+
    line(tr('dont raisonnement'),'reasoning',number,'part')+line(tr('Total'),'total',number,'sum')+
    line(tr('Taux de cache'),ratio,percent)+line(tr('Coût estimé'),'cost',money)+
    (all.searches?line(tr('Recherches web'),'searches'):'')+(all.fetches?line(tr('Pages consultées'),'fetches'):'')
  if(!rows)return '<p class="note">'+tr('Aucun relevé de jetons pour ce fil.')+'</p>'
  const extra=[calls?tr('Appels relevés')+' · '+number(calls):'',window?tr('Fenêtre de contexte')+' · '+number(window):''].filter(Boolean)
  return '<table><thead><tr><th>'+tr('Jetons')+'</th><th>'+tr('Fil entier')+'</th>'+
    (last?'<th>'+tr('Dernier appel')+'</th>':'')+'</tr></thead><tbody>'+rows+'</tbody></table>'+
    (extra.length?'<p class="note">'+extra.join(' · ')+'</p>':'')
}

export function conversationDialog(row,modelName,api){
  const title=tr('Détails de la conversation')
  const id=row.id.startsWith(row.tool+':')?row.id.slice(row.tool.length+1):''
  const info=[label(row),modelName,effortNames[row.effort]||row.effort].filter(Boolean).join(' · ')
  dialog.setAttribute('aria-label',title)
  dialog.innerHTML='<header><h2>'+title+'</h2>'+btn('refreshMetrics','refresh-cw',tr('Actualiser'))+btn('cancel','x',tr('Fermer'))+'</header>'+
    '<div class="formBody threadInfo"><div class="contextLine">'+badge(row.tool)+'<div><b>'+h(row.title)+'</b><small>'+h(info)+'</small></div></div>'+
    (id?'<div class="nativeId"><span>ID</span><code>'+h(id)+'</code>'+btn('copyId','copy',tr('Copier l’ID'))+'</div>':
      '<p class="note">'+tr('L’ID apparaîtra dès que l’outil aura enregistré le fil.')+'</p>')+
    '<div class="metrics" aria-live="polite"></div></div>'
  const refresh=$('[data-act=refreshMetrics]'),copyId=$('[data-act=copyId]'),box=$('.threadInfo .metrics')
  if(copyId)copyId.onclick=async()=>{
    if(await copy(id)){
      copyId.innerHTML=icon('check')
      setTimeout(()=>copyId.innerHTML=icon('copy'),1600)
    }
  }
  refresh.onclick=async()=>{
    refresh.disabled=true
    refresh.classList.add('spin')
    if(!box.textContent)box.textContent=tr('Lecture en cours…')
    try{box.innerHTML=metricsTable(await api({op:'metrics',id:row.id}))}
    catch{box.textContent=tr('Relevé indisponible.')}
    finally{refresh.disabled=false;refresh.classList.remove('spin')}
  }
  refresh.hidden=!id
  dialog.showModal()
  if(id)refresh.onclick()
}

const usageDate=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const usageMonth=new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'})
function usageNotice(result,deepseek=false){
  if(!result)return '<span class="loadingUsage">'+icon('loader-circle',15)+' '+tr('Lecture en cours…')+'</span>'
  if(!result.error)return ''
  const reason=({absent:tr('Outil non installé.'),key:deepseek?tr('Clé DeepSeek inaccessible.'):tr('Clé Baseten inaccessible.'),trust:tr('Le dossier de consultation doit déjà être approuvé.'),
    http401:deepseek?tr('Clé DeepSeek refusée.'):tr('Clé Baseten refusée.'),http403:tr('Accès à la facturation refusé.'),http429:tr('Trop de demandes. Réessaie plus tard.'),
    quota:tr('Quota non communiqué.'),format:tr('Relevé incomplet.')})[result.error]||tr('Relevé indisponible.')
  return '<span class="usageError">'+reason+(result.data?' '+tr('Dernier relevé connu.'):'')+'</span>'
}
const checked=result=>result?.at?'<time title="'+tr('Relevé du')+' '+h(stamp(result.at,'all'))+'">'+h(stamp(result.at))+'</time>':''
function quotaRows(result){
  const content=result?.data?.groups.map(group=>
    (group.name?'<b class="groupName">'+h(tr(group.name))+'</b>':'')+group.rows.map(q=>{
      const expired=q.reset&&q.reset<=Date.now()
      const reset=q.reset?usageDate.format(q.reset):''
      const color=q.left<=10?'low':q.left<=25?'caution':''
      const title=reset?tr('Remise à zéro le')+' '+reset:tr('Heure de remise à zéro non communiquée')
      return '<div class="quotaRow '+color+'"><div><span>'+h(tr(q.label))+'</span>'+
        (expired?'<small>'+tr('À actualiser')+'</small>':'<small title="'+h(title)+'">'+(reset?icon('rotate-cw',11)+' '+h(reset):'')+'</small><strong>'+q.left+'%</strong>')+'</div>'+
        (expired?'':'<progress max="100" value="'+q.left+'" aria-label="'+h(tr(q.label)+' '+tr('/ quota restant'))+'"></progress>')+'</div>'
    }).join('')).join('')||''
  return usageNotice(result)+content
}
function bill(result){
  const data=result?.data
  if(!data)return '<div class="billValue">'+usageNotice(result)+'</div>'
  return '<div class="billValue"><strong>'+money(data.total)+'</strong><span>'+tr('Après crédits')+'</span></div>'+
    '<div class="billLines">'+usageNotice(result)+'<details><summary>'+tr('Détail du compte')+' '+icon('chevron-down',14)+'</summary>'+
    data.models.map(m=>'<div><span>'+h(m.name)+'</span><b>'+money(m.amount)+'</b></div>').join('')+
    '<div><span>'+tr('Sous-total')+'</span><b>'+money(data.subtotal)+'</b></div><div><span>'+tr('Crédits utilisés')+'</span><b>'+money(data.credits)+'</b></div>'+
    '<p>'+tr('Tous les appels aux API de modèles du compte. Le montant peut encore évoluer avant la facture.')+'</p></details></div>'
}
function balance(result){
  if(!result?.data)return '<div class="billValue">'+usageNotice(result,true)+'</div>'
  const {balances,available}=result.data
  const amount=key=>balances.map(b=>h(b[key])+(b.currency==='USD'?'$':'¥')).join(' / ')
  return '<div class="billValue"><strong>'+amount('total')+'</strong>'+
    (available?'':'<span class="usageError">'+tr('Solde insuffisant')+'</span>')+'</div>'+
    '<div class="billLines"><details><summary>'+tr('Détail du solde')+' '+icon('chevron-down',14)+'</summary>'+
    '<div><span>'+tr('Crédits achetés')+'</span><b>'+amount('paid')+'</b></div>'+
    '<div><span>'+tr('Crédits offerts')+'</span><b>'+amount('granted')+'</b></div></details></div>'
}
function localCosts(result){
  const p=result?.data?.providers.find(p=>p.id==='baseten')
  if(!p)return usageNotice(result)||(result?.data?tr('Aucun usage Baseten enregistré sur ce PC ce mois-ci.'):'')
  return '<span>'+badge('opencode','tiny')+tr('Estimation OpenCode sur ce PC')+'</span><span>'+tr('Aujourd’hui')+' <b>'+money(p.today)+'</b></span>'+
    '<span>'+tr('Ce mois')+' <b>'+money(p.amount)+'</b></span>'+(p.missing?'<small>'+tr('Estimation partielle')+'</small>':'')+usageNotice(result)
}
function otherProviders(result){
  const names={'kimi-code-plan-global':'Kimi Code','minimax-coding-plan':'MiniMax','deepseek':'DeepSeek','opencode':'OpenCode'}
  const others=result?.data?.providers.filter(p=>p.id!=='baseten')||[]
  if(!others.length)return ''
  return '<h3>'+tr('Autres usages OpenCode')+' <small>'+tr('Sur ce PC ce mois-ci')+'</small></h3><div class="otherUses">'+others.map(p=>{
    const name=Object.hasOwn(names,p.id)?names[p.id]:p.id
    return '<span><b>'+h(name)+'</b> '+p.count.toLocaleString(locale)+' '+(p.count===1?tr('réponse'):tr('réponses'))+
      (p.amount?' / ~'+money(p.amount):'')+'</span>'
  }).join('')+'</div>'
}
export function usageDialog(api,{profiles,billing,deepseekBalance}){
  if(dialog.open)return
  const labels={codex:'Codex',cc:'Claude Code',agy:'Antigravity',pro:'Antigravity'}
  const accounts=profiles.agy?.accounts||{}
  const tools=Object.keys(labels).filter(k=>k==='pro'?profiles.agy?.pro:profiles[k]?.installed)
  dialog.setAttribute('aria-label',tr('Usages et coûts'))
  dialog.innerHTML='<header><h2>'+tr('Usages et coûts')+'</h2><button class="textBtn" type="button" id="refreshUsage">'+icon('refresh-cw',15)+tr('Actualiser')+'</button>'+btn('cancel','x',tr('Fermer'))+'</header>'+
    '<div class="usageBody"><section class="bill" '+(billing?'':'hidden')+'><div class="billHead"><div><h3>Baseten <span id="billTime"></span></h3><p>'+(billing?tr('API de modèles du compte'):tr('Estimation locale'))+' · '+usageMonth.format(Date.now())+' UTC</p></div></div>'+
    '<div id="billResult"></div><div id="localCosts"></div></section>'+
    (deepseekBalance?'<section class="bill deepseek"><div><h3>'+badge('dsh','mini')+'DeepSeek <span id="balanceTime"></span></h3>'+
      '<p>'+tr('Solde du compte')+'</p></div><div id="balanceResult"></div><div id="dshUsage"></div></section>':'')+
    (tools.length?'<h3>'+tr('Quotas restants')+' <small>'+icon('rotate-cw',12)+' '+tr('Remise à zéro en heure locale')+'</small></h3>':'')+'<div class="quotaGrid">'+tools.map(k=>
      '<section class="quotaCard" data-source="'+k+'"><h4>'+badge(k==='pro'?'agy':k,'mini')+labels[k]+'<span></span></h4>'+
      (k==='agy'||k==='pro'?'<p class="quotaAccount"></p>':'')+'<div class="quotaContent"></div></section>'
    ).join('')+'</div><div id="otherProviders"></div>'+(deepseekBalance?'':'<div id="dshUsage"></div>')+'</div>'
  const root=dialog.querySelector('.usageBody'),refresh=dialog.querySelector('#refreshUsage')
  const render=(key,result)=>{
    if(!root.isConnected||!dialog.open)return
    if(key==='baseten'){
      const expanded=$('#billResult details')?.open
      $('#billTime').innerHTML=checked(result)
      $('#billResult').innerHTML=bill(result)
      if(expanded&&$('#billResult details'))$('#billResult details').open=true
    }else if(key==='deepseek'){
      const expanded=$('#balanceResult details')?.open
      $('#balanceTime').innerHTML=checked(result)
      $('#balanceResult').innerHTML=balance(result)
      if(expanded&&$('#balanceResult details'))$('#balanceResult details').open=true
    }else if(key==='dsh'){
      const count=result?.data?.tokens
      const month=usageMonth.format(Date.now())+' UTC'
      $('#dshUsage').innerHTML=(deepseekBalance?'<span>DSH · '+month+'</span>':'<h3>'+badge('dsh','mini')+'DeepSeek Harness <small>'+month+'</small></h3>')+
        (count!=null?'<b>'+count.toLocaleString(locale)+' '+tr('jetons dans les journaux locaux')+'</b>':'')+
        (result?.error==='partial'?' '+tr('Relevé incomplet.'):usageNotice(result))
    }else if(key==='opencode'){
      if(!billing&&result)root.querySelector('.bill').hidden=!result.data?.providers.some(p=>p.id==='baseten')
      $('#localCosts').innerHTML=localCosts(result)
      $('#otherProviders').innerHTML=otherProviders(result)
    }else{
      const card=root.querySelector('[data-source="'+key+'"]')
      card.querySelector('h4>span:last-child').innerHTML=checked(result)
      const email=card.querySelector('.quotaAccount')
      if(email){
        if(result?.account!==undefined)accounts[key]=result.account
        email.textContent=accounts[key]||(key==='pro'?tr('Profil 2'):tr('Profil principal'))
      }
      card.querySelector('.quotaContent').innerHTML=quotaRows(result)
    }
  }
  async function load(force){
    refresh.disabled=true
    refresh.classList.add('spin')
    const sources=[...tools]
    if(profiles.opencode.installed)sources.push('opencode')
    if(profiles.dsh?.installed)sources.push('dsh')
    if(deepseekBalance)sources.push('deepseek')
    if(billing)sources.push('baseten')
    await Promise.all(sources.map(async source=>{
      if(!force)render(source)
      const result=await api({op:'usage',source,refresh:force}).catch(()=>({error:'unavailable'}))
      render(source,result)
    }))
    if(root.isConnected&&!tools.length&&!profiles.dsh?.installed&&root.querySelector('.bill').hidden&&!$('#otherProviders').textContent){
      $('#otherProviders').textContent=tr('Aucun relevé disponible.')
    }
    refresh.disabled=false
    refresh.classList.remove('spin')
  }
  refresh.onclick=()=>load(true)
  dialog.showModal()
  load(false)
}
export function linkDialog(items,link) {
  const body='<p class="explain">'+tr('Choisis le fil créé par ce terminal. Seuls les nouveaux fils du même outil, du même profil et du même dossier sont proposés.')+'</p>'+
    items.map(r=>'<label class="bindChoice"><input name="id" type="radio" required value="'+h(r.id)+'"><span><b>'+h(r.title)+'</b><small>'+h(stamp(r.at,'all'))+' / '+h(r.id.slice(-8))+'</small></span></label>').join('')
  modal(tr('Rattacher à une conversation'),body,tr('Rattacher'),data=>link(data.get('id')))
}
export function pickThread({rows,tabs,activeID,lives,drafts,home,open}) {
  if(dialog.open)return
  dialog.setAttribute('aria-label',tr('Changer de conversation'))
  dialog.innerHTML='<div class="picker"><div class="finder">'+icon('search',21)+
    '<input type="search" placeholder="'+tr('Aller à une conversation…')+'" role="combobox" aria-label="'+tr('Aller à une conversation')+'" aria-controls="matches" aria-expanded="true" aria-autocomplete="list" autocomplete="off" spellcheck="false">'+
    btn('cancel','x',tr('Fermer'))+'</div><div id="matches" role="listbox" aria-label="Conversations"></div>'+
    '<div class="pickerHelp"><kbd>↑</kbd><kbd>↓</kbd> '+tr('Choisir')+' <kbd>'+tr('Entrée')+'</kbd> '+tr('Ouvrir')+' <kbd>'+tr('Échap')+'</kbd> '+tr('Annuler')+'</div></div>'
  const field=dialog.querySelector('input'), list=$('#matches')
  const index=new Map(rows.map(r=>[r.id,r]))
  const running=new Map(lives.map(t=>[t.id,t]))
  const ids=new Set([...lives.filter(t=>t.state==='waiting').map(t=>t.id),...tabs,...running.keys()])
  const recent=[...ids].filter(id=>id!==activeID).map(id=>index.get(id)).filter(Boolean)
  if(index.has(activeID))recent.push(index.get(activeID))
  let selected=0, items=[]
  function choose(pos) {
    if(!items.length){field.removeAttribute('aria-activedescendant');return}
    list.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false')
    selected=(pos+items.length)%items.length
    const item=list.querySelector('#match'+selected)
    item.setAttribute('aria-selected','true')
    field.setAttribute('aria-activedescendant',item.id)
    item.scrollIntoView({block:'nearest'})
  }
  function show() {
    const query=fold(field.value.trim())
    const terms=query.split(/\s+/)
    const matches=rows.filter(r=>query?terms.every(t=>r.search.includes(t)):!ids.has(r.id)&&!r.archived&&!r.background)
    if(query)matches.sort((a,b)=>Number(fold(b.title).startsWith(query))-Number(fold(a.title).startsWith(query))||Number(ids.has(b.id))-Number(ids.has(a.id)))
    items=query?matches.slice(0,60):[...recent,...matches.slice(0,7)]
    list.innerHTML=items.map((r,i)=>{
      const t=running.get(r.id)
      const group=query?i===0?tr('Résultats'):'':i===recent.length?tr('Récents'):i===0?tr('Onglets et terminaux'):''
      const detail=label(r)+' / '+(drafts.get(r.id)?.trim()?tr('Brouillon'):pathLabel(r.folder,home))
      return (group?'<div role="presentation" class="finderGroup">'+group+'</div>':'')+
        '<button tabindex="-1" type="button" class="match" id="match'+i+'" data-pos="'+i+'" role="option" aria-selected="false">'+badge(r.tool)+
        '<span class="matchName"><b>'+h(r.title)+'</b><small>'+h(detail)+'</small></span>'+
        (t?status(t):r.id===activeID?'<small>'+tr('À l’écran')+'</small>':'<small>'+h(stamp(r.at))+'</small>')+icon('corner-down-left',15)+'</button>'
    }).join('')||'<p class="emptyMatch">'+tr('Aucun fil trouvé')+'</p>'
    list.scrollTop=0
    choose(0)
  }
  function go(index) {
    const row=items[index]
    if(row){dialog.close();open(row.id)}
  }
  field.oninput=show
  field.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();choose(selected+(e.key==='ArrowDown'?1:-1))
    }else if(e.key==='Enter'){e.preventDefault();go(selected)}
  }
  list.onclick=e=>{
    const b=e.target.closest('[data-pos]')
    if(b)go(+b.dataset.pos)
  }
  dialog.showModal()
  show()
  field.focus()
}
export function otherName(row,action) {
  const form=modal(tr('Renommer dans Relais'),'<label>'+tr('Titre')+'<input maxlength="100" name="title" value="'+h(row.title)+'"></label><p class="note">'+tr('Le titre natif et le raccourci du Bureau restent intacts. Efface le champ pour retrouver le nom d’origine.')+'</p>',tr('Enregistrer'),data=>action(data.get('title')))
  form.elements.title.focus()
  form.elements.title.select()
}
// Prefer complete paragraphs. A long unbroken paste may span several parts.
function summaryParts(text,size){
  const parts=[]
  let at=0
  while(text.length-at>size){
    let end=text.lastIndexOf('\n',at+size-1)+1
    if(end-at<size*.8){
      end=at+size
      if(/[\uDC00-\uDFFF]/.test(text[end]))end--
    }
    parts.push(text.slice(at,end))
    at=end
  }
  if(at<text.length)parts.push(text.slice(at))
  return parts
}

function enableSummary(form,api,source,fork,showFork,handoff){
  const offer=form.querySelector('.summaryOffer'),body=form.querySelector('.formBody')
  const context=form.elements.context,initial=context.value
  const error=form.querySelector('.formError'),heading=form.querySelector('h2')
  const title=heading.textContent
  // Never bring back previously redacted material over a hand-edited draft.
  context.addEventListener('input',()=>{offer.disabled=context.value!==initial})
  let request
  const abandon=()=>request?.abort()
  window.addEventListener('pagehide',abandon)
  dialog.addEventListener('close',()=>{
    abandon()
    window.removeEventListener('pagehide',abandon)
    if(form.isConnected&&!dialog.open)form.remove()
  },{once:true})
  offer.onclick=async()=>{
    if(offer.disabled||context.value!==initial)return
    error.hidden=true
    offer.disabled=true
    offer.setAttribute('aria-busy','true')
    request=new AbortController()
    try{
      const plan=await api({op:'forkReview',id:source.id,key:fork.key,handoff:!!handoff},'rpc',request.signal)
      if(!form.isConnected||!dialog.open||request.signal.aborted||offer.hidden||context.value!==initial)return
      if(['at','length','role','turn'].some(k=>plan.target[k]!==fork.target[k]))
        throw Error(handoff?tr('Le fil a changé. Relance le passage de relais.'):tr('Le message de départ a changé. Sélectionne-le à nouveau.'))
      review(plan)
    }catch(e){
      if(!request.signal.aborted){error.hidden=false;error.textContent=e.message}
    }finally{
      offer.disabled=context.value!==initial
      offer.removeAttribute('aria-busy')
    }
  }
  function review(plan){
    const panel=document.createElement('section'),footer=document.createElement('footer')
    const saved=plan.older[0].role==='summary'
    panel.className='summaryReview'
    panel.innerHTML='<div class="summaryStats"><b>'+badge('dsh','mini')+'DeepSeek Flash <small>Low</small></b>'+
      '<p><span>'+tr('Messages à résumer')+'</span><strong>'+(plan.older.length-Number(saved)).toLocaleString(locale)+'</strong></p>'+
      '<p><span>'+tr('Messages récents gardés en entier')+'</span><strong>'+(plan.recent.length-Number(plan.split)).toLocaleString(locale)+'</strong></p></div>'+
      (saved?'<p class="note">'+tr('Le texte commence par le dernier résumé enregistré.')+'</p>':'')+
      (plan.split?'<p class="note">'+tr('Le message choisi est très long. Son début sera résumé et sa fin restera dans le brouillon.')+'</p>':'')+
      '<p class="warning">'+icon('shield-alert',16)+'<span>'+(plan.masked?tr('Certains secrets ont été remplacés par [***].')+' ':'')+
      tr('Retire les données sensibles. Chaque bloc sera envoyé à DeepSeek avec le résumé précédent. Ces appels utilisent tes crédits.')+'</span></p>'+
      '<label>'+tr('Texte à envoyer à DeepSeek')+' <span class="optional">'+tr('modifiable')+'</span>'+
      '<textarea rows="10" spellcheck="false" autocomplete="off" autocapitalize="off" translate="no"></textarea></label>'+
      '<p class="summarySize note"></p><progress hidden></progress><p class="note summaryState" role="status"></p>'
    footer.className='summaryActions'
    footer.innerHTML='<button type="button" class="lightBtn">'+tr('Retour')+'</button><button type="button" class="primary">'+tr('Envoyer à DeepSeek')+'</button>'
    const back=footer.firstElementChild,send=footer.lastElementChild
    const input=panel.querySelector('textarea'),progress=panel.querySelector('progress')
    const size=panel.querySelector('.summarySize'),status=panel.querySelector('.summaryState')
    input.value=quotedMessages(plan.older)
    input.maxLength=input.value.length
    const count=value=>value.toLocaleString(locale)
    let chunks,index=0,previous='',running=false
    input.oninput=()=>{
      const text=input.value
      chunks=summaryParts(text,plan.blockSize)
      send.disabled=!text.trim()
      size.textContent=count(text.length)+' '+tr('caractères')+' · '+count(chunks.length)+' '+tr(chunks.length===1?'bloc':'blocs')
    }
    input.oninput()
    form.classList.add('summaryMode')
    body.append(panel)
    form.append(footer)
    heading.textContent=tr('Résumer le début')
    dialog.setAttribute('aria-label',heading.textContent)
    body.scrollTop=0
    back.focus({preventScroll:true})
    function leave(){
      abandon()
      panel.remove()
      footer.remove()
      form.classList.remove('summaryMode')
      heading.textContent=title
      dialog.setAttribute('aria-label',title)
      error.hidden=true
      body.scrollTop=0
      if(!fork.summaryReady)offer.focus({preventScroll:true})
    }
    back.onclick=()=>{
      leave()
      if(running){
        error.hidden=false
        error.textContent=tr('Résumé arrêté. Les blocs déjà envoyés peuvent être facturés.')
      }
    }
    send.onclick=async()=>{
      if(running||send.disabled||!panel.isConnected)return
      const signal=request.signal
      running=true
      input.readOnly=send.disabled=true
      error.hidden=true
      progress.hidden=false
      back.textContent=tr('Arrêter')
      progress.max=chunks.length
      try{
        while(index<chunks.length){
          if(index)progress.value=index
          else progress.removeAttribute('value')
          status.textContent=tr('Résumé en cours')+' · '+(index+1)+' / '+chunks.length
          status.scrollIntoView({block:'nearest'})
          const result=await api({review:plan.review,confirm:true,index,count:chunks.length,text:chunks[index],previous},'summary',signal)
          if(signal.aborted||!panel.isConnected||!dialog.open)return
          previous=result.summary
          index++
        }
        const messages=[{role:'deepseek',text:previous},...plan.recent]
        context.value=handoff?transferText(source,messages):forkDraft({messages})
        fork.summaryReady={recent:plan.recent.length-Number(plan.split),split:plan.split}
        leave()
        showFork()
        context.closest('details').open=true
        context.setSelectionRange(0,0)
        context.scrollTop=0
        context.scrollIntoView({block:'center'})
      }catch(e){
        if(signal.aborted||!panel.isConnected)return
        running=false
        progress.hidden=true
        input.readOnly=index>0
        status.textContent=''
        error.hidden=false
        error.textContent=e.message
        back.textContent=tr('Retour')
        send.disabled=false
        send.textContent=tr('Réessayer ce bloc')
      }
    }
  }
}

function historyLabel(pack,recent){
  const count=(n,one,many)=>n.toLocaleString(locale)+' '+tr(n===1?one:many)
  const messages=n=>count(n,'message','messages')
  if(pack.summaryReady){
    const {recent,split}=pack.summaryReady
    return tr('Résumé DeepSeek')+' + '+(split?tr('fin du message'):messages(recent))
  }
  if(recent)return pack.recentClipped?tr('Extrait du dernier message'):
    pack.recent.length===1?tr('Dernier message'):pack.recent.length+' '+tr('derniers messages')
  const saved=pack.messages[0]?.role==='summary'
  const {full,excerpts,omitted}=pack.coverage
  const parts=[]
  if(saved)parts.push(tr('Résumé enregistré'))
  if(!saved&&!pack.shortened)parts.push(tr('Depuis le début'))
  if(full)parts.push(pack.shortened?count(full,'message entier','messages entiers'):messages(full))
  if(excerpts)parts.push(count(excerpts,'extrait','extraits'))
  if(omitted)parts.push(count(omitted,'message écarté','messages écartés'))
  return parts.join(' · ')
}
export function launchDialog({cfg,rows,row,source,handoff,fork,api,onStart,onModel,onlyModel=false,defaultFolder}) {
  const resume=!!row
  const defaultSuffix=matchMedia('(max-width:445px)').matches?'':' '+tr('(par défaut)')
  let preferFull=!resume&&cfg.allowExtended&&cfg.preferExtended
  let manualEffort=false
  const preferredLevel=levels=>!resume&&cfg.preferXhigh&&!manualEffort&&
    ['xhigh','high','medium','low'].find(level=>levels.includes(level))
  const preferred=fork?source.tool:source?.tool==='codex'?'agy':'codex'
  let tool=row?.tool||(cfg.profiles[preferred]?.installed?preferred:engines.find(k=>cfg.profiles[k]?.installed&&k!==source?.tool)||source?.tool||preferred)
  if(!cfg.profiles[tool]?.installed)tool=engines.find(k=>cfg.profiles[k].installed)||'codex'
  const folder=defaultFolder||row?.folder||source?.folder||cfg.home
  const heading=fork?tr('Nouveau fil à partir d’ici'):onlyModel?tr('Modèle et effort'):resume?tr('Reprendre la discussion'):source?tr('Passer le relais'):tr('Nouvelle discussion')
  const title=source?tr('Suite de')+' '+source.title:''
  const accounts=cfg.profiles.agy?.accounts||{}
  const pack=fork||handoff
  const canSummarize=cfg.deepseekSummaries&&pack?.shortened
  const summary=canSummarize?'<button type="button" class="summaryOffer" hidden>'+badge('dsh','mini')+'<span><b>'+tr('Résumer le début')+
      '</b><small>DeepSeek Flash · Low</small></span>'+icon('chevron-right',17)+'</button>':''
  const range=handoff?.recent?'<select name="range" aria-label="'+tr('Historique')+'"><option value="recent">'+
    h(historyLabel(pack,true))+'</option><option value="full">'+h(pack.shortened?tr('Extraits du fil entier'):historyLabel(pack,false))+'</option></select>':''
  const forkHead=source?'<div class="forkPoint">'+badge(source.tool,'mini')+'<div><b>'+
    (fork?tr('Jusqu’à ce message inclus'):tr('Dernier échange enregistré'))+'</b><p>'+h(pack.quote)+'</p>'+
    (fork?.target.turn?'<label id="forkChoice" hidden><input type="checkbox" name="nativeFork" checked> '+tr('Copier le fil avec Codex')+'</label>':'')+
    range+'<strong id="forkInfo" aria-live="polite"></strong><small id="forkHint"></small>'+
    '<details class="handoff"><summary>'+tr('Voir et modifier le texte')+icon('chevron-down',14)+'</summary>'+
    '<textarea rows="7" name="context" aria-label="'+tr('Contexte à transmettre')+'" maxlength="110000" autocomplete="off" spellcheck="false" translate="no"></textarea>'+
    '<div class="note">'+tr('Retire les données sensibles avant l’envoi.')+'</div></details></div></div>'+summary:''
  const body=forkHead+(resume?'<div class="contextLine">'+badge(tool)+'<div><b>'+h(row.title)+'</b><small>'+h(label(row))+'</small></div></div>':
    '<fieldset><legend>'+(source?tr('Outil de destination'):tr('Outil'))+'<span class="pickedName"></span></legend><div class="agentChoices">'+engines.map(id=>
      '<button type="button" data-choice="'+id+'" aria-label="'+names[id]+'" title="'+(id==='dsh'?'DeepSeek Harness (DSH)':names[id])+'" '+(!cfg.profiles[id]?.installed?'disabled':'')+'>'+badge(id)+'<span>'+names[id]+'</span></button>').join('')+'</div></fieldset>'+
    '<label id="proRow" hidden>'+tr('Compte Antigravity')+'<select name="pro"><option value="">'+h(accounts.agy||tr('Profil principal'))+'</option><option value="pro">'+h(accounts.pro||tr('Profil 2'))+'</option></select></label>'+
    (source?'<details class="destination"><summary>'+icon('folder',15)+'<span></span>'+icon('chevron-down',14)+'</summary>':'')+
    '<label>'+tr('Nom du fil')+' <span class="optional">'+tr('facultatif')+'</span><input name="name" maxlength="100" placeholder="'+tr('Nom automatique')+'" value="'+h(title.slice(0,100))+'"></label>')+
    (!onlyModel?'<label>'+tr('Dossier de travail')+'<input required name="folder" list="folders" aria-describedby="folderNote" autocomplete="off" spellcheck="false" value="'+h(folder)+'"></label>'+
      '<p class="note" id="folderNote"></p>'+
      '<datalist id="folders">'+[...new Set([...cfg.projects,...rows.map(r=>r.folder).filter(f=>f?.startsWith(cfg.home+'/'))])].map(p=>'<option value="'+h(p)+'">'+h(pathLabel(p,cfg.home))+'</option>').join('')+'</datalist>':'')+
    (source?'</details>':'')+
    '<div class="fields"><label>'+tr('Modèle')+'<select name="model" id="model"></select></label><label>Effort<select name="effort" id="effort"></select></label></div>'+
    '<label id="ownModel" hidden>'+tr('Identifiant du modèle')+'<input name="customModel" spellcheck="false" autocomplete="off" maxlength="150"></label>'+
    '<p class="note" id="nativeNote"></p>'+
    (!onlyModel&&(cfg.allowExtended||cfg.profiles.dsh?.installed)?'<label id="accessRow">'+tr('Droits au lancement')+'<select name="rights" required></select></label>'+
      '<div class="warning" id="permissions" hidden>'+icon('shield-alert',19)+'<div id="rightText"></div></div>':'')
  let form=modal(heading,body,source?tr('Préparer le fil'):onlyModel?tr('Appliquer'):resume?tr('Reprendre'):tr('Ouvrir'),async data=>{
    const pick=data.get('model')
    let selected=pick==='__custom'?data.get('customModel').trim():pick||forkModel||row?.presetModel||(!row&&tool==='opencode'?cfg.profiles.opencode.model:'')
    const inheritedEffort=forkEffort||row?.presetEffort||(onlyModel?row?.effort:'')
    const effort=inputs.effort.disabled?'':data.get('effort')||(!pick&&inheritedEffort)||''
    if(tool==='agy'&&effort&&!pick&&families.has(initial?.id))selected=initial.id
    if(pick==='__custom'&&!selected)throw Error(tr('Indique le modèle à utiliser.'))
    if(onlyModel) {
      if(!selected&&!row.model)throw Error(tr('Choisis le modèle à utiliser.'))
      await onModel(selected||row.model,effort)
      return
    }
    const full=data.get('rights')==='full'
    const readOnly=tool==='dsh'&&inputs.rights?.value==='read'
    const dir=data.get('folder').trim().replace(/^~(?=\/|$)/,cfg.home)
    const native=nativeFork()
    const history=source&&!native&&data.get('context').trim()?{text:data.get('context'),label:coverage()}:null
    const result=await api({op:'start',tool,id:row?.id,folder:dir,model:selected,effort,pro:row?!!row.pro:tool==='agy'&&!!data.get('pro'),
      full,confirmFull:full,readOnly,title:data.get('name')||'',source:source?.id,
      fork:native?{key:fork.key,turn:fork.target.turn}:undefined})
    await onStart(result,fork?forkQuestion():'',history)
  })
  const inputs=form.elements
  let editedFolder=false
  function folderHint(){
    if(resume)return
    if(source){
      const label=form.querySelector('.destination summary span')
      label.title=inputs.folder.value
      label.textContent=tr('Nom et dossier')+' · '+pathLabel(inputs.folder.value,cfg.home)
      return
    }
    const dir=inputs.folder.value.trim().replace(/^~(?=\/|$)/,cfg.home).replace(/\/+$/,'')
    $('#folderNote').textContent=tool==='cc'&&dir===cfg.home?tr('Choisis un dossier de projet pour éviter de confirmer à chaque lancement.'):''
  }
  inputs.folder?.addEventListener('input',()=>{editedFolder=true;folderHint()})
  const pro=()=>tool==='agy'&&(row?!!row.pro:!!inputs.pro?.value)
  let request=0,initial,forkModel='',forkEffort='',dshModels=[]
  const match=()=>fork&&tool===source.tool&&pro()===!!source.pro
  const nativeFork=()=>fork?.target.turn&&tool==='codex'&&!inputs.nativeFork.disabled&&inputs.nativeFork.checked
  const families=new Map()
  const confirm=form.querySelector('button[type=submit]')
  const actionText=confirm.textContent
  if(inputs.rights)form.querySelector('footer').before($('#permissions'))
  if(fork)inputs.context.value=forkDraft(fork)
  if(handoff)inputs.context.value=transferText(source,handoff.messages,handoff.shortened)
  if(fork&&source.pro&&cfg.profiles.agy?.pro)inputs.pro.value='pro'
  let edited=false
  const recentRange=()=>inputs.range?.value==='recent'
  const coverage=()=>edited?(inputs.context.value.trim()?tr('Texte modifié'):tr('Aucun historique')):
    historyLabel(pack,recentRange())
  function showFork(){
    if(!pack)return
    // Never switch back to the original after a redaction or a summary,
    // even if the native option was checked before changing tools.
    if(inputs.nativeFork){
      inputs.nativeFork.disabled=edited||!!pack.summaryReady
      if(inputs.nativeFork.disabled)inputs.nativeFork.checked=false
      $('#forkChoice').hidden=tool!=='codex'||inputs.nativeFork.disabled
    }
    const native=!!nativeFork()
    $('.handoff').hidden=inputs.context.disabled=native
    inputs.folder.readOnly=native
    if(native)inputs.folder.value=folder
    folderHint()
    if(canSummarize)form.querySelector('.summaryOffer').hidden=native||!!pack.summaryReady||recentRange()
    if(inputs.range){
      inputs.range.disabled=!!pack.summaryReady||edited
      inputs.range.hidden=edited
      if(pack.summaryReady)inputs.range.selectedOptions[0].textContent=coverage()
    }
    const info=$('#forkInfo')
    info.hidden=!!inputs.range&&!edited&&(recentRange()||!pack.shortened||!!pack.summaryReady)
    info.textContent=native?tr('Copie directe par Codex'):coverage()
    $('#forkHint').textContent=native?tr('Codex garde son contexte jusqu’ici. La suite reste dans l’original.'):
      (pack.masked?tr('Certains secrets ont été remplacés par [***].')+' ':'')+
      (fork?tr('Sans la suite ni les pièces jointes.'):tr('Texte seul, sans les pièces jointes ni les étapes intermédiaires.'))
    confirm.title=tr('Le fil d’origine reste intact. Tu décideras quand envoyer ta demande.')
  }
  inputs.nativeFork?.addEventListener('change',showFork)
  if(canSummarize)enableSummary(form,api,source,pack,showFork,handoff)
  if(pack){
    const full=inputs.context.value
    const recent=handoff?.recent&&transferText(source,handoff.recent,handoff.recentClipped)
    const original=()=>recentRange()?recent:full
    if(inputs.range){
      inputs.context.value=original()
      inputs.range.onchange=()=>{
        inputs.context.value=original()
        showFork()
      }
    }
    // A range change or native copy must never undo a manual redaction.
    inputs.context.addEventListener('input',()=>{
      edited=!!pack.summaryReady||inputs.context.value!==original()
      showFork()
    })
    inputs.folder.addEventListener('invalid',()=>{form.querySelector('.destination').open=true})
  }
  function dshLevels(preferred){
    const selected=dshModels.find(m=>m.id===inputs.model.value)
    const levels=selected?.efforts||[]
    const value=preferredLevel(levels)||(levels.includes(preferred)?preferred:selected?.effort)
    inputs.effort.replaceChildren()
    const needsModel=!selected&&dshModels.some(m=>m.efforts?.length)
    inputs.effort.disabled=!levels.length
    inputs.effort.parentElement.hidden=!levels.length&&!needsModel
    if(!value)inputs.effort.add(new Option(needsModel?tr('Choisis un modèle'):tr('Par défaut'),''))
    for(const id of levels){
      const suffix=id===selected.effort?defaultSuffix:''
      inputs.effort.add(new Option((effortNames[id]||id)+suffix,id,false,id===value))
    }
    inputs.model.title=inputs.model.selectedOptions[0]?.textContent||''
  }
  function dshChoices(models){
    dshModels=models
    const saved=match()&&models.find(m=>m.id===source.model)
    const active=saved||models.find(m=>m.preferred)
    inputs.model.replaceChildren()
    if(!models.some(m=>m.preferred))inputs.model.add(new Option(tr('Par défaut'),''))
    for(const m of models){
      const suffix=m.preferred?defaultSuffix:''
      inputs.model.add(new Option(m.label+suffix,m.id,false,m===active))
    }
    inputs.model.disabled=false
    dshLevels(saved?source.effort:'')
    permissions()
  }
  const levelOptions=()=>{
    if(tool==='dsh')return dshLevels(inputs.effort.value)
    const p=cfg.profiles[tool],id=inputs.model.value
    const current=inputs.effort.value
    const family=tool==='agy'?(id?families.get(id):initial):null
    const fixed=!!family?.fixed
    inputs.effort.disabled=inputs.effort.parentElement.hidden=fixed
    if(tool==='agy')$('#nativeNote').textContent=fixed?tr('Avec Orchestrator, règle l’effort dans le menu /model du terminal.'):tr('Le niveau disponible dépend du modèle.')
    const variants=family?.efforts?.length?p.efforts.filter(k=>family.efforts.includes(k)):
      p.models.find(m=>m.id===(id||forkModel||row?.model||p.model))?.efforts||p.efforts
    const native=(!id&&(row?.effort||family?.effort||(match()&&source.effort)))||p.effort
    forkEffort=match()&&!id&&variants.includes(native)?native:''
    const active=id||forkModel||row?.model||(pro()?p.proModel:p.model)||''
    const wanted=!fixed&&id!=='__custom'&&(tool!=='opencode'||active)&&preferredLevel(variants)
    const first=wanted||native
    inputs.effort.innerHTML='<option value="'+(wanted||'')+'">'+(first&&variants.includes(first)?h(effortNames[first]||first)+defaultSuffix:tr('Par défaut'))+'</option>'+
      variants.filter(k=>k!==first&&k!=='default').map(k=>'<option value="'+h(k)+'">'+h(effortNames[k]||k)+'</option>').join('')
    if(!wanted&&current!==first&&variants.includes(current))inputs.effort.value=current
    inputs.model.title=tool==='cc'||tool==='agy'?inputs.model.selectedOptions[0].textContent:active
    $('#ownModel').hidden=id!=='__custom'
    inputs.customModel.required=id==='__custom'
  }
  function choices(extra=[]) {
    const p=cfg.profiles[tool],old=inputs.model.value
    inputs.model.disabled=false
    if(tool==='agy'&&fork)confirm.disabled=false
    let original=(match()&&source.model)||row?.model||(pro()?p.proModel:p.model)
    const observed=rows.filter(r=>r.tool===tool&&r.model&&!r.background&&(tool!=='agy'||!!r.pro===pro())).slice(0,250)
    let entries=[...p.models,...extra,...observed.map(r=>({id:r.model}))]
    if(tool==='agy'){
      families.clear()
      // Only the native catalogue knows which levels this account can use.
      for(const entry of extra.length?extra:entries){
        if(typeof entry.id!=='string')continue
        const m=agyModel(entry.id,entry.label)
        if(!families.has(m.id))families.set(m.id,{id:m.id,label:m.label,fixed:m.fixed,efforts:[]})
        if(extra.length&&m.effort)families.get(m.id).efforts.push(m.effort)
      }
      initial=agyModel(original||'')
      const current=families.get(initial.id)||[...families.values()].find(m=>m.label===initial.id)
      if(current)initial={...current,effort:initial.effort}
      original=initial.id
      entries=[...families.values()]
      if(extra.length)(cfg.agyCatalog??=new Map()).set(pro(),new Map(families))
    }
    const all=new Map()
    // Un alias du catalogue et sa version observée dans un fil désignent le même choix.
    const aliases=new Map(p.models.filter(m=>m.resolved).map(m=>[m.resolved,m.id]))
    for(const entry of entries){
      const id=aliases.get(entry.id)||entry.id
      if(!id||all.has(id)||!/^[a-z0-9][a-z0-9.:_+@/()-]*$/i.test(id))continue
      all.set(id,entry.label&&entry.label!==id?entry.label:model(id))
    }
    const first=aliases.get(original)||original
    if(match()&&source.model&&first&&/^[a-z0-9][a-z0-9.:_+@/()-]{0,150}$/i.test(first))forkModel=first
    const fallback=resume?tr('Modèle du fil'):tr('Modèle de l’outil')
    const current=all.get(first)||(!original?fallback:tool==='agy'?initial.label:model(original))
    all.delete(first)
    for(const [id,name] of all)if(name===current)all.delete(id)
    inputs.model.innerHTML='<option value="">'+h(current)+defaultSuffix+'</option>'+[...all].map(([id,name])=>'<option value="'+h(id)+'">'+h(name)+'</option>').join('')+'<option value="__custom">'+tr('Autre modèle…')+'</option>'
    if(all.has(old)||old==='__custom')inputs.model.value=old
    levelOptions()
  }
  function permissions(){
    const loading=(!!fork&&tool==='agy'||tool==='dsh'&&!resume)&&inputs.model.disabled
    confirm.disabled=loading
    if(!inputs.rights)return
    const full=inputs.rights.value==='full'
    const savedFull=tool==='dsh'&&row?.full
    $('#permissions').hidden=!full&&!savedFull
    $('#nativeNote').hidden=tool==='dsh'&&full&&!resume
    confirm.disabled=loading||!!savedFull&&!full
    confirm.classList.toggle('extended',full)
    confirm.innerHTML=full?icon('shield-alert',17)+'<span>'+h(actionText)+'<small>'+tr('Droits étendus')+'</small></span>':h(actionText)
    if(tool==='dsh'){
      $('#rightText').textContent=savedFull&&!cfg.allowExtended?tr('Ce fil utilise les droits étendus. Ils sont désactivés dans Relais.'):
        tr('DSH pourra agir hors du dossier de travail sans les confirmations habituelles. Le fil gardera ces droits.')
    }else{
      const text=tool==='opencode'?tr('OpenCode approuvera les demandes sauf refus explicite.'):tool==='codex'?tr('Aucune confirmation et aucune isolation du terminal.'):tr('Les demandes d’autorisation des outils seront acceptées automatiquement.')
      $('#rightText').textContent=text
    }
    if(full&&cfg.remoteUntil)$('#rightText').textContent+=' '+tr('Confirme avec ta clé d’accès.')
  }
  function switchTool(){
    if(!resume&&!source&&!editedFolder&&folder===cfg.home){
      inputs.folder.value=tool==='cc'&&cfg.ccFolder?cfg.ccFolder:folder
    }
    folderHint()
    forkModel=forkEffort=''
    manualEffort=false
    showFork()
    if(!resume)form.querySelector('.pickedName').textContent=' · '+label({tool})
    $$('[data-choice]').forEach(x=>{x.classList.toggle('picked',x.dataset.choice===tool);x.setAttribute('aria-pressed',x.dataset.choice===tool)})
    if($('#proRow'))$('#proRow').hidden=!(tool==='agy'&&cfg.profiles.agy.pro)
    inputs.model.innerHTML=''
    inputs.effort.innerHTML=''
    const acp=tool==='dsh'
    form.querySelector('.fields').hidden=acp&&resume
    inputs.model.disabled=inputs.effort.disabled=acp&&resume
    if(inputs.rights){
      const field=inputs.rights
      $('#accessRow').hidden=!acp&&!cfg.allowExtended
      field.replaceChildren()
      if(acp&&row?.full){
        field.add(new Option(tr('Confirmer les droits de ce fil'), ''))
      }else{
        field.add(new Option(acp?tr('Écriture dans le dossier de travail'):tr('Réglages habituels de l’outil'),'normal'))
        if(acp)field.add(new Option(tr('Lecture seule'),'read'))
      }
      if(cfg.allowExtended)field.add(new Option(tr('Autorisations étendues'),'full',false,!!preferFull))
      if(acp&&row?.dshMode==='read-only')field.value='read'
      field.disabled=acp&&resume&&(!row.full||!cfg.allowExtended)
    }
    if(acp||tool==='agy'){
      $('#ownModel').hidden=true
      inputs.customModel.required=false
      if(acp&&inputs.folder)inputs.folder.readOnly=!!row
      if(tool==='agy'||!resume){
        initial=null
        inputs.model.add(new Option(tr('Chargement des modèles…'),''))
        inputs.model.title=''
        inputs.model.disabled=inputs.effort.disabled=true
        // Reserve the effort row so a slow catalog cannot move the rights
        // selector out of view after a choice on a short screen.
        inputs.effort.parentElement.hidden=!acp
        if(acp)inputs.effort.add(new Option(tr('Par défaut'),''))
      }
    }else choices()
    permissions()
    const tag=++request
    const note=$('#nativeNote')
    note.textContent=acp&&resume?tr('DSH conserve les droits du fil. Tu peux les modifier sous le message après la reprise.'):tool==='opencode'?tr('La variante d’effort dépend du fournisseur.'):''
    if(acp&&!resume){
      api({op:'models',tool}).then(extra=>{
        if(tag===request&&form.isConnected)dshChoices(extra)
      }).catch(()=>{
        if(tag!==request||!form.isConnected)return
        dshChoices([])
        note.textContent=tr('Catalogue indisponible. Tu peux régler DSH après l’ouverture.')
      })
    }else if(['opencode','agy'].includes(tool)){
      api({op:'models',tool,pro:pro()}).then(extra=>{
        if(tag===request&&form.isConnected)choices(extra)
      }).catch(e=>{
        if(tag!==request||!form.isConnected)return
        if(tool==='agy')choices()
        note.textContent=e.message
      })
    }
  }
  for(const button of form.querySelectorAll('[data-choice]'))button.onclick=()=>{
    tool=button.dataset.choice
    switchTool()
  }
  inputs.model.onchange=levelOptions
  inputs.effort.onchange=()=>{manualEffort=true}
  inputs.pro?.addEventListener('change',switchTool)
  inputs.rights?.addEventListener('change',()=>{
    // A one-off permission on one tool is not approval for another.
    if(inputs.rights.value!=='full')preferFull=false
    permissions()
    inputs.rights.scrollIntoView({block:'nearest'})
  })
  switchTool()
  if(!resume&&!fork&&!matchMedia('(max-width:680px)').matches)form.querySelector('[name=name]')?.focus()
}
const accessOptions={
  dsh:{
    read:[tr('Lecture seule'),tr('Pour relire le projet. DSH doit demander ton accord avant de modifier ses fichiers.')],
    normal:[tr('Écriture dans le dossier'),tr('DSH peut modifier le projet et les fichiers temporaires. Il peut te demander une autorisation pour écrire ailleurs.')],
    full:[tr('Droits étendus'),tr('DSH peut agir hors du dossier sans les confirmations habituelles. Il refuse les actions qui exigent encore ton accord.')]
  },
  codex:{
    normal:[tr('Profil habituel'),tr('Codex reprend les réglages de ton profil, y compris les autorisations déjà accordées.')],
    read:[tr('Lecture seule'),tr('Codex peut examiner le projet. Écrire dans le projet nécessite une autorisation.')],
    project:[tr('Écriture dans le dossier'),tr('Codex peut modifier le projet et te demander de valider les actions hors de son environnement isolé.')],
    auto:[tr('Examen automatique'),tr('Codex garde le projet isolé et confie les demandes à un examen automatique qui peut les accepter à ta place.')],
    full:[tr('Droits étendus'),tr('Codex exécute les commandes sans isolation ni demande de confirmation, même hors du projet.')]
  },
  cc:{
    normal:[tr('Profil habituel'),tr('Le mode de ton profil reprend effet. Il peut déjà autoriser certaines actions automatiquement.')],
    plan:[tr('Plan'),tr('Explore le projet et prépare un plan avant de passer aux modifications.')],
    manual:[tr('Manuel'),tr('Demande ton accord pour les actions qui ne sont pas déjà autorisées par tes règles.')],
    edits:[tr('Modifications acceptées'),tr('Accepte les modifications de fichiers et certaines commandes courantes. Les autres peuvent nécessiter ton accord.')],
    auto:[tr('Examen automatique'),tr('Si le compte et le modèle le permettent, un contrôle automatique autorise ou bloque les actions à ta place.')],
    full:[tr('Droits étendus'),tr('Ignore les demandes de permission habituelles. Des commandes peuvent modifier des fichiers hors du projet.')]
  },
  agy:{
    normal:[tr('Profil habituel'),tr('Antigravity reprend les règles et le mode de démarrage du profil sélectionné.')],
    plan:[tr('Plan'),tr('Antigravity propose un plan avant de modifier le projet.')],
    edits:[tr('Modifications acceptées'),tr('Antigravity accepte les modifications de fichiers. Les commandes peuvent encore demander ton accord.')],
    auto:[tr('Auto'),tr('Autorise les modifications du projet et les commandes jugées sûres. Sans isolation ou compte compatible, le mode habituel peut rester actif.')],
    full:[tr('Droits étendus'),tr('Désactive l’isolation et la plupart des confirmations. Les interdictions explicites restent en vigueur.')]
  },
  opencode:{
    normal:[tr('Profil habituel'),tr('OpenCode suit les règles du projet et de ton profil pour autoriser, refuser ou demander confirmation.')],
    full:[tr('Accord automatique'),tr('OpenCode accepte les demandes à ta place, sauf celles que tes règles interdisent explicitement.')]
  }
}
export function accessButton(t){
  const choice=accessOptions[t.tool]?.[t.access]
  if(!choice)return ''
  const [name,help]=choice
  const status=t.full?'shield-alert':t.access==='read'?'eye':'shield'
  return '<button class="accessPick'+(t.full?' access':'')+'" data-act="permissions" aria-haspopup="dialog" aria-label="'+
    h(tr('Droits du fil')+' / '+name)+'" title="'+h(help)+'">'+icon(status,15)+h(name)+icon('chevron-down',13)+'</button>'
}
export function refreshAccess(live){
  if(dialog.open)dialog.querySelector('form')?.updateAccess?.(live)
}
export function accessDialog(t,cfg,apply){
  const allowed=cfg.profiles[t.tool].access
  const options=Object.entries(accessOptions[t.tool]).filter(([mode])=>allowed.includes(mode)||mode===t.access)
  const note=t.dsh?tr('DSH garde ce choix pour ce fil. Il prend effet au prochain message, sans redémarrage.'):
    tr('Relais relance ce terminal sur le même fil. Le brouillon est conservé. Le texte non envoyé dans le terminal sera perdu.')
  const body='<fieldset class="accessChoices"><legend>'+badge(t.tool,'mini')+h(label(t))+'</legend>'+
    options.map(([mode,[name,help]])=>'<label class="bindChoice" title="'+h(help)+'">'+
      '<input type="radio" name="access" value="'+mode+'" '+(t.access===mode?'checked':'')+'>'+
      '<span><b>'+h(name)+'</b>'+(mode===t.access?'<em>'+(t.dsh?tr('Actuel'):tr('Au lancement'))+'</em>':'')+'<small>'+h(help)+'</small></span></label>').join('')+
    '</fieldset><div class="accessNote"><p class="note">'+h(note)+'</p><p class="accessHint" role="status" hidden></p></div>'
  const form=modal(tr('Droits du fil'),body,tr('Appliquer'),async data=>{
    const mode=data.get('access')
    if(!mode||mode===t.access)return false
    choices.disabled=true
    try{await apply(mode)}finally{choices.disabled=false}
  })
  const confirm=form.querySelector('button[type=submit]'),hint=form.querySelector('.accessHint')
  const choices=form.querySelector('.accessChoices')
  form.querySelector('footer').before(form.querySelector('.accessNote'))
  let live=t
  form.updateAccess=(current=live)=>{
    live=current
    if(choices.disabled)return
    const mode=form.querySelector('input:checked')?.value
    const reason=live?.key!==t.key?tr('Le terminal a changé. Rouvre le sélecteur.'):
      live.access!==t.access?tr('Les droits ont changé. Rouvre le sélecteur.'):
      !live.linked?tr('Le fil doit être enregistré pour relancer ce terminal.'):
      live.direct?tr('Quitte le direct dans les autres onglets avant de changer les droits.'):
      live.state!=='idle'||live.attention?tr('Attends que le terminal soit au repos pour changer les droits.'):
      live.dsh&&!live.dsh.canSwitch?tr('Cette version de DSH ne permet pas de changer les droits dans le fil.'):
      options.length===1?tr('Les autres modes sont désactivés dans Relais.'):''
    hint.hidden=!reason
    hint.textContent=reason
    form.querySelector('.accessNote .note').textContent=note+(mode==='full'&&mode!==t.access&&cfg.remoteUntil?' '+tr('Confirme avec ta clé d’accès.'):'')
    confirm.classList.toggle('extended',mode==='full')
    confirm.textContent=t.dsh?(mode==='full'?tr('Activer les droits étendus'):tr('Appliquer')):
      mode==='full'?(t.tool==='opencode'?tr('Relancer en accord automatique'):tr('Relancer en droits étendus')):tr('Relancer ce terminal')
    confirm.disabled=!!reason||!mode||mode===t.access
  }
  form.onchange=e=>{
    form.updateAccess()
    e.target.closest('label')?.scrollIntoView({block:'nearest'})
  }
  form.updateAccess()
  form.querySelector('input:checked')?.focus()
}
export function harnessSettings(settings,apply){
  const field=(title,key,items)=>items.length?'<label>'+h(title)+'<select name="'+key+'">'+items.map(o=>
    '<option value="'+h(o.id)+'" '+(settings[key]===o.id?'selected':'')+'>'+h(key==='effort'?effortNames[o.id]||o.label:o.label)+'</option>'
  ).join('')+'</select></label>':''
  const fields=field(tr('Modèle'),'model',settings.models)+field(tr('Effort de raisonnement'),'effort',settings.efforts)
  if(!fields)throw Error(tr('Aucun réglage proposé par DSH.'))
  modal('DeepSeek Harness',fields,tr('Appliquer'),data=>apply(data.get('model')||'',data.get('effort')||''))
}
export function controlsModal(row,onControl,onStop,onOpenModel) {
  const title=label(row)+' '+tr('· Réglages')
  const isCodex=row.tool==='codex'
  const effort=row.fixedEffort?'':'<small>'+h(effortNames[row.effort]||tr('Effort de l’outil'))+'</small>'
  const body='<div class="contextLine">'+badge(row.tool)+'<div><b>'+h(row.modelLabel||model(row.model)||tr('Session active'))+'</b>'+effort+'</div></div>'+
    '<p class="explain">'+(row.tool==='opencode'?tr('Change le modèle et la variante de cette discussion.'):tr('Ouvre le sélecteur natif du terminal. Les choix s’appliquent à la session en cours.'))+'</p>'+
    '<button type="button" data-ctrl="model" class="menuBtn">'+icon('box')+(isCodex||row.tool==='opencode'?tr('Modèle et effort'):tr('Changer de modèle'))+icon('chevron-right')+'</button>'+
    (isCodex||row.tool==='opencode'||row.fixedEffort?'':'<button type="button" data-ctrl="effort" class="menuBtn">'+icon('gauge')+tr('Régler l’effort')+icon('chevron-right')+'</button>')+
    '<p class="note">'+tr('Tu peux changer les droits sous la zone de saisie des messages.')+'</p>'
  const form=modal(title,body,tr('Fermer'))
  form.querySelector('[data-act=cancel].lightBtn').textContent=tr('Arrêter le terminal')
  form.querySelector('[data-act=cancel].lightBtn').removeAttribute('data-act')
  form.querySelector('.lightBtn').onclick=()=>{dialog.close();onStop()}
  for(const button of form.querySelectorAll('[data-ctrl]'))button.onclick=()=>{
    dialog.close()
    if(row.tool==='opencode')onOpenModel()
    else onControl(button.dataset.ctrl)
  }
}
