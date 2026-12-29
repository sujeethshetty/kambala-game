import assert from 'node:assert/strict'
import test from 'node:test'
import {session,outcome,finished} from '../realism/source/controls.mjs'
import {advanceRace,newRace,raceInput,championshipWin,finishLine,startHeat,advanceHeat,drive,cane} from '../realism/source/heat.mjs'
import {raceFrame,inviteLink} from '../realism/source/online.mjs'

test('invites contain only the six-character public code',()=>{
  assert.equal(inviteLink('ABC234','https://kambala.vercel.app'),'https://kambala.vercel.app/?join=ABC234')
  assert.throws(()=>inviteLink('ABC234&token=x','https://kambala.vercel.app'))
})

test('both displays use the same clock, independent strikes and a single confirmed winner',()=>{
  const s=session(),t=session()
  const state={heat:newRace(),score:{red:0,blue:1},start:5500,ready:{red:false,blue:false}}
  raceFrame(s,state,'red',2500)
  assert.equal(s.mode,'countdown')
  assert.equal(s.time,0)
  raceInput(state.heat,'blue','strike')
  raceFrame(s,state,'red',6600)
  raceFrame(t,state,'blue',6600)
  assert.deepEqual(t.game.red,s.game.red)
  assert.ok(t.game.blue.x>t.game.red.x)
  assert.equal(s.game.rivalSwing,t.game.swing)
  assert.equal(state.heat.time,0)
  raceFrame(s,state,'red',51500)
  assert.equal(s.game.status,'racing','a client cannot decide the result')
  advanceRace(state.heat,45)
  state.score.blue++
  raceFrame(s,state,'red',61500)
  raceFrame(t,state,'blue',61500)
  assert.equal(s.game.status,'lost')
  assert.equal(t.game.status,'won')
  assert.ok(championshipWin(t.game))
  assert.equal(outcome(t.game).action,'Rematch')
  assert.ok(finished(s) && finished(t))
})

test('a tied finish has no score and offers another heat',()=>{
  const state={heat:newRace(),score:{red:1,blue:1},start:1000,ready:{red:false,blue:false}}
  advanceRace(state.heat,45)
  const s=session()
  raceFrame(s,state,'blue',51000)
  assert.equal(outcome(s.game).title,'Dead heat')
  assert.equal(s.game.photoFinish,true)
  assert.equal(outcome(s.game).action,'Race again')
  assert.ok(finished(s))
})

test('simultaneous disqualification replays without a finish or a point',()=>{
  const heat=newRace()
  for(const time of [0,.7,1.4,2.1]){
    advanceRace(heat,time)
    for(const team of ['red','blue'])raceInput(heat,team,'strike')
  }
  advanceRace(heat,3)
  const s=session()
  raceFrame(s,{start:1000,heat,ready:{},score:{red:1,blue:1}},'blue',4900)
  assert.equal(s.game.photoFinish,false)
  assert.equal(outcome(s.game).title,'Both disqualified')
  assert.equal(outcome(s.game).action,'Race again')
  assert.equal(heat.winner,null)
})

test('the online entry is separate from the solo buttons and joins require a confirmation',async()=>{
  const {readFileSync}=await import('node:fs')
  const page=readFileSync('realism/source/viewer.html','utf8')
  for(const id of ['chooseRed','chooseBlue','friends','lobby','joinCode','joinRace','copyLink','readyRace']){
    assert.equal(page.split('id="'+id+'"').length,2,id)
  }
  assert.ok(page.includes('Play a friend') && page.includes('3 rounds'))
})

test('a kick never shows a completed finish on either screen',()=>{
  const heat=newRace()
  for(let n=0;n<4;n++){
    advanceRace(heat,n*.7)
    raceInput(heat,'red','strike')
  }
  advanceRace(heat,3)
  for(const team of ['red','blue']){
    const s=session()
    raceFrame(s,{start:1000,heat,score:{red:0,blue:1},ready:{}},team,4100)
    assert.equal(s.game.winner,'blue')
    assert.equal(s.game.photoFinish,false)
    assert.equal(s.game[team].x<finishLine,true)
  }
})

test('the 300 m course keeps race duration and strike timing in solo and multiplayer',()=>{
  assert.equal(finishLine,300)
  const solo=startHeat('red',3),match=newRace()
  drive(solo,true)
  raceInput(match,'red','drive')
  for(let i=0;i<28;i++){
    const time=.31+1.07*i
    advanceHeat(solo,time)
    advanceRace(match,time)
    assert.ok(cane(solo))
    raceInput(match,'red','strike')
  }
  advanceHeat(solo,35)
  advanceRace(match,35)
  for(const heat of [solo,match]){
    assert.equal(heat.winner,'red')
    assert.equal(heat.red.x,finishLine)
    assert.ok(Math.abs(heat.time-29.7050181127)<1e-7)
    assert.ok(heat.red.speed<=11.25)
  }
})
