import assert from 'node:assert/strict'
import {startHeat, drive, cane, advanceHeat, rivalAge, paceScale} from './heat.mjs'
import {press, session, step, finished, roundLabel, outcome} from './controls.mjs'
import {finishHold, countdownTime} from './show.mjs'

function play(team, round, interval, frames=0) {
  const g=startHeat(team,round)
  drive(g,true)
  const advance=t=>{
    const count=Math.ceil((t-g.time)*frames)
    for(let n=1;n<count;n++)advanceHeat(g,Math.min(t,g.time+1/frames))
    advanceHeat(g,t)
  }
  for(let i=0;interval && i<44 && g.status==='racing';i++) {
    advance(.31+i*interval)
    cane(g)
  }
  advance(44)
  return g
}

function balance(team) {
  const first=play(team,1,2.4),middle=play(team,2,1.55),final=play(team,3,1.07)
  assert.equal(first.round,1)
  assert.equal(middle.round,2)
  assert.equal(final.round,3)
  assert.deepEqual([first.status,middle.status,final.status],['won','won','won'])
  assert.equal(play(team,2,2.4).status,'lost')
  assert.equal(play(team,3,1.55).status,'lost')
  const times=[1,2,3].map(round=>play(team,round,0).time)
  assert.ok(times[0]>32 && times[0]<33 && times[1]>30.6 && times[1]<31.4 && times[2]>29.8 && times[2]<=30.1)
  const strong=[1,2,3].map(round=>play(team,round,.87))
  const margins=strong.map(g=>g[team].x-g[g.opponent].x)
  assert.ok(margins[0]>margins[1] && margins[1]>margins[2] && margins[2]>6*paceScale && margins[2]<10.2*paceScale)
  assert.ok(strong.every(g=>g.status==='won' && Math.abs(g.time-strong[0].time)<1e-8))
  console.log(team,'rival times',times.map(t=>t.toFixed(3)),'strong run margins',margins.map(m=>m.toFixed(2)))
}

function fair(round) {
  const direct=play('red',round,1.07)
  for(const fps of [15,30,60,144]){
    const g=play('red',round,1.07,fps)
    assert.ok(Math.abs(g.time-direct.time)<1e-7 && Math.abs(g.blue.x-direct.blue.x)<1e-6,'Frame rate changed result')
  }
  assert.equal(play('blue',round,.7).status,'disqualified')
  const g=startHeat('blue',round)
  advanceHeat(g,1.29)
  assert.equal(g.rivalIndex,1)
  assert.ok(rivalAge(g.time,round)>=.32 && rivalAge(g.time,round)<.55)
  const other=play('blue',round,1.07)
  assert.equal(direct.time,other.time)
  assert.equal(direct.blue.x,other.red.x)
}

function victory(s) {
  press(s,'ArrowUp')
  step(s,countdownTime)
  for(let i=0;i<33 && s.game.status==='racing';i++){
    press(s,'Space')
    step(s,1.07)
  }
  assert.equal(s.game.status,'won')
  step(s,finishHold-s.after)
}

function series(team) {
  const s=session()
  press(s,team)
  for(let round=1;round<=3;round++){
    assert.equal(s.game.team,team)
    assert.equal(s.game.round,round)
    assert.equal(roundLabel(s.game),'Round '+round+' of 3')
    assert.equal(s.mode,'countdown')
    assert.equal(s.game.hits,0)
    assert.equal(s.game[team].x,0)
    victory(s)
    const copy=outcome(s.game)
    assert.equal(copy.title,round===3?'Champion':'You won!')
    assert.equal(copy.action,['Advance to Round 2','Advance to the final','Play again'][round-1])
    assert.equal(finished(s),round<3)
    if(round===3)step(s,6.1)
    assert.ok(finished(s) && !s.playing)
    press(s,'Enter')
  }
  assert.equal(s.game.round,1,'New series should begin in round one')
  assert.equal(s.game.team,team)
}

function switchTeams() {
  const s=session()
  press(s,'red')
  victory(s)
  press(s,'teams')
  assert.equal(s.mode,'ready')
  assert.equal(s.game.round,2)
  press(s,'demo')
  press(s,'teams')
  press(s,'blue')
  assert.equal(s.mode,'countdown')
  assert.equal(s.game.team,'blue')
  assert.equal(s.game.round,2,'Changing colour lost the win')
  step(s,45)
  press(s,'teams')
  press(s,'red')
  assert.equal(s.game.round,2,'A loss should not advance the race')
  victory(s)
  press(s,'teams')
  press(s,'blue')
  assert.equal(s.game.round,3)
  victory(s)
  assert.equal(outcome(s.game).title,'Champion')
  step(s,6.1)
  press(s,'teams')
  press(s,'red')
  assert.equal(s.game.round,1,'A new series keeps old wins')
  press(s,'teams')
  assert.equal(s.mode,'countdown','No team switching during the countdown')
}

function retries() {
  const s=session()
  press(s,'blue')
  victory(s)
  press(s,'Enter')
  step(s,45)
  assert.equal(s.game.status,'lost')
  assert.equal(outcome(s.game).action,'Retry Round 2')
  assert.equal(outcome(s.game).title,'You finished second')
  press(s,'Enter')
  assert.equal(s.game.round,2)
  step(s,countdownTime)
  for(let i=0;i<4;i++){press(s,'Space');step(s,.7)}
  step(s,3)
  assert.equal(s.game.status,'disqualified')
  assert.equal(outcome(s.game).action,'Retry Round 2')
  assert.equal(outcome(s.game).title,'Disqualified')
  const switched=structuredClone(s)
  press(switched,'teams')
  press(switched,'red')
  assert.equal(switched.game.team,'red')
  assert.equal(switched.game.round,2,'Switching after disqualification lost the current round')
  assert.equal(switched.game.hits,0)
  press(s,'Enter')
  assert.equal(s.game.round,2)
  step(s,countdownTime+1)
  press(s,'KeyR')
  assert.equal(s.game.round,2)
  assert.equal(s.game.recent.length,0)
  press(s,'ready')
  press(s,'red')
  assert.equal(s.game.round,1)
}

for(const team of ['red','blue'])balance(team)
for(const round of [1,2,3])fair(round)
for(const team of ['red','blue'])series(team)
retries()
switchTeams()
for(const bad of [0,-1,4,1.5,NaN])assert.throws(()=>startHeat('red',bad),RangeError)
console.log('Three rounds, two teams, transitions, retries, loss, disqualification, fresh starts and frame rates verified.')
