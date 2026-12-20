// Loaded by DSH for this ACP process only. No listener on the network and
// no command in the conversation. The parent owns the dedicated IPC pipe.
export const name='relais-permissions'
export const inject=['agents','sessions','permissionPresets']

export function apply(ctx){
  if(!process.send)return
  const {agents,sessions,permissionPresets:presets}=ctx
  const receive=async packet=>{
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
