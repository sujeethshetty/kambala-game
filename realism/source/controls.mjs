import {startHeat,advanceHeat,cane,drive,championshipWin,finishLine} from './heat.mjs'
import {countdownTime,finishHold,length} from './show.mjs'

export function session() {
  return {mode:'ready',playing:false,time:0,after:0,rate:1,game:startHeat()}
}

export function roundLabel(game) {
  if(![1,2,3].includes(game?.round))throw RangeError('Invalid round')
  if(game.online)return 'Red '+game.score.red+' – '+game.score.blue+' Blue'
  return 'Round '+game.round+' of 3'
}

// Record crossing times at metre intervals. Compare both lanes at the
// trailing team's position, even when the leader recently changed speed.
function passage(){
  const times=new Float64Array(finishLine+1)
  let last=0,clock=0
  return (x,t,point)=>{
    if(t<clock){last=0;clock=0}
    for(let m=Math.floor(last)+1;m<=x;m++){
      times[m]=clock+(t-clock)*(m-last)/(x-last)
    }
    last=x
    clock=t
    if(point===x)return t
    const lo=Math.floor(point),hi=Math.min(lo+1,x)
    const end=hi===x?t:times[hi]
    return times[lo]+(end-times[lo])*(point-lo)/(hi-lo)
  }
}

export function raceGap(){
  const red=passage(),blue=passage()
  return game=>{
    const a=game?.red?.x,b=game?.blue?.x,t=game?.time
    if(!Number.isFinite(a+b+t)||Math.min(a,b,t)<0||Math.max(a,b)>finishLine)throw RangeError('Invalid race progress')
    const point=Math.min(a,b)
    const delta=blue(b,t,point)-red(a,t,point)
    if(a===b)return 'Level'
    const gap=Math.abs(delta)
    const amount=gap<.01?'<0.01':gap.toFixed(2)
    return amount+' s '+((a>b)===(game.team==='red')?'ahead':'behind')
  }
}

export function outcome(game) {
  const round=roundLabel(game)
  if(game.online){
    const over=game.score.red===2 || game.score.blue===2
    const tie=game.status==='tie',won=game.status==='won'
    const winner=game.winner==='red'?'Red':'Blue'
    const action=game.waiting?'Waiting for friend…':over?'Rematch':tie?'Race again':'Next race'
    const caption=game.opponentOut?'Friend disqualified':round
    if(tie)return {title:game.bothOut?'Both disqualified':'Dead heat',caption:'Scores unchanged',action}
    if(game.status==='disqualified')return {title:'Disqualified',caption:round,action}
    const title=over?(won?'Champion':winner+' wins the match'):won?'You won!':winner+' wins'
    return {title,caption,action}
  }
  if(championshipWin(game))return {title:'Champion',caption:'You won all three rounds.',action:'Play again'}
  if(game.status==='won'){
    const next=game.round===1?'Round 2':'the final'
    return {title:'You won!',caption:'You advance to '+next+'.',action:'Advance to '+next}
  }
  if(!['lost','disqualified'].includes(game.status))throw RangeError('Race still in progress')
  const title=game.status==='lost'?'You finished second':'Disqualified'
  return {title,caption:round,action:'Retry Round '+game.round}
}

function endTime(game) {
  const {status}=game
  if(championshipWin(game))return finishHold+6
  if(status==='won')return finishHold
  if(status==='disqualified')return 2.45
  return status==='lost'||status==='tie'?finishHold:Infinity
}

export function finished(s) {
  if(!s?.game)throw TypeError('Missing race')
  return s.mode==='race' && s.after>=endTime(s.game)
}

export function showResult(s) {
  if(!s?.game)throw TypeError('Missing result')
  return s.mode==='race' && s.game.status!=='racing' &&
    s.after>=(s.game.status==='disqualified'?1.23:.38)
}

export function resultReady(s) {
  return showResult(s) && (s.game.status==='disqualified'||s.after>=finishHold)
}

export function step(s,dt) {
  if(!s?.game||!Number.isFinite(dt)||dt<0)throw RangeError('Invalid time step')
  if(!s.playing)return
  s.time+=s.rate*dt
  if(s.mode==='demo') {
    s.time%=length
    return
  }
  if(s.mode==='countdown') {
    if(s.time+1e-9<countdownTime)return
    s.mode='race'
    s.time=Math.max(0,s.time-countdownTime)
  }
  advanceHeat(s.game,s.time)
  if(s.game.status==='racing')return
  const elapsed=Math.max(0,s.time-s.game.time)
  const duration=endTime(s.game)
  s.after=elapsed+1e-9>=duration?duration:elapsed
  if(finished(s))s.playing=false
}

function nextRound(g) {
  if(g.status!=='won')return g.round
  return championshipWin(g)?1:g.round+1
}

export function press(s,code,repeat=false) {
  if(!s?.game||typeof code!=='string')throw TypeError('Invalid command')
  if(repeat)return
  const result=resultReady(s)
  if(code==='teams' && (result||s.mode==='demo')) {
    Object.assign(s,session(),{game:startHeat(s.game.team,nextRound(s.game))})
    return
  }
  if(code==='demo'||code==='ready') {
    const game=code==='demo'?startHeat(s.game.team,s.game.round):startHeat()
    Object.assign(s,session(),{game,mode:code,playing:code==='demo'})
    return
  }
  if(code==='KeyP' && s.mode!=='ready' && !finished(s)){
    s.playing=!s.playing
    drive(s.game,false)
    return
  }
  const choose=s.mode==='ready' && (code==='red'||code==='blue')
  const proceed=code==='Enter' && result
  const retry=s.mode==='race' && (code==='KeyR'||proceed)
  if(choose||retry){
    const team=choose?code:s.game.team
    const round=proceed?nextRound(s.game):s.game.round
    Object.assign(s,session(),{game:startHeat(team,round),mode:'countdown',playing:true})
    return
  }
  if(!s.playing || s.mode==='demo')return
  if(code==='ArrowUp'||code==='release')drive(s.game,code==='ArrowUp')
  if(code==='Space' && s.mode==='race')cane(s.game)
}
