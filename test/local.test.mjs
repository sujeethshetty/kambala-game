import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {Writable} from 'node:stream'
import {once} from 'node:events'
import {localAddress,serveGame} from '../server/local.mjs'
import {memoryStore} from '../server/memory.mjs'
import {createRoom,enter} from '../server/room.mjs'
import {raceServer} from '../server/http.mjs'

test('a blocked listener reports a single error without crashing the Mac launcher',t=>{
  const messages=[]
  t.mock.method(console,'error',(...parts)=>messages.push(parts.join(' ')))
  const server=raceServer(memoryStore)
  t.after(()=>server.close())
  const listener=t.mock.fn()
  server.on('error',listener)
  server.emit('error',new Error('Test listen failed'))
  assert.equal(listener.mock.callCount(),1)
  assert.equal(messages.length,1)
  assert.match(messages[0],/Test listen failed/)
})

function address(value) {
  return {address:value,family:'IPv4',internal:false}
}

test('Mac hosting defaults to loopback and shares only on an explicitly selected private network',()=>{
  const devices={utun0:[address('10.0.0.3')],en0:[address('192.168.2.54')]}
  assert.equal(localAddress(false,devices),'127.0.0.1')
  assert.equal(localAddress(true,devices),'192.168.2.54')
  assert.throws(()=>localAddress(true,{en0:[address('192.0.2.15')]}),/private/)
})

test('local rooms expire and consumed invitations stay spent for this server session',async t=>{
  const store=memoryStore()
  const owner=await createRoom(store,'blue')
  const first=await store.get(owner.code)
  const claims=await Promise.allSettled([enter(store,owner.code),enter(store,owner.code)])
  assert.equal(claims.filter(c=>c.status==='fulfilled').length,1)
  const guest=claims.find(c=>c.status==='fulfilled').value
  assert.equal((await enter(store,owner.code,guest.token)).team,'red')
  const later=Date.now()+901000
  t.mock.method(Date,'now',()=>later)
  assert.equal(await store.get(owner.code),null)
  assert.equal(await store.swap(owner.code,null,first),false)
})

async function request(url,method='GET') {
  const parts=[]
  const res=new Writable({write(chunk,enc,finish){parts.push(chunk);finish()}})
  res.writeHead=(code,headers)=>{res.status=code;res.headers=headers;return res}
  const done=once(res,'finish',{signal:AbortSignal.timeout(2500)})
  serveGame({url,method},res)
  await done
  return {status:res.status,headers:res.headers,body:Buffer.concat(parts)}
}

test('local server serves only the shipped public game, including invitation links',async()=>{
  const packed='generated/'+readdirSync('dist/generated').find(f=>f.startsWith('Seats.json.'))
  for(const [url,path] of [['/?join=ABC234','index.html'],['/game.js','game.js'],['/decode.js','decode.js'],['/'+packed,packed]]){
    const result=await request(url)
    assert.equal(result.status,200)
    assert.deepEqual(result.body,readFileSync('dist/'+path))
  }
  for(const url of ['/../package.json','/api/race.js','/server/room.mjs','/assets/../../package.json','/generated/../../package.json','/assets/Red.glb.bin','/.env']){
    assert.equal((await request(url)).status,404)
  }
  assert.equal((await request('/','POST')).status,405)
  assert.equal((await request('/game.js','HEAD')).body.length,0)
})
