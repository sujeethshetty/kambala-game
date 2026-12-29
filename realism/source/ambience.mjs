import {countdownTime,stridePhase} from './show.mjs'
import {topSpeed,paceScale} from './heat.mjs'

// Resonant bands in turbulent air, splashing water and the two groups of voices.
// One seeded clip per texture, reused at slightly different offsets and speeds.
function noise(ctx,duration,seed,low,high,width) {
  const rate=Math.min(22050,ctx.sampleRate)
  const clip=ctx.createBuffer(1,Math.ceil(rate*duration),rate)
  const data=clip.getChannelData(0)
  const damping=Math.exp(-width/rate)
  const a=2*damping*Math.cos(2*Math.PI*low/rate)
  const b=2*damping*Math.cos(2*Math.PI*high/rate)
  const decay=damping*damping
  let bottom=0,top=0,lastLow=0,lastHigh=0,peak=0
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const air=seed/2147483648-1
    const nextLow=air+a*bottom-decay*lastLow
    const nextHigh=air+b*top-decay*lastHigh
    lastLow=bottom;lastHigh=top
    bottom=nextLow;top=nextHigh
    const t=i/rate
    const gust=.74+.15*Math.sin(7.14*t)+.11*Math.sin(19.7*t)
    data[i]=(bottom+top*1.17)*gust*Math.min(1,t*130,(data.length-1-i)*130/rate)
    peak=Math.max(peak,Math.abs(data[i]))
  }
  if(!(peak>0))throw Error('Empty field sound')
  for(let i=0;i<data.length;i++)data[i]*=.79/peak
  return clip
}

function loop(output,buffer,rate,time){
  const ctx=output.context
  const source=ctx.createBufferSource()
  let gain,pan
  function disconnect(){
    source.disconnect()
    pan?.disconnect()
    gain?.disconnect()
  }
  try{
    pan=ctx.createStereoPanner()
    gain=ctx.createGain()
    gain.gain.value=0
    gain.connect(output)
    pan.connect(gain)
    source.connect(pan)
    source.buffer=buffer
    source.playbackRate.value=rate
    source.loop=true
    source.start(0,time%buffer.duration)
  }catch(error){
    disconnect()
    throw error
  }
  return {
    mix(volume,position){
      const now=ctx.currentTime
      gain.gain.setTargetAtTime(volume,now,.043)
      pan.pan.setTargetAtTime(position,now,.058)
    },
    stop(){
      try{source.stop()}finally{disconnect()}
    }
  }
}

function cheer(voice,stations,z,side,level){
  let strongest=0,ahead=0
  for(const station of stations){
    const gap=station-z
    const swell=1/(1+.041*gap*gap)
    if(swell<=strongest)continue
    strongest=swell
    ahead=gap
  }
  const pan=.64*side+(1-Math.abs(side))*.53*Math.tanh(ahead/6)
  voice.mix(level*(.019+.084*strongest),pan)
}

function mix(voices,s,metres,speed){
  const [left,right,water,lead,mate]=voices
  const demo=s.mode==='demo'
  const axis=s.view==='Chase'?-1:s.view==='Head-on'?1:s.view==='Trackside'?0:.48
  const effort=Math.min(1,speed/topSpeed)
  const level=effort*Math.min(1,Math.max(0,s.time-.6))*(s.rate<1?.63:1)
  // Bank positions in metres match the raised stands in stands.mjs.
  cheer(left,[8,66,102,164,201,236,273,292],metres-2.08,-axis,level)
  cheer(right,[19,46,84,122,148,186,220,254,294],metres-2.08,axis,level)
  const stride=stridePhase(metres,demo?'red':s.game.team)*2*Math.PI
  const rush=Math.sin(2*stride)
  water.mix(level*(s.view==='Hooves'?.082:.051)*(1+.14*rush),.18*axis+.11*rush)
  // Match each rib cage's contraction in expression.mjs, with a step accent.
  const blue=!demo && s.game.team==='blue'
  const clock=s.time+(demo?0:countdownTime)
  const exhale=offset=>Math.max(0,-Math.cos(4.56*(clock+offset)))**2
  const force=level*(.74+.26*effort)
  lead.mix(force*(.007+.099*exhale(blue?1.73:.61))*(1+.13*Math.sin(stride)),-.32*axis)
  mate.mix(force*(.007+.094*exhale(blue?2.69:1.18))*(1-.13*Math.sin(stride)),.32*axis)
}

export function fieldSound(output){
  if(!output?.context)throw TypeError('Missing race effects output')
  const ctx=output.context
  if(typeof ctx.createStereoPanner!=='function'||!output.gain?.setTargetAtTime)return null
  const voices=[]
  let crowd,water,breath,disabled=false
  try{
    crowd=noise(ctx,2.93,119,623,1321,1110)
    water=noise(ctx,1.91,357,1793,3942,5230)
    breath=noise(ctx,1.37,811,168,634,539)
  }catch(error){
    console.error('Could not prepare field ambience',error)
    return null
  }
  function stop(){
    for(const voice of voices)voice.stop()
    voices.length=0
  }
  function update(s,metres){
    if(!s?.game || !Number.isFinite(metres))throw Error('Invalid sound position')
    const speed=s.mode==='demo'?12*paceScale*Math.min(1,metres/4):s.game[s.game.team].speed
    if(disabled||!(speed>0)||s.time<.6)return stop()
    try{
      if(!voices.length){
        voices.push(loop(output,crowd,1,s.time))
        voices.push(loop(output,crowd,.973,s.time+1.07))
        voices.push(loop(output,water,1,s.time))
        voices.push(loop(output,breath,.916,s.time))
        voices.push(loop(output,breath,1.043,s.time+.51))
      }
      mix(voices,s,metres,speed)
    }catch(error){
      disabled=true
      stop()
      console.error('Field ambience unavailable',error)
    }
  }
  return {update,stop}
}
