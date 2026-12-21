// Loaded by DSH for this ACP process only. No listener on the network and
// no command in the conversation. The parent owns the dedicated IPC pipe.
export const name='relais-permissions'
export const inject=['agents','sessions','permissionPresets','llm']

// Inspect the same provider routes as ACP before creating any conversation.
// Only names, identifiers and supported levels leave the DSH process.
async function catalog(llm,preferred){
  const rows=[]
  for(const provider of llm.listProviders()){
    let models
    try{models=await llm.listModels(provider.id)}catch{models=[]}
    // Both are bundled launch profiles on stock 0.3.0-rc.4 only.
    // Never supplement a provider list or replace a customized profile.
    if(!models.length&&preferred&&provider.id==='deepseek-official')
      models=[{id:'deepseek-flash',name:'DeepSeek-V4.1-Flash'},{id:'deepseek-v4-pro',name:'DeepSeek-V4-Pro'}]
    for(const model of models){
      let reasoning
      try{({reasoning}=await llm.resolveModelInfo(provider.id,model.id))}catch{continue}
      rows.push({provider:provider.id,group:provider.name,model:model.id,name:model.name,
        efforts:reasoning?.efforts.map(e=>e.id)||[],effort:reasoning?.defaultEffort})
    }
  }
  return rows
}

export function apply(ctx){
  if(!process.send)return
  const {agents,sessions,permissionPresets:presets,llm}=ctx
  const receive=async packet=>{
    if(packet?.op==='relais/models'){
      const models=await catalog(llm,packet.preferred).catch(()=>[])
      if(process.connected)process.send({op:'relais/models',models},()=>{})
      return
    }
    if(packet?.op!=='relais/permissions')return
    const {id,sessionId,from,mode}=packet
    const reply=status=>{
      if(process.connected)process.send({id,status},()=>{})
    }
    try{
      const agent=agents.get(sessionId)
      if(!agent||agent.status!=='idle')return reply('busy')
      const {session}=agent
      if(!['workspace-write','read-only','danger-full-access'].includes(mode)||presets.current(session)!==from)
        return reply('mismatch')
      const spec=presets.resolve(mode)
      if(spec.sandbox!==mode||spec.approval!==(mode==='danger-full-access'?'never':'ask'))return reply('unsupported')
      presets.set(session,mode)
      await sessions.flush(session)
      reply(presets.current(session)===mode?'ok':'mismatch')
    }catch{reply('failed')}
  }
  process.on('message',receive)
  process.channel?.unref()
  ctx.effect(()=>()=>process.off('message',receive))
  process.send({op:'relais/permissions-ready'},()=>{})
}
