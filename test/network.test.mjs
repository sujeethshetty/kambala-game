import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {duplexPair} from 'node:stream'
import {WebSocket} from 'ws'
import {connectPlayer} from '../server/socket.mjs'
import {memoryStore} from '../server/memory.mjs'
import {upstash} from '../server/redis.mjs'
import {raceServer} from '../server/http.mjs'

function client(store){
  const [a,b]=duplexPair()
  const sides=[a,b].map((stream,i)=>{
    const ws=new WebSocket(null,undefined,{})
    ws._isServer=i===0
    ws.setSocket(stream,Buffer.alloc(0),{maxPayload:16384})
    return ws
  })
  sides[1].on('close',()=>sides[0].terminate())
  connectPlayer(sides[0],store)
  return sides[1]
}

async function receive(socket,kind){
  for(let n=0;n<12;n++){
    const [data]=await once(socket,'message',{signal:AbortSignal.timeout(2000)})
    const parsed=JSON.parse(data)
    if(parsed.kind===kind)return parsed
  }
  throw Error('Missing '+kind)
}

function ask(ws,cmd,expect){
  const answer=receive(ws,expect)
  ws.send(JSON.stringify(cmd))
  return answer
}

// Exercise the real HTTP upgrade without requiring a listening TCP port.
async function upgrade(t,store,origin='https://race.test'){
  const server=raceServer(()=>store)
  const [request,peer]=duplexPair()
  t.after(()=>{peer.destroy();request.destroy();server.close()})
  const response=once(peer,'data',{signal:AbortSignal.timeout(1500)})
  server.emit('upgrade',{method:'GET',url:'/api/race',socket:request,headers:{
    host:'race.test',origin,'x-forwarded-proto':'https',upgrade:'websocket',
    'sec-websocket-key':'dGhlIHNhbXBsZSBub25jZQ==','sec-websocket-version':'13'
  }},request,Buffer.alloc(0))
  const [data]=await response
  const status=data.toString().split(' ')[1]
  if(status!=='101')return status
  const ws=new WebSocket(null,undefined,{})
  ws._isServer=false
  ws.setSocket(peer,Buffer.alloc(0),{maxPayload:16384})
  t.after(()=>ws.terminate())
  return ws
}

test('separate HTTP upgrades accept only one simultaneous join and reject a different origin',async t=>{
  const store=memoryStore()
  assert.equal(await upgrade(t,store,'https://other.test'),'401')
  const [host,a,b]=await Promise.all([0,1,2].map(()=>upgrade(t,store)))
  const owner=await ask(host,{kind:'create',team:'blue'},'seat')
  const claims=[a,b].map(async ws=>{
    const reply=once(ws,'message',{signal:AbortSignal.timeout(2000)})
    ws.send(JSON.stringify({kind:'join',code:owner.code}))
    const [data]=await reply
    return JSON.parse(data)
  })
  const replies=await Promise.all(claims)
  assert.deepEqual(replies.map(r=>r.kind).sort(),['error','seat'])
  assert.equal(replies.find(r=>r.kind==='seat').team,'red')
  assert.match(replies.find(r=>r.kind==='error').message,/used/)
  assert.ok(!JSON.stringify(replies).includes(owner.token))
})

test('leaving and closing the tab in one turn closes the room for both seats',{timeout:4000},async t=>{
  const store=memoryStore()
  const host=await upgrade(t,store),guest=await upgrade(t,store)
  const {code}=await ask(host,{kind:'create',team:'red'},'seat')
  await ask(guest,{kind:'join',code},'seat')
  const notice=await ask(host,{kind:'ready',start:0},'state')
  assert.ok(notice.state.joined)
  const closed=receive(guest,'state')
  host.send(JSON.stringify({kind:'leave',start:0}))
  host.close()
  assert.ok((await closed).state.closed)
})

test('two WebSocket clients share updates and a third never sees the race',{timeout:8000},async t=>{
  const store=memoryStore()
  const sessions=Array.from({length:3},()=>client(store))
  t.after(()=>sessions.forEach(ws=>ws.terminate()))
  const [a,b,c]=sessions
  const owner=await ask(a,{kind:'create',team:'red'},'seat')
  const joined=receive(a,'state')
  const guest=await ask(b,{kind:'join',code:owner.code},'seat')
  assert.equal(guest.team,'blue')
  const notice=await joined
  assert.ok(!JSON.stringify(notice).includes(owner.token))
  const refused=await ask(c,{kind:'join',code:owner.code},'error')
  assert.match(refused.message,/used/)
  const x=await ask(a,{kind:'ready',start:0},'state')
  assert.equal(x.state.ready.red,true)
  const y=await ask(b,{kind:'ready',start:0},'state')
  assert.ok(y.state.start>0)
  const view=await ask(a,{kind:'drive',start:y.state.start,team:'blue'},'state')
  assert.equal(view.state.heat.red.driving,true)
  assert.equal(view.state.heat.blue.driving,false)
})

test('missing production database fails closed',()=>{
  assert.throws(()=>upstash({}),/Redis/)
})

test('connection replacement removes the old controller and the invite stays spent',async t=>{
  const store=memoryStore()
  const [owner,friend,back,extra]=Array.from({length:4},()=>client(store))
  t.after(()=>[owner,friend,back,extra].forEach(ws=>ws.terminate()))
  const {code}=await ask(owner,{kind:'create',team:'blue'},'seat')
  const seat=await ask(friend,{kind:'join',code},'seat')
  const retired=receive(friend,'error')
  const resumed=await ask(back,{kind:'resume',code,token:seat.token},'seat')
  assert.equal(resumed.team,'red')
  assert.match((await retired).message,/elsewhere/)
  assert.match((await ask(extra,{kind:'join',code},'error')).message,/used/)
})

test('a server clock settles a disqualification on both screens without another input',{timeout:10000},async t=>{
  const store=memoryStore()
  const [red,blue]=[client(store),client(store)]
  t.after(()=>{red.terminate();blue.terminate()})
  const {code}=await ask(red,{kind:'create',team:'red'},'seat')
  await ask(blue,{kind:'join',code},'seat')
  await ask(red,{kind:'ready',start:0},'state')
  const {state:{start}}=await ask(blue,{kind:'ready',start:0},'state')
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  await sleep(start-Date.now()+40)
  for(let i=0;i<4;i++){
    if(i>0)await sleep(705)
    await ask(blue,{kind:'strike',start},'state')
  }
  const [a,b]=await Promise.all([receive(red,'state'),receive(blue,'state')])
  assert.equal(a.state.heat.winner,'red')
  assert.equal(a.state.heat.status,'kick')
  assert.deepEqual(a.state.score,{red:1,blue:0})
  assert.deepEqual(a.state.score,b.state.score)
})
