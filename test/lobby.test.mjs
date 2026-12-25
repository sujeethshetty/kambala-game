import assert from 'node:assert/strict'
import test from 'node:test'
import {session} from '../realism/source/controls.mjs'
import {newRace,startHeat} from '../realism/source/heat.mjs'
import {lobby} from '../realism/source/lobby.mjs'

function fixture(t,link='',seat=null) {
  const nodes=new Map(),sockets=[],saved=new Map()
  const original=new Map()
  function provide(key,value){
    original.set(key,Object.getOwnPropertyDescriptor(globalThis,key))
    Object.defineProperty(globalThis,key,{value,configurable:true})
  }
  t.after(()=>{
    for(const [key,prior] of original){
      if(prior)Object.defineProperty(globalThis,key,prior)
      else delete globalThis[key]
    }
  })
  const el=id=>{
    if(!nodes.has(id))nodes.set(id,{open:false,close(){this.open=false},showModal(){this.open=true},focus(){}})
    return nodes.get(id)
  }
  class Socket {
    readyState=1
    sent=[]
    constructor(url){this.url=url.href;sockets.push(this)}
    send(data){this.sent.push(JSON.parse(data))}
    receive(message){this.onmessage({data:JSON.stringify(message)})}
    close(){this.readyState=3;this.onclose()}
  }
  if(seat)saved.set('kambala.seat',JSON.stringify(seat))
  provide('location',new URL(link,'https://race.test/'))
  provide('history',{replaceState(_a,_b,path){assert.equal(path,'/')}})
  provide('sessionStorage',{setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)})
  provide('WebSocket',Socket)
  const s={...session(),view:'Trackside',game:startHeat('blue',2)}
  const live=lobby(el,s,{stop(){},unlock(){}})
  t.after(()=>live.dispose())
  return {el,s,live,sockets,saved}
}

function state(start=0) {
  return {kind:'state',state:{start,version:2,joined:true,ready:{red:false,blue:false},
    heat:start?newRace():null,score:{red:0,blue:0}}}
}

test('the downloaded game shows how to start multiplayer and keeps solo progress',t=>{
  const {el,s,sockets}=fixture(t,'file:///Users/player/Game%20folder/Kambala.html')
  el('#friends').onclick()
  assert.ok(el('#lobby').open)
  assert.equal(el('#localPlay').hidden,false)
  assert.equal(el('#pickRoom').hidden,true)
  assert.equal(el('#launchGame').value,"open '/Users/player/Game folder/Play-Kambala.command'")
  el('#exitRoom').onclick()
  assert.equal(el('#lobby').open,false)
  assert.equal(s.game.round,2)
  assert.equal(sockets.length,0)
})

test('cancelling the lobby and leaving a match preserve solo progress and camera',t=>{
  const {el,s,live,sockets}=fixture(t)
  el('#friends').onclick()
  el('#exitRoom').onclick()
  assert.equal(s.game.round,2)
  el('#friends').onclick()
  el('#hostRed').onclick()
  const ws=sockets[0]
  ws.onopen()
  ws.receive({kind:'seat',team:'red',token:'personal',code:'ABC234',now:Date.now()})
  ws.receive(state(Date.now()-1000))
  live.advance()
  assert.equal(s.game.online,true)
  live.input('teams')
  assert.equal(ws.sent.at(-1).kind,'leave')
  assert.equal(s.mode,'ready')
  assert.equal(s.game.round,2)
  assert.equal(s.game.team,'blue')
  assert.equal(s.view,'Trackside')
})

test('a link requires a tap to join and the private seat survives reload before the first state',t=>{
  const {el,sockets,saved}=fixture(t,'?join=ABC234')
  assert.equal(el('#joinCode').value,'ABC234')
  assert.equal(sockets.length,0)
  el('#joinRoom').onsubmit({preventDefault(){}})
  const ws=sockets[0]
  assert.equal(ws.url,'wss://race.test/api/race')
  ws.onopen()
  assert.deepEqual(ws.sent[0],{kind:'join',code:'ABC234'})
  ws.receive({kind:'seat',team:'blue',token:'personal',code:'ABC234',now:Date.now()})
  assert.deepEqual(JSON.parse(saved.get('kambala.seat')??'null'),{kind:'resume',team:'blue',code:'ABC234',token:'personal'})
  ws.receive(state())
  assert.ok(!el('#paired').hidden)
  el('#exitRoom').onclick()
  assert.equal(saved.size,0)
})

test('reconnects authenticate before controls, keep the seat on a transient outage and reset the retry budget',t=>{
  const timers=[]
  t.mock.method(globalThis,'setTimeout',(run,ms)=>{timers.push({run,ms});return timers.length})
  t.mock.method(globalThis,'clearTimeout',id=>{if(timers[id-1])timers[id-1].done=true})
  const seat={kind:'resume',team:'red',code:'ABC234',token:'personal'}
  const {sockets,saved,live}=fixture(t,'',seat)
  const start=Date.now()-500
  for(let i=0;i<7;i++){
    const ws=sockets.at(-1)
    ws.onopen()
    assert.deepEqual(ws.sent,[seat])
    if(i>0){
      live.input('release')
      assert.equal(ws.sent.length,1)
      ws.receive({...seat,kind:'seat',now:Date.now()})
      ws.receive(state(start))
      live.advance()
      live.input('ArrowUp')
      assert.equal(ws.sent.at(-1).kind,'drive')
    }
    ws.close()
    assert.equal(saved.size,1,'lost the private seat')
    const retry=timers.findLast(timer=>!timer.done)
    assert.equal(retry?.ms,350)
    retry.done=true
    retry.run()
  }
  sockets.at(-1).receive({kind:'error',message:'Race opened elsewhere.'})
  assert.equal(saved.size,0)
})

test('after four failed retries the player can reconnect privately without passing keys to solo play',t=>{
  let retry
  t.mock.method(globalThis,'setTimeout',fn=>{retry=fn;return 0})
  t.mock.method(globalThis,'clearTimeout',()=>{})
  const seat={kind:'resume',team:'blue',code:'ABC234',token:'personal'}
  const {el,sockets,saved,live,s}=fixture(t,'',seat)
  const start=Date.now()-1000
  const ws=sockets[0]
  ws.onopen()
  ws.receive({...seat,kind:'seat',now:Date.now()})
  ws.receive(state(start))
  live.advance()
  assert.ok(s.playing)
  ws.close()
  for(let i=0;i<4;i++){
    retry()
    sockets.at(-1).close()
  }
  assert.equal(saved.size,1)
  assert.equal(el('#reconnect').hidden,false)
  assert.equal(s.playing,false)
  assert.equal(live.input('KeyP'),true)
  el('#reconnect').onclick()
  const back=sockets.at(-1)
  back.onopen()
  assert.deepEqual(back.sent,[seat])
  back.receive({...seat,kind:'seat',now:Date.now()})
  const message=state(start)
  message.state.heat.blue.driving=true
  back.receive(message)
  assert.deepEqual(back.sent.at(-1),{kind:'release',start})
  live.advance()
  assert.equal(s.playing,true)
})

test('the finish orbit cannot be skipped with Enter or a repeated ready vote',t=>{
  const seat={kind:'resume',team:'blue',code:'ABC234',token:'personal'}
  const {sockets,live}=fixture(t,'',seat)
  const ws=sockets[0],now=Date.now()
  t.mock.method(Date,'now',()=>now)
  ws.onopen()
  ws.receive({...seat,kind:'seat',now})
  const match=state(now-31700)
  Object.assign(match.state.heat,{time:31,status:'finish',reason:'finish',winner:'red'})
  match.state.score.red=1
  ws.receive(match)
  live.advance()
  live.input('Enter')
  assert.equal(ws.sent.at(-1).kind,'ping')
  Date.now.mock.mockImplementation(()=>now+3300)
  live.advance()
  live.input('Enter')
  assert.equal(ws.sent.at(-1).kind,'ready')
  match.state.ready.blue=true
  ws.receive(match)
  live.advance()
  live.input('Enter')
  assert.equal(ws.sent.filter(x=>x.kind==='ready').length,1)
})
