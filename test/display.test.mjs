import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import * as controls from '../realism/source/controls.mjs'
import {startHeat} from '../realism/source/heat.mjs'

test('home, lobby and team progress omit the course length',()=>{
  const html=readFileSync('dist/index.html','utf8')
  assert.doesNotMatch(html.match(/<section id="briefing"[\s\S]*?<\/section>/)[0],/\d+\s*m\b|◆/i)
  assert.match(html,/<small>Best of three<\/small>/)
  for(const colour of ['red','blue']){
    assert.match(html,new RegExp('<progress id="'+colour+'" value="0" max="1" aria-label="[^"]+ progress"'))
  }
})

test('the gap compares the two teams at the same point even when speeds change',()=>{
  const gap=controls.raceGap()
  const game=startHeat()
  function read(time,red,blue){
    game.time=time
    game.red.x=red
    game.blue.x=blue
    return gap(game)
  }
  assert.equal(read(0,0,0),'Level')
  assert.equal(read(1,10,8),'0.20 s ahead')
  assert.equal(read(2,15,12.5),'0.50 s ahead')
  assert.equal(read(3,20,22),'0.21 s behind')
  assert.equal(read(4,30,30),'Level')
  assert.equal(read(0,0,0),'Level')
  assert.equal(read(1,4,8),'0.50 s behind')
  assert.equal(read(1,4,8),'0.50 s behind')
})
