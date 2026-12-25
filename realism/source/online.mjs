import {advanceRace} from './heat.mjs'
import {countdownTime} from './show.mjs'
import {finished} from './controls.mjs'

export function inviteLink(code,origin){
  if(typeof code!=='string' || !/^[A-Z2-9]{6}$/.test(code))throw RangeError('Invalid invitation')
  return new URL('/?join='+code,origin).href
}

function result(heat,team){
  if(heat.status==='racing' || heat.status==='tie')return heat.status
  if(heat.winner===team)return 'won'
  return heat.status==='kick'?'disqualified':'lost'
}

// Extrapolate from the latest server snapshot. Only confirmed scores end a race.
export function raceFrame(s,state,team,now){
  if(!s?.game || !state?.heat || !['red','blue'].includes(team) || !Number.isFinite(now))
    throw TypeError('Missing online race')
  const {heat,score,start,ready}=state
  const elapsed=(now-start)/1000
  const copy={...heat,red:{...heat.red},blue:{...heat.blue}}
  advanceRace(copy,Math.max(heat.time,elapsed))
  const opponent=team==='red'?'blue':'red'
  const round=Math.min(3,score.red+score.blue+(heat.winner?0:1))
  s.game={...copy,team,opponent,round,score,online:true,waiting:ready[team],
    swing:copy[team].swing,rivalSwing:copy[opponent].swing,driving:copy[team].driving,
    status:result(heat,team),winner:heat.winner,photoFinish:heat.reason==='finish',
    bothOut:heat.reason==='kick' && heat.status==='tie',
    opponentOut:heat.status==='kick' && heat.winner===team}
  s.mode=elapsed<0?'countdown':'race'
  s.time=elapsed<0?Math.max(0,countdownTime+elapsed):elapsed
  s.after=heat.status==='racing'?0:Math.max(0,elapsed-heat.time)
  s.playing=!finished(s)
}
