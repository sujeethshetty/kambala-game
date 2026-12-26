import assert from 'node:assert/strict'
import test from 'node:test'
import {startHeat} from '../realism/source/heat.mjs'
import {finishHold} from '../realism/source/show.mjs'
import {podiumClock} from '../realism/source/pacing.mjs'

function result(online){
  const game=startHeat('red',3)
  Object.assign(game,{winner:'red',status:'won',online,score:{red:2,blue:1}})
  return {game,mode:'race',time:30,after:finishHold-.1,playing:true}
}

for(const online of [true,false])test('a slow first draw never skips the dance, online='+online,()=>{
  const s=result(online)
  const clock=podiumClock(s)
  clock.advance(10)
  assert.equal(clock.after(),s.after)
  s.after=finishHold+1
  clock.advance(1110)
  clock.presented('Finish')
  clock.advance(2100)
  assert.equal(clock.after(),finishHold)
  assert.equal(s.podiumTime,null)
  clock.presented('Trophy')
  assert.equal(s.podiumTime,null,'Wait for the first paint')
  if(online)s.game={...s.game}
  clock.advance(3420)
  assert.equal(s.podiumTime,0)
  clock.advance(3850)
  assert.equal(s.podiumTime,.43)
  assert.equal(clock.after(),finishHold+.43)
  s.after=finishHold+6
  s.playing=false
  clock.advance(9420)
  assert.equal(s.podiumTime,6)
  assert.equal(s.after,finishHold+6)
  s.mode='ready'
  clock.advance(9520)
  assert.equal(s.podiumTime,null)
})

test('pausing, changing team, and ordinary results cannot leak the stage clock',()=>{
  const s=result(false)
  s.after=finishHold
  const clock=podiumClock(s)
  clock.presented('Trophy')
  clock.advance(250)
  s.playing=false
  clock.advance(1250)
  s.playing=true
  clock.advance(1950)
  assert.equal(clock.after(),finishHold)
  clock.advance(2000)
  assert.equal(s.podiumTime,.05)
  s.game=startHeat('blue',2)
  clock.advance(2100)
  assert.equal(s.podiumTime,null)
  s.game.status='lost'
  s.after=9
  clock.presented('Trophy')
  clock.advance(2450)
  assert.equal(clock.after(),9)
  assert.equal(s.podiumTime,null)
})
