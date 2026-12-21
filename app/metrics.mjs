// Only numeric counters leave the history worker. Cache reads and writes are
// part of input, reasoning is part of output. Each source stores them differently.
const count=n=>Number.isSafeInteger(n)&&n>=0?n:undefined
function usage(input,output,read,write,reasoning,total){
  return {input:count(input),output:count(output),read:count(read),write:count(write),
    reasoning:count(reasoning),total:count(total)??count(count(input)+count(output))}
}
const inputWithCache=(n,read,write)=>count(n)+(count(read)??0)+(count(write)??0)
const codex=u=>usage(u?.input_tokens,u?.output_tokens,u?.cached_input_tokens,
  u?.cache_write_input_tokens,u?.reasoning_output_tokens,u?.total_tokens)
function counters(tool,row){
  if(tool==='cc'){
    const u=row.message?.usage
    if(row.type!=='assistant'||row.isSidechain||!u)return
    const read=u.cache_read_input_tokens,write=u.cache_creation_input_tokens
    return {...usage(inputWithCache(u.input_tokens,read,write),u.output_tokens,read,write,
      u.output_tokens_details?.thinking_tokens),searches:count(u.server_tool_use?.web_search_requests),
      fetches:count(u.server_tool_use?.web_fetch_requests)}
  }
  if(tool==='agy'){
    if(!['PLANNER_RESPONSE','CHECKPOINT'].includes(row.type))return
    return usage(inputWithCache(row.input_tokens,row.cache_read_tokens),row.output_tokens,row.cache_read_tokens)
  }
  if(tool==='dsh'){
    const u=row.data?.usage
    if(row.type!=='assistant/message'||!u)return
    return usage(inputWithCache(u.inputTokens,u.cacheReadTokens,u.cacheWriteTokens),u.outputTokens,
      u.cacheReadTokens,u.cacheWriteTokens,u.reasoningTokens,u.totalTokens)
  }
  if(tool==='opencode'){
    const t=row.tokens,read=t?.cache?.read,write=t?.cache?.write
    // This log records visible output separately from reasoning.
    const output=count(t?.output)+(count(t?.reasoning)??0)
    const cost=Number.isFinite(row.cost)&&row.cost>=0?row.cost:undefined
    return {...usage(inputWithCache(t?.input,read,write),output,read,write,t?.reasoning,t?.total),cost}
  }
}

// Files and SQL rows arrive newest first. DSH streams frames in forward order.
export function threadMetrics(tool,records){
  const all={},seen=new Set()
  let last,calls=0
  for(const row of records){
    if(tool==='codex'){
      const p=row.payload,info=p?.info
      if(row.type!=='event_msg'||p?.type!=='token_count'||!info?.total_token_usage)continue
      // These totals already cover earlier model calls and can repeat unchanged.
      return {all:codex(info.total_token_usage),last:info.last_token_usage&&codex(info.last_token_usage),
        window:count(info.model_context_window)}
    }
    const entry=counters(tool,row)
    if(!entry||!Object.values(entry).some(Number.isFinite))continue
    // Several fragments of one reply can carry identical usage.
    const key=tool==='cc'?row.message.id||row.requestId:tool==='agy'?row.step_index:undefined
    if(key!=null){
      if(seen.has(key))continue
      seen.add(key)
    }
    for(const [field,n] of Object.entries(entry)){
      if(n===undefined)continue
      all[field]=(all[field]??0)+n
    }
    if(!last||tool==='dsh')last=entry
    calls++
  }
  return calls?{all,last,calls}:{}
}
