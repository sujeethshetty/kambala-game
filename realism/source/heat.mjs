// Times are in seconds, distances in metres. The snap is the only scoring event.
export const hitDelay=.32
export const recovery=.64
export const finishLine=300
// Scale every velocity and impulse together to preserve input timing and heat duration.
export const paceScale=finishLine/360
export const topSpeed=13.5*paceScale
const windowLength=2.6
const basePace=8.38*paceScale
const drivenPace=9.56*paceScale

// Cue both the arm and the impulse from the same performance, with a late sprint.
const rivalStrokes=Object.freeze([
  .81,2.08,3.48,4.73,6.11,7.38,8.56,9.92,11.24,12.41,13.66,14.93,
  16.16,17.54,18.72,20.04,21.31,22.42,23.63,24.81,25.87,26.93,28.02,29.08
])

function opposition(round) {
  if(round===1)return {tempo:1.09,pace:9.35*paceScale,push:2.45*paceScale,limit:12.45*paceScale}
  if(round===2)return {tempo:1.03,pace:9.46*paceScale,push:2.9*paceScale,limit:13.16*paceScale}
  if(round===3)return {tempo:1,pace:9.78*paceScale,push:3.55*paceScale,limit:topSpeed}
  throw RangeError('Choose round 1, 2 or 3')
}

export function championshipWin(g) {
  if(!g?.status || ![1,2,3].includes(g.round))throw TypeError('Missing round')
  return g.status==='won' && (g.online?g.score[g.team]===2:g.round===3)
}

export function rivalAge(time,round=1) {
  if(!Number.isFinite(time)||time<0)throw RangeError('Invalid opponent time')
  const {tempo}=opposition(round)
  for(let i=rivalStrokes.length-1;i>=0;i--){
    const start=rivalStrokes[i]*tempo
    if(time>=start)return time-start
  }
  return -1
}

export function startHeat(team='red',round=1) {
  if(!['red','blue'].includes(team))throw RangeError('Choose Red or Blue')
  return {team,round,rival:opposition(round),opponent:team==='red'?'blue':'red',winner:null,time:0,red:{x:0,speed:0},blue:{x:0,speed:0},status:'racing',driving:false,
    rivalIndex:0,swing:-10,pending:false,hits:0,recent:[]}
}

function validate(g) {
  if(!g?.rival || !g.red || !g.blue || !g[g.team] || !g[g.opponent] || !Number.isFinite(g.time))throw new TypeError('Missing heat')
}

export function drive(g,held) {
  validate(g)
  if(typeof held!=='boolean')throw new TypeError('Expected an arrow state')
  if(g.status==='racing')g.driving=held
}

export function cane(g) {
  validate(g)
  if(g.status!=='racing' || g.pending || g.time+1e-9<g.swing+recovery)return false
  g.swing=g.time
  g.pending=true
  return true
}

function boost(team,push=3.55*paceScale,limit=topSpeed) {
  team.speed=Math.min(limit,team.speed+push)
}

function impact(g) {
  g.pending=false
  g.hits++
  g.recent=g.recent.filter(t=>t+windowLength>g.time+1e-9)
  g.recent.push(g.time)
  if(g.recent.length>=4) {
    g.status='disqualified'
    return
  }
  boost(g[g.team])
}

function predict(team,cruise,dt) {
  const tau=team.speed>cruise ? 1.48 : .49
  const speed=cruise+(team.speed-cruise)*Math.exp(-dt/tau)
  return {x:team.x+cruise*dt+(team.speed-speed)*tau,speed}
}

function crossing(team,pace,dt) {
  if(predict(team,pace,dt).x<finishLine)return Infinity
  let lo=0,hi=dt
  for(let i=0;i<35;i++) {
    const mid=(lo+hi)/2
    if(predict(team,pace,mid).x<finishLine)lo=mid
    else hi=mid
  }
  return hi
}

function travel(g,to) {
  const dt=to-g.time,pace=g.driving?drivenPace:basePace
  const {team,opponent}=g
  const player=crossing(g[team],pace,dt)
  const rival=crossing(g[opponent],g.rival.pace,dt)
  const elapsed=Math.min(dt,player,rival)
  g[team]=predict(g[team],pace,elapsed)
  g[opponent]=predict(g[opponent],g.rival.pace,elapsed)
  if(!Number.isFinite(Math.min(player,rival))) {
    g.time=to
    return
  }
  g.time+=elapsed
  g.status=player<rival?'won':'lost'
  g.winner=player<rival?team:opponent
  g[g.winner].x=finishLine
  g.pending=false
}

export function advanceHeat(g,to) {
  validate(g)
  if(!Number.isFinite(to)||to<g.time)throw new RangeError('Invalid race time')
  if(g.status!=='racing')return
  // Include one pending player stroke and a final step after the last event.
  const end=Math.min(to,finishLine/basePace+1)
  for(let i=0;i<rivalStrokes.length+2;i++) {
    const due=g.pending?g.swing+hitDelay:Infinity
    const rival=(rivalStrokes[g.rivalIndex]??Infinity)*g.rival.tempo+hitDelay
    const next=Math.min(rival,due)
    travel(g,Math.min(end,next))
    if(g.status!=='racing'||next>end)return
    if(next===due)impact(g)
    if(next===rival) {
      boost(g[g.opponent],g.rival.push,g.rival.limit)
      g.rivalIndex++
    }
    if(g.status!=='racing'||g.time>=end)return
  }
  throw Error('Unexpected number of events during one heat')
}

// Both online lanes use the player's pace, recovery and crossing calculation.
export function newRace(){
  const lane=()=>({x:0,speed:0,driving:false,swing:-10,pending:false,recent:[]})
  return {time:0,red:lane(),blue:lane(),status:'racing',winner:null}
}

export function raceInput(heat,team,action){
  if(!heat?.red || !heat.blue || !['red','blue'].includes(team))throw TypeError('Missing lane')
  if(!['drive','release','strike'].includes(action))throw RangeError('Unknown control')
  if(heat.status!=='racing')return
  const lane=heat[team]
  if(action!=='strike'){
    lane.driving=action==='drive'
    return
  }
  if(lane.pending || heat.time+1e-9<lane.swing+recovery)return
  lane.swing=heat.time
  lane.pending=true
}

function snap(lane,time){
  if(!lane.pending || lane.swing+hitDelay>time+1e-9)return false
  lane.pending=false
  lane.recent=lane.recent.filter(t=>t+windowLength>time+1e-9)
  lane.recent.push(time)
  if(lane.recent.length>=4)return true
  boost(lane)
  return false
}

function settle(heat,red,blue,reason){
  heat.reason=reason
  heat.status=red===blue?'tie':reason
  if(red!==blue)heat.winner=red?'red':'blue'
}

export function advanceRace(heat,to){
  if(!heat?.red || !heat.blue || !Number.isFinite(to) || to<heat.time)throw RangeError('Invalid race time')
  const {red,blue}=heat
  const a=red.driving?drivenPace:basePace,b=blue.driving?drivenPace:basePace
  // Each lane can have one pending strike, then one final stretch.
  for(let i=0;i<3 && heat.status==='racing' && heat.time<to;i++){
    const next=Math.min(to,red.pending?red.swing+hitDelay:Infinity,blue.pending?blue.swing+hitDelay:Infinity)
    const dt=next-heat.time
    const r=crossing(red,a,dt),s=crossing(blue,b,dt)
    const elapsed=Math.min(dt,r,s)
    Object.assign(red,predict(red,a,elapsed))
    Object.assign(blue,predict(blue,b,elapsed))
    if(Number.isFinite(Math.min(r,s))){
      heat.time+=elapsed
      if(r<=s)red.x=finishLine
      if(s<=r)blue.x=finishLine
      return settle(heat,r<=s,s<=r,'finish')
    }
    heat.time=next
    const redOut=snap(red,next),blueOut=snap(blue,next)
    if(redOut || blueOut)return settle(heat,blueOut,redOut,'kick')
  }
  if(heat.status==='racing' && heat.time<to)throw Error('Unexpected extra stroke')
}
