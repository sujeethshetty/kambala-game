import {hitDelay,championshipWin} from './heat.mjs'
import {finished} from './controls.mjs'
import {fieldSound} from './ambience.mjs'
import {demoStroke,finishHold,previewDistance,raceTime,stridePhase} from './show.mjs'

// Short transients on top of the festival score. Keep their timing on the action clock.
function effect(ctx,name) {
  const size={air:.113,crack:.145,kick:.32,splash:.72}[name]
  const clip=ctx.createBuffer(1,Math.ceil(size*ctx.sampleRate),ctx.sampleRate)
  const signal=clip.getChannelData(0)
  let seed=9,low=0
  for(let i=0;i<signal.length;i++) {
    const t=i/ctx.sampleRate,u=t/size
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const n=seed/2147483648-1
    low+=.18*(n-low)
    const body=Math.sin(2*Math.PI*(61*t+.56*(1-Math.exp(-108*t))))
    const snap=.47*(n-low)*Math.exp(-107*t)+.28*body*Math.exp(-31*t)
    const wave=.69*low*Math.exp(-4*t)+.12*n*Math.exp(-6*t)
    if(name==='air')signal[i]=.51*low*Math.sin(Math.PI*u)**1.7
    if(name==='crack')signal[i]=snap+.19*Math.sin(t*4850)*Math.exp(-117*t)
    if(name==='kick')signal[i]=.46*body*Math.exp(-16*t)+.49*low*Math.exp(-32*t)
    if(name==='splash')signal[i]=(wave+.24*body*Math.exp(-19*t))*(1-u)*(1-Math.exp(-382*t))
  }
  return clip
}

function hoof(ctx,index) {
  const runner=index>=8
  const duration=runner?.19:index>=4?.25:.29
  const clip=ctx.createBuffer(1,Math.ceil(duration*ctx.sampleRate),ctx.sampleRate)
  const samples=clip.getChannelData(0)
  let noise=71+index*121,water=0,mud=0
  for(let i=0;i<samples.length;i++) {
    noise=(Math.imul(noise,1664525)+1013904223)>>>0
    const t=i/ctx.sampleRate
    water+=.37*(noise/2147483648-1-water)
    mud+=.062*(water-mud)
    const phase=(runner?98:47+3*(index%4))*t+.51*(1-Math.exp(-98*t))
    const impact=(runner?.026:.108)*Math.sin(2*Math.PI*phase)*Math.exp(-37*t)
    const spray=.116*(water-mud)*(1-Math.exp(-112*t))*Math.exp(-17*t)
    const level=index<4?1:runner?.74:.61
    samples[i]=level*(impact+spray)*Math.min(1,t*910,(samples.length-1-i)*60/ctx.sampleRate)
  }
  return clip
}

function footfalls(from,to,team,emit) {
  if(to<=from || to-from>2)return
  // Contacts.json lists the planted pose. Cue the earlier surface crossing as in spray.mjs.
  const begin=stridePhase(from,team),end=stridePhase(to,team)
  const contacts=[.589,.46,.944,.062,.523,.394,.878,.996,.5,0]
  contacts.forEach((plant,i)=>{
    const phase=plant-(i<8?.026:.031)
    if(Math.floor(end-phase)>Math.floor(begin-phase))emit('hoof'+i)
  })
}

function accent(clip,start,hz,power,brass) {
  const data=clip.getChannelData(0),rate=clip.sampleRate
  const first=Math.round(start*rate),length=Math.min(data.length-first,rate*.82)
  let seed=183+first,low=0
  for(let i=0;i<length;i++){
    const t=i/rate
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const noise=seed/2147483648-1
    low+=.24*(noise-low)
    const phase=Math.PI*2*hz*(t+.0011*(1-Math.exp(-t*79)))
    const skin=Math.sin(phase)+.56*Math.sin(phase*1.52)+.43*Math.sin(phase*.697)
    const thud=Math.sin(2*Math.PI*(86*t+.78*(1-Math.exp(-81*t))))
    const plate=Math.sin(10154*t)+.57*Math.sin(10195*t)+.4*Math.sin(19307*t)
    const hit=.26*thud*Math.exp(-17*t)+(.19*skin+.45*noise)*Math.exp(-16*t)
    const ring=brass*(.11*plate+.18*(noise-low))*Math.exp(-4.8*t)
    const fade=Math.min(1,t*1400,(length-i)/(rate*.027))
    data[first+i]+=power*(hit+ring)*fade
  }
}

function signal(ctx,name) {
  const seconds={count:.31,go:.72,finish:finishHold}[name]
  const clip=ctx.createBuffer(1,Math.ceil(seconds*ctx.sampleRate),ctx.sampleRate)
  if(name!=='finish'){
    const go=name==='go'
    accent(clip,0,go?548:380,go?.65:.58,go?.69:.14)
    return clip
  }
  // The resolving roll follows the slowing sweep back into live motion.
  const samples=clip.getChannelData(0)
  let seed=97,wind=0
  for(let i=0;i<samples.length;i++) {
    const t=i/ctx.sampleRate
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    wind+=.094*(seed/2147483648-1-wind)
    const swell=.082+.28*Math.exp(-3.8*(t-1.4)**2)
    const whiz=Math.sin(2*Math.PI*(54*t+.64*(1-Math.exp(-45*t))))*Math.exp(-5*t)
    samples[i]=(.38*whiz+swell*wind)*Math.min(1,t*800,(seconds-t)*7)
  }
  accent(clip,0,546,.73,.78)
  accent(clip,.38,392,.38,.8)
  for(const [i,t] of [2.45,2.63,2.72,2.81,2.9,2.99].entries()){
    accent(clip,t,i%2?535:561,.28+.051*i,i===5?.68:0)
  }
  return clip
}

function play(output,buffer,sources,offset=0,loop=0,rate=1) {
  const node=output.context.createBufferSource()
  node.buffer=buffer
  node.playbackRate.value=rate
  node.loop=loop>0
  node.loopEnd=loop
  sources.add(node)
  node.onended=()=>{
    node.disconnect()
    sources.delete(node)
  }
  node.connect(output)
  node.start(0,offset)
}

function cue(s,previous,emit) {
  const g=s.game
  const demo=s.mode==='demo'
  if(demo && s.time>=raceTime)return
  const start=demo?s.time-demoStroke(s.time,0):g.swing
  const passed=t=>previous<t && s.time>=t
  if(passed(start+hitDelay-.113) && g.status==='racing')emit('air')
  if(passed(start+hitDelay) && (demo||start+hitDelay<=g.time))emit('crack')
  if(g.status!=='disqualified' && !g.opponentOut && !g.bothOut)return
  if(passed(g.time+.3))emit('kick')
  if(passed(g.time+.89))emit('splash')
}

function connectAudio(Device,bytes,onScore,abort,fail) {
  if(!Device)throw new Error('Web Audio is unavailable')
  const ctx=new Device()
  const effects={}
  let output,scoreOutput
  try {
    output=ctx.createGain()
    output.gain.value=.72
    output.connect(ctx.destination)
    scoreOutput=ctx.createGain()
    scoreOutput.gain.value=.51
    scoreOutput.connect(ctx.destination)
    for(const name of ['air','crack','kick','splash'])effects[name]=effect(ctx,name)
    for(const name of ['count','go','finish'])effects[name]=signal(ctx,name)
    for(let i=0;i<10;i++)effects['hoof'+i]=hoof(ctx,i)
    ctx.decodeAudioData(bytes).then(onScore).catch(abort)
    return {ctx,output,scoreOutput,effects,field:fieldSound(output)}
  } catch(error) {
    scoreOutput?.disconnect()
    output?.disconnect()
    ctx.close().catch(fail)
    throw error
  }
}

function music(s,score,mode,output,sources) {
  const end=mode==='demo'?score.duration:mode==='award'?0:raceTime-.3
  const offset=mode==='award'?raceTime+s.podiumTime:s.time%end
  play(output,score,sources,offset,end,s.rate)
}

function raceSounds(s,previous,priorMode,audio,sources,distance) {
  const {output,effects}=audio
  const go=priorMode==='countdown' && s.mode==='race'
  if(go)play(output,effects.go,sources)
  const emit=name=>play(output,effects[name],sources,0,0,s.rate)
  cue(s,go?0:previous,emit)
  if(s.game.status!=='racing'||(s.mode==='demo' && s.time>=raceTime)){
    audio.field?.stop()
    return distance
  }
  const metres=s.mode==='demo'?previewDistance(s.time):s.game[s.game.team].x
  audio.field?.update(s,metres)
  footfalls(distance,metres,s.mode==='demo'?'red':s.game.team,emit)
  return metres
}

export function soundTrack(bytes,fail,Device=typeof AudioContext==='undefined'?null:AudioContext) {
  if(!bytes?.byteLength || typeof fail!=='function')throw TypeError('Missing score')
  let audio,score,section='',distance=0
  const sources=new Set()
  function stop() {
    audio?.field?.stop()
    for(const node of sources)node.stop()
    sources.clear()
    section=''
    distance=0
  }
  function close() {
    stop()
    if(!audio)return
    audio.scoreOutput.disconnect()
    audio.output.disconnect()
    audio.ctx.close().catch(fail)
    audio=null
  }
  function abort(error) {
    close()
    fail(error)
  }
  function unlock() {
    try {
      if(!audio)audio=connectAudio(Device,bytes,buffer=>{score=buffer},abort,fail)
      if(audio.ctx.state==='suspended')audio.ctx.resume().catch(abort)
    } catch(error) {
      abort(error)
    }
  }
  function update(s,previous,priorMode=s.mode) {
    if(!audio || !s.sound)return stop()
    const victory=s.mode==='race' && s.after>=finishHold && championshipWin(s.game)
    if(victory && (!Number.isFinite(s.podiumTime)||s.podiumTime>=6))return stop()
    if(!s.playing && !(victory && finished(s)))return stop()
    const {output,effects}=audio
    if(s.mode==='countdown') {
      audio.field?.stop()
      const first=section!=='countdown' && s.time===0
      if(first || Math.floor(s.time)>Math.floor(previous))play(output,effects.count,sources)
      section='countdown'
      return
    }
    const finish=s.game.online?s.game.photoFinish:s.game.winner
    if(finish && s.after<finishHold) {
      if(section==='finish')return
      stop()
      section='finish'
      play(output,effects.finish,sources,s.after)
      return
    }
    if(finish && !victory)return stop()
    const mode=victory?'award':s.mode
    if(score && mode!==section){
      stop()
      section=mode
      music(s,score,mode,audio.scoreOutput,sources)
    }
    distance=raceSounds(s,previous,priorMode,audio,sources,distance)
  }
  return {unlock,update,stop,close}
}
