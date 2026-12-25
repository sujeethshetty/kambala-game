import test from 'node:test'
import assert from 'node:assert/strict'
import {createRoom,enter,command} from '../server/room.mjs'
import {newRace,raceInput,advanceRace} from '../realism/source/heat.mjs'
import {memoryStore} from '../server/memory.mjs'

async function seated(){
  const store=memoryStore()
  const owner=await createRoom(store,'red')
  const friend=await enter(store,owner.code)
  return {store,owner,friend}
}

test('one owner and exactly one of two concurrent claimants, even across connections',async()=>{
  const store=memoryStore()
  const owner=await createRoom(store,'blue')
  assert.match(owner.code,/^[A-Z0-9]{6}$/)
  const outcomes=await Promise.allSettled([enter(store,owner.code),enter(store,owner.code)])
  const accepted=outcomes.filter(x=>x.status==='fulfilled')
  assert.equal(accepted.length,1)
  const friend=accepted[0].value
  assert.equal(friend.team,'red')
  assert.equal(owner.team,'blue')
  assert.notEqual(friend.token,owner.token)
  await assert.rejects(enter(store,owner.code),/used/)
  await assert.rejects(enter(store,owner.code,'wrong'),/seat/)
  const record=await store.get(owner.code)
  const {state}=JSON.parse(record)
  assert.equal(state.joined,true)
  for(const seat of [owner,friend])assert.ok(!record.includes(seat.token),'Do not store or publish a reconnect secret')
})

test('only a seat secret restores a seat, replaces the old socket and never reopens invites',async()=>{
  const {store,owner,friend}=await seated()
  const back=await enter(store,friend.code,friend.token)
  assert.equal(back.team,friend.team)
  await assert.rejects(command(store,friend,'ready',1200),/seat/)
  await assert.rejects(command(store,{...owner,team:'blue'},'ready',1200),/seat/)
  await assert.rejects(enter(store,owner.code),/used/)
  await command(store,back,'leave',1400)
  await assert.rejects(enter(store,owner.code),/closed|used/)
  await assert.rejects(enter(store,owner.code,friend.token),/closed/)
})

test('two ready votes, both drive, no forged results, best of three and mutual rematch',async()=>{
  const {store,owner,friend}=await seated()
  let time=1000
  for(let n=0;n<2;n++){
    await command(store,owner,'ready',time)
    assert.equal(JSON.parse(await store.get(owner.code)).state.ready.red,true)
    const state=await command(store,friend,'ready',time+100)
    const go=state.start
    assert.ok(go>=time+3100)
    await assert.rejects(command(store,owner,'win',go),/control/)
    await command(store,friend,'drive',go-500)
    await command(store,owner,'drive',go-400)
    await command(store,owner,'strike',go+400)
    const result=await command(store,friend,'tick',go+45000)
    assert.equal(result.heat.winner,'red')
    assert.equal(result.score.red,n+1)
    assert.equal(result.score.blue,0)
    time=go+50000
  }
  const waiting=await command(store,owner,'ready',time)
  assert.equal(waiting.score.red,2)
  const rematch=await command(store,friend,'ready',time+1)
  assert.deepEqual(rematch.score,{red:0,blue:0})
  await assert.rejects(enter(store,owner.code),/used/)
})

test('live races have identical physics on each side, ties replay and either side can be disqualified',()=>{
  const tie=newRace()
  advanceRace(tie,45)
  assert.equal(tie.status,'tie')
  for(const team of ['red','blue']){
    const h=newRace()
    raceInput(h,team,'drive')
    advanceRace(h,45)
    assert.equal(h.winner,team)
    const dq=newRace()
    for(let i=0;i<4;i++){
      advanceRace(dq,.7*i)
      raceInput(dq,team,'strike')
    }
    advanceRace(dq,3)
    assert.equal(dq.status,'kick')
    assert.equal(dq.winner,team==='red'?'blue':'red')
  }
})

test('a split match, a dead heat and a deciding race count once across simultaneous finish timers',async()=>{
  const {store,owner,friend}=await seated()
  let time=1000,previous=0
  for(const [leader,score] of [[owner,[1,0]],[friend,[1,1]],[null,[1,1]],[friend,[1,2]]]){
    await command(store,owner,'ready',time,previous)
    const {start}=await command(store,friend,'ready',time+100,previous)
    assert.ok(start>time)
    if(leader)await command(store,leader,'drive',start-150,start)
    await command(store,friend,'strike',start+200,previous)
    const both=await Promise.all([owner,friend].map(seat=>command(store,seat,'tick',start+45000,start)))
    for(const state of both){
      assert.equal(state.heat.blue.swing,-10,'An old control changed the next heat')
      assert.equal(state.heat.winner,leader?.team??null)
      assert.deepEqual([state.score.red,state.score.blue],score)
    }
    previous=start
    time=start+50000
  }
  const waiting=await command(store,friend,'ready',time,previous)
  assert.equal(waiting.start,previous)
  assert.deepEqual(waiting.score,{red:1,blue:2})
  const next=await command(store,owner,'ready',time+1,previous)
  assert.deepEqual(next.score,{red:0,blue:0})
  await assert.rejects(enter(store,owner.code),/used/)
})
