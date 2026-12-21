import {tr,locale} from './locale.js'
import {$, $$, h, icon, badge, btn, names, engines, label, model, agyModel, effortNames, transferText, pathLabel, fold, status, stamp} from './ui.js'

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
    if(!form.reportValidity())return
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
const usageDate=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const usageMonth=new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'})
function usageNotice(result){
  if(!result)return '<span class="loadingUsage">'+icon('loader-circle',15)+' '+tr('Lecture en cours…')+'</span>'
  if(!result.error)return ''
  const reason=({absent:tr('Outil non installé.'),key:tr('Clé Baseten inaccessible.'),trust:tr('Le dossier de consultation doit déjà être approuvé.'),
    http401:tr('Clé Baseten refusée.'),http403:tr('Accès à la facturation refusé.'),http429:tr('Trop de demandes. Réessaie plus tard.'),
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
export function usageDialog(api,{profiles,billing}){
  if(dialog.open)return
  const labels={codex:'Codex',cc:'Claude Code',agy:'Antigravity',pro:'Antigravity'}
  const accounts=profiles.agy?.accounts||{}
  const tools=Object.keys(labels).filter(k=>k==='pro'?profiles.agy?.pro:profiles[k]?.installed)
  dialog.setAttribute('aria-label',tr('Usages et coûts'))
  dialog.innerHTML='<header><h2>'+tr('Usages et coûts')+'</h2><button class="textBtn" type="button" id="refreshUsage">'+icon('refresh-cw',15)+tr('Actualiser')+'</button>'+btn('cancel','x',tr('Fermer'))+'</header>'+
    '<div class="usageBody"><section class="bill" '+(billing?'':'hidden')+'><div class="billHead"><div><h3>Baseten <span id="billTime"></span></h3><p>'+(billing?tr('API de modèles du compte'):tr('Estimation locale'))+' · '+usageMonth.format(Date.now())+' UTC</p></div></div>'+
    '<div id="billResult"></div><div id="localCosts"></div></section>'+
    (tools.length?'<h3>'+tr('Quotas restants')+' <small>'+icon('rotate-cw',12)+' '+tr('Remise à zéro en heure locale')+'</small></h3>':'')+'<div class="quotaGrid">'+tools.map(k=>
      '<section class="quotaCard" data-source="'+k+'"><h4>'+badge(k==='pro'?'agy':k,'mini')+labels[k]+'<span></span></h4>'+
      (k==='agy'||k==='pro'?'<p class="quotaAccount"></p>':'')+'<div class="quotaContent"></div></section>'
    ).join('')+'</div><div id="otherProviders"></div><div id="dshUsage"></div></div>'
  const root=dialog.querySelector('.usageBody'),refresh=dialog.querySelector('#refreshUsage')
  const render=(key,result)=>{
    if(!root.isConnected||!dialog.open)return
    if(key==='baseten'){
      const expanded=$('#billResult details')?.open
      $('#billTime').innerHTML=checked(result)
      $('#billResult').innerHTML=bill(result)
      if(expanded&&$('#billResult details'))$('#billResult details').open=true
    }else if(key==='dsh'){
      const count=result?.data?.tokens
      $('#dshUsage').innerHTML='<h3>'+badge('dsh','mini')+'DeepSeek Harness <small>'+usageMonth.format(Date.now())+' UTC</small></h3>'+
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
    if(billing)sources.push('baseten')
    await Promise.all(sources.map(async source=>{
      if(!force)render(source)
      const result=await api({op:'usage',source,refresh:force}).catch(()=>({error:'unavailable'}))
      render(source,result)
    }))
    if(root.isConnected&&!tools.length&&root.querySelector('.bill').hidden&&!$('#otherProviders').textContent){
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
  modal(tr('Rattacher au fil HTML'),body,tr('Rattacher'),data=>link(data.get('id')))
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
export function launchDialog({cfg,rows,row,source,messages,api,onStart,onModel,onlyModel=false,defaultFolder}) {
  const resume=!!row
  const preferred=source?.tool==='codex'?'agy':'codex'
  let tool=row?.tool||(cfg.profiles[preferred]?.installed?preferred:engines.find(k=>cfg.profiles[k]?.installed&&k!==source?.tool)||source?.tool||preferred)
  if(!cfg.profiles[tool]?.installed)tool=engines.find(k=>cfg.profiles[k].installed)||'codex'
  const folder=defaultFolder||row?.folder||source?.folder||cfg.home
  const heading=onlyModel?tr('Modèle et effort'):resume?tr('Reprendre la discussion'):source?tr('Passer le relais'):tr('Nouvelle discussion')
  const title=source?tr('Suite de')+' '+source.title:''
  const accounts=cfg.profiles.agy?.accounts||{}
  const body=(resume?'<div class="contextLine">'+badge(tool)+'<div><b>'+h(row.title)+'</b><small>'+h(label(row))+'</small></div></div>':
    '<fieldset><legend>'+(source?tr('Outil de destination'):tr('Outil'))+'</legend><div class="agentChoices">'+engines.map(id=>
      '<button type="button" data-choice="'+id+'" '+(id==='dsh'?'title="DeepSeek Harness (DSH)" ':'')+(!cfg.profiles[id]?.installed?'disabled':'')+'>'+badge(id)+'<span>'+names[id]+'</span></button>').join('')+'</div></fieldset>'+
    '<label id="proRow" hidden>'+tr('Compte Antigravity')+'<select name="pro"><option value="">'+h(accounts.agy||tr('Profil principal'))+'</option><option value="pro">'+h(accounts.pro||tr('Profil 2'))+'</option></select></label>'+
    '<label>'+tr('Nom du fil')+' <span class="optional">'+tr('facultatif')+'</span><input name="name" maxlength="100" placeholder="'+tr('Nom automatique')+'" value="'+h(title.slice(0,100))+'"></label>')+
    (!onlyModel?'<label>'+tr('Dossier de travail')+'<input required name="folder" list="folders" autocomplete="off" spellcheck="false" value="'+h(folder)+'"></label>'+
      '<datalist id="folders">'+[...new Set([...cfg.projects,...rows.map(r=>r.folder).filter(f=>f?.startsWith(cfg.home+'/'))])].map(p=>'<option value="'+h(p)+'">'+h(pathLabel(p,cfg.home))+'</option>').join('')+'</datalist>':'')+
    '<div class="fields"><label>'+tr('Modèle')+'<select name="model" id="model"></select></label><label>Effort<select name="effort" id="effort"></select></label></div>'+
    '<label id="ownModel" hidden>'+tr('Identifiant du modèle')+'<input name="customModel" spellcheck="false" autocomplete="off" maxlength="150"></label>'+
    '<p class="note" id="nativeNote"></p>'+
    (!onlyModel&&(cfg.allowExtended||cfg.profiles.dsh?.installed)?'<label id="accessRow">'+tr('Droits au lancement')+'<select name="rights" required></select></label>'+
      '<div class="warning" id="permissions" hidden>'+icon('shield-alert',19)+'<div id="rightText"></div></div>':'')+
    (source?'<div class="handoff"><label>'+tr('Contexte à transmettre')+' <span class="optional">'+tr('modifiable')+'</span><textarea rows="7" name="context" maxlength="110000"></textarea></label><p class="note">'+tr('Extrait des derniers échanges. Retire les éléments confidentiels. Tu pourras encore modifier ce brouillon avant l’envoi. Le fil d’origine restera accessible.')+'</p></div>':'')
  let form=modal(heading,body,onlyModel?tr('Appliquer'):resume?tr('Reprendre'):source?tr('Préparer le relais'):tr('Ouvrir'),async data=>{
    const pick=data.get('model')
    let selected=pick==='__custom'?data.get('customModel').trim():pick||row?.presetModel||(!row&&tool==='opencode'?cfg.profiles.opencode.model:'')
    const inheritedEffort=row?.presetEffort||(onlyModel?row?.effort:'')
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
    const result=await api({op:'start',tool,id:row?.id,folder:dir,model:selected,effort,pro:row?!!row.pro:tool==='agy'&&!!data.get('pro'),
      full,confirmFull:full,readOnly,title:data.get('name')||'',source:source?.id})
    await onStart(result,source?data.get('context'):'')
  })
  const inputs=form.elements
  const pro=()=>tool==='agy'&&(row?!!row.pro:!!inputs.pro?.value)
  let request=0,initial
  const families=new Map()
  const confirm=form.querySelector('button[type=submit]')
  const actionText=confirm.textContent
  if(inputs.rights)form.querySelector('footer').before($('#permissions'))
  if(source)inputs.context.value=transferText(source,messages)
  const levelOptions=()=>{
    const p=cfg.profiles[tool],id=inputs.model.value
    const current=inputs.effort.value
    const family=tool==='agy'?(id?families.get(id):initial):null
    const fixed=!!family?.fixed
    inputs.effort.disabled=inputs.effort.parentElement.hidden=fixed
    if(tool==='agy')$('#nativeNote').textContent=fixed?tr('Avec Orchestrator, règle l’effort dans le menu /model du terminal.'):tr('Le niveau disponible dépend du modèle.')
    const variants=family?.efforts?.length?p.efforts.filter(k=>family.efforts.includes(k)):
      p.models.find(m=>m.id===(id||row?.model||p.model))?.efforts||p.efforts
    const native=(!id&&(row?.effort||family?.effort))||p.effort
    inputs.effort.innerHTML='<option value="">'+(native&&variants.includes(native)?h(effortNames[native]||native)+' '+tr('(par défaut)'):tr('Par défaut'))+'</option>'+
      variants.filter(k=>k!==native&&k!=='default').map(k=>'<option value="'+h(k)+'">'+h(effortNames[k]||k)+'</option>').join('')
    if(current!==native&&variants.includes(current))inputs.effort.value=current
    const active=id||row?.model||(pro()?p.proModel:p.model)||''
    inputs.model.title=tool==='cc'||tool==='agy'?inputs.model.selectedOptions[0].textContent:active
    $('#ownModel').hidden=id!=='__custom'
    inputs.customModel.required=id==='__custom'
  }
  function choices(extra=[]) {
    const p=cfg.profiles[tool],old=inputs.model.value
    inputs.model.disabled=false
    let original=row?.model||(pro()?p.proModel:p.model)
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
    const fallback=resume?tr('Modèle du fil'):tr('Modèle de l’outil')
    const current=all.get(first)||(!original?fallback:tool==='agy'?initial.label:model(original))
    all.delete(first)
    for(const [id,name] of all)if(name===current)all.delete(id)
    inputs.model.innerHTML='<option value="">'+h(current)+' '+tr('(par défaut)')+'</option>'+[...all].map(([id,name])=>'<option value="'+h(id)+'">'+h(name)+'</option>').join('')+'<option value="__custom">'+tr('Autre modèle…')+'</option>'
    if(all.has(old)||old==='__custom')inputs.model.value=old
    levelOptions()
  }
  function permissions(){
    if(!inputs.rights)return
    const full=inputs.rights.value==='full'
    const savedFull=tool==='dsh'&&row?.full
    $('#permissions').hidden=!full&&!savedFull
    $('#nativeNote').hidden=tool==='dsh'&&full&&!resume
    confirm.disabled=!!savedFull&&!full
    confirm.classList.toggle('extended',full)
    confirm.innerHTML=full?icon('shield-alert',17)+'<span>'+h(actionText)+'<small>'+tr('Droits étendus')+'</small></span>':h(actionText)
    if(tool==='dsh'){
      $('#rightText').textContent=savedFull&&!cfg.allowExtended?tr('Ce fil utilise les droits étendus. Ils sont désactivés dans Relais.'):
        tr('DSH pourra agir hors du dossier de travail sans les confirmations habituelles. Le fil gardera ces droits.')
    }else{
      const text=tool==='opencode'?tr('OpenCode approuvera les demandes sauf refus explicite.'):tool==='codex'?tr('Aucune confirmation et aucune isolation du terminal.'):tr('Les demandes d’autorisation des outils seront acceptées automatiquement.')
      $('#rightText').textContent=text+' '+tr('Le bouton de lancement confirme ce choix.')
    }
  }
  function switchTool(){
    $$('[data-choice]').forEach(x=>{x.classList.toggle('picked',x.dataset.choice===tool);x.setAttribute('aria-pressed',x.dataset.choice===tool)})
    if($('#proRow'))$('#proRow').hidden=!(tool==='agy'&&cfg.profiles.agy.pro)
    inputs.model.innerHTML=''
    inputs.effort.innerHTML=''
    const acp=tool==='dsh'
    form.querySelector('.fields').hidden=acp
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
      if(cfg.allowExtended)field.add(new Option(tr('Autorisations étendues'),'full'))
      if(acp&&row?.dshMode==='read-only')field.value='read'
      field.disabled=acp&&resume&&(!row.full||!cfg.allowExtended)
    }
    if(acp||tool==='agy'){
      $('#ownModel').hidden=true
      inputs.customModel.required=false
      if(acp&&inputs.folder)inputs.folder.readOnly=!!row
      if(tool==='agy'){
        initial=null
        inputs.model.add(new Option(tr('Chargement des modèles…'),''))
        inputs.model.title=''
        inputs.model.disabled=inputs.effort.disabled=inputs.effort.parentElement.hidden=true
      }
    }else choices()
    permissions()
    const tag=++request
    const note=$('#nativeNote')
    note.textContent=acp?(resume?tr('DSH conserve les droits du fil. Tu peux les modifier sous le message après la reprise.'):tr('DSH garde ces droits pour ce fil. Tu pourras choisir le modèle et l’effort après l’ouverture.')):tool==='opencode'?tr('La variante d’effort dépend du fournisseur.'):''
    if(['opencode','agy'].includes(tool)){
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
  inputs.pro?.addEventListener('change',switchTool)
  inputs.rights?.addEventListener('change',()=>{
    permissions()
    inputs.rights.scrollIntoView({block:'nearest'})
  })
  switchTool()
  if(!resume&&!matchMedia('(max-width:680px)').matches)form.querySelector('[name=name]')?.focus()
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
    tr('Relais relance uniquement ce terminal sur le même fil. Le brouillon HTML reste. Le texte non envoyé dans le terminal sera perdu.')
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
      live.direct?tr('Reviens au fil HTML dans les autres onglets avant de changer les droits.'):
      live.state!=='idle'||live.attention?tr('Attends que le terminal soit au repos pour changer les droits.'):
      live.dsh&&!live.dsh.canSwitch?tr('Cette version de DSH ne permet pas de changer les droits dans le fil.'):
      options.length===1?tr('Les autres modes sont désactivés dans Relais.'):''
    hint.hidden=!reason
    hint.textContent=reason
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
    '<p class="note">'+tr('Tu peux changer les droits sous la zone de saisie du fil HTML.')+'</p>'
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
