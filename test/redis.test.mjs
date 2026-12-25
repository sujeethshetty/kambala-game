import test from 'node:test'
import assert from 'node:assert/strict'
import {upstash} from '../server/redis.mjs'
import {createRoom,enter} from '../server/room.mjs'

function database(){
  return upstash({KV_REST_API_URL:'https://rooms.invalid',KV_REST_API_TOKEN:'test-only'})
}

test('independent Redis adapters contend for the same room and mark its code spent',async t=>{
  let record=null,spent=false,claims=0
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://rooms.invalid')
    assert.equal(options.headers.Authorization,'Bearer test-only')
    const [op,script,n,key,used,previous,next,code,action]=JSON.parse(options.body)
    if(op==='GET')return Response.json({result:record})
    assert.equal(op,'EVAL')
    assert.equal(n,2)
    assert.ok(key.endsWith(code) && used.endsWith(':spent'))
    assert.match(script,/SISMEMBER/)
    assert.match(script,/SADD/)
    assert.match(script,/PUBLISH/)
    if(previous!==(record??'') || (!previous && spent))return Response.json({result:0})
    if(action==='claim'){claims++;spent=true}
    record=next
    return Response.json({result:1})
  })
  const {code}=await createRoom(database(),'blue')
  const initial=record
  const results=await Promise.allSettled([enter(database(),code),enter(database(),code)])
  assert.equal(results.filter(item=>item.status==='fulfilled').length,1)
  assert.equal(claims,1)
  record=null
  assert.equal(await database().swap(code,null,initial),false)
})

test('a split Upstash notification delivers an entire room update and unsubscribes',async t=>{
  const stop=new AbortController(),records=[]
  t.mock.method(globalThis,'fetch',async (url,{signal,headers})=>{
    assert.equal(url,'https://rooms.invalid/subscribe/kambala-ABC234')
    assert.equal(headers.Accept,'text/event-stream')
    const chunks=['data: subscribe,kambala-ABC234,1\r\n\r\ndata: mes','sage,kambala-ABC234,{"red":1,','"blue":0}\n\n']
    return new Response(new ReadableStream({start(controller){
      for(const chunk of chunks)controller.enqueue(new TextEncoder().encode(chunk))
      signal.addEventListener('abort',()=>controller.close(),{once:true})
    }}))
  })
  await database().watch('ABC234',stop.signal,record=>{
    records.push(record)
    if(record)stop.abort()
  })
  assert.deepEqual(records,[null,'{"red":1,"blue":0}'])
})
