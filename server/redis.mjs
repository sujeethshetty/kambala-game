// Compare the full previous revision inside Redis. A concurrent claimant must
// reload the winning revision, even if Vercel routed them to another instance.
function commitScript(){
  return `
local previous = redis.call('GET', KEYS[1]) or ''
if previous ~= ARGV[1] then return 0 end
if previous == '' and redis.call('SISMEMBER', KEYS[2], ARGV[3]) == 1 then return 0 end
if ARGV[4] == 'claim' then redis.call('SADD', KEYS[2], ARGV[3]) end
redis.call('SET', KEYS[1], ARGV[2], 'EX', 900)
redis.call('PUBLISH', ARGV[5], ARGV[2])
return 1`
}

async function subscription(url,headers,channel,signal,notify){
  const response=await fetch(url+'/subscribe/'+channel,{
    method:'POST',headers:{...headers,Accept:'text/event-stream'},signal
  })
  if(!response.ok || !response.body)throw Error('Redis subscription failed: '+response.status)
  let buffer='',count=0
  const prefix='data: message,'+channel+','
  for await(const chunk of response.body.pipeThrough(new TextDecoderStream())){
    if(++count>12000 || buffer.length+chunk.length>131072)throw Error('Subscription limit exceeded')
    const lines=(buffer+chunk).split('\n')
    buffer=lines.pop()
    for(const line of lines){
      if(line.startsWith('data: subscribe,'))notify(null)
      if(line.startsWith(prefix))notify(line.slice(prefix.length).trim())
    }
  }
  if(!signal.aborted)throw Error('Redis subscription ended')
}

export function upstash(env){
  const url=env?.UPSTASH_REDIS_REST_URL??env?.KV_REST_API_URL
  const token=env?.UPSTASH_REDIS_REST_TOKEN??env?.KV_REST_API_TOKEN
  if(!url?.startsWith('https://')||!token)throw Error('Missing Upstash Redis configuration')
  const headers={Authorization:'Bearer '+token}
  const key=code=>'kambala:{races}:'+code
  const channel=code=>'kambala-'+code
  async function run(args){
    const response=await fetch(url,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(4000)})
    if(!response.ok)throw Error('Redis request failed: '+response.status)
    const reply=await response.json()
    if(reply.error || !('result' in reply))throw Error('Redis command failed')
    return reply.result
  }
  return {
    get:code=>run(['GET',key(code)]),
    async swap(code,old,value){
      const claim=old && !JSON.parse(old).state.joined && JSON.parse(value).state.joined
      return await run(['EVAL',commitScript(),2,key(code),'kambala:{races}:spent',
        old??'',value,code,claim?'claim':'write',channel(code)])===1
    },
    watch:(code,signal,notify)=>subscription(url,headers,channel(code),signal,notify)
  }
}
