import assert from 'node:assert/strict'
import {test} from 'node:test'
import {soundTrack} from '../realism/source/audio.mjs'
import {startHeat} from '../realism/source/heat.mjs'
import {raceTime,finishHold} from '../realism/source/show.mjs'

function param(){
  return {value:0,setTargetAtTime(value,time,smoothing){
    assert.ok(Number.isFinite(value+time+smoothing) && smoothing>0)
    this.value=value
  }}
}

async function setup(t,failAt=0){
  const voices=[],nodes=[],buffers=[]
  let panners=0
  const node=params=>{
    const base={...params,connect(destination){this.bus=destination},disconnect(){this.disconnected=true}}
    nodes.push(base)
    return base
  }
  class Device{
    currentTime=0
    sampleRate=24000
    state='running'
    createGain(){return node({gain:param(),context:this})}
    createStereoPanner(){
      if(++panners===failAt)throw Error('No more panners')
      return node({pan:param()})
    }
    createBuffer(_,count,sampleRate){
      const wave=new Float32Array(count)
      buffers.push(wave)
      return {duration:count/sampleRate,sampleRate,getChannelData:()=>wave}
    }
    async decodeAudioData(){return {duration:37.25}}
    createBufferSource(){
      return node({playbackRate:param(),start(_,offset){
        this.offset=offset
        if(this.bus.pan)voices.push(this)
      },stop(){this.stopped=true;this.onended?.()}})
    }
    async close(){}
  }
  const audio=soundTrack(new ArrayBuffer(44),assert.fail,Device)
  const s={mode:'race',game:startHeat(),time:6,sound:true,playing:true,rate:1,view:'Head-on'}
  s.game.red={x:68,speed:12}
  audio.unlock()
  await Promise.resolve()
  t.after(()=>audio.close())
  return {audio,s,active:()=>voices.filter(v=>!v.stopped),nodes,buffers}
}

for(const online of [false,true])test('the podium score waits for a presented frame, online='+online,async t=>{
  const {audio,s,nodes}=await setup(t)
  const offsets=()=>nodes.filter(n=>n.buffer?.duration===37.25).map(n=>n.offset)
  Object.assign(s.game,{round:3,status:'won',winner:'red',score:{red:2,blue:1},online,photoFinish:true})
  s.after=finishHold-.2
  audio.update(s,6)
  s.after=finishHold+1.4
  audio.update(s,6)
  assert.deepEqual(offsets(),[],'Music started over the finish')
  s.podiumTime=0
  audio.update(s,6)
  assert.deepEqual(offsets(),[raceTime],'The opening beat was skipped')
  s.after=finishHold+6.5
  s.playing=false
  s.podiumTime=5.1
  audio.update(s,6)
  assert.deepEqual(offsets(),[raceTime])
  assert.equal(nodes.find(n=>n.buffer?.duration===37.25).stopped,undefined)
  s.podiumTime=6
  audio.update(s,6)
  assert.ok(nodes.find(n=>n.buffer?.duration===37.25).stopped)
})

test('the nearest grandstand swells as the camera passes and stereo follows the view',async t=>{
  const {audio,s,active}=await setup(t)
  audio.update(s,6)
  assert.equal(active().length,5)
  const [left,right,water,lead,mate]=active()
  const gain=v=>v.bus.bus.gain.value
  assert.ok(left.bus.pan.value<0 && right.bus.pan.value>0)
  assert.ok(gain(left)>2*gain(right))
  assert.notEqual(lead.playbackRate.value,mate.playbackRate.value)
  assert.ok(lead.bus.pan.value<0 && mate.bus.pan.value>0)
  const full=gain(water)
  s.view='Chase'
  s.game.red={x:150,speed:8.5}
  audio.update(s,6)
  assert.ok(gain(right)>gain(left)*2)
  assert.ok(left.bus.pan.value>0 && right.bus.pan.value<0)
  assert.ok(gain(water)<full)
  for(const voice of active()){
    const samples=voice.buffer.getChannelData(0)
    assert.ok(voice.loop && gain(voice)<.19)
    assert.ok(samples.every(v=>Number.isFinite(v)&&Math.abs(v)<.9))
    assert.ok(samples.some(v=>Math.abs(v)>.08))
    assert.ok(Math.abs(samples[0])+Math.abs(samples.at(-1))<.001)
  }
})

test('the pair exhales separately and dynamic changes reuse their sound nodes',async t=>{
  const {audio,s,active,buffers}=await setup(t)
  const initial=buffers.length
  const peaks=[]
  for(let i=0;i<120;i++){
    s.time+=1/60
    s.game.red.x+=s.game.red.speed/60
    audio.update(s,s.time-1/60)
    assert.equal(active().length,5)
    peaks.push(active().slice(3).map(n=>n.bus.bus.gain.value))
  }
  assert.ok(peaks.some(([a,b])=>a>b*3))
  assert.ok(peaks.some(([a,b])=>b>a*3))
  assert.equal(buffers.length,initial,'Avoid synthesising new clips during the race')
})

test('a partial stereo failure releases all panners and keeps the race mix live',async t=>{
  const {audio,s,active,nodes}=await setup(t,3)
  const report=t.mock.method(console,'error',()=>{})
  audio.update(s,s.time)
  audio.update(s,s.time)
  assert.equal(report.mock.callCount(),1)
  assert.equal(active().length,0)
  assert.ok(nodes.filter(n=>n.pan).every(n=>n.disconnected))
  assert.ok(nodes.some(n=>n.buffer?.duration===37.25 && !n.stopped))
  audio.close()
  assert.ok(nodes.every(n=>n.disconnected))
})

test('countdown, kicks, result, pause, mute, seek and demo trophy all clear field ambience',async t=>{
  const {audio,s,active,nodes}=await setup(t)
  const hear=count=>{audio.update(s,s.time);assert.equal(active().length,count)}
  s.mode='countdown'
  hear(0)
  s.mode='race'
  hear(5)
  s.playing=false;hear(0)
  s.playing=true;hear(5)
  s.sound=false;hear(0)
  s.sound=true;hear(5)
  s.game.status='disqualified';hear(0)
  s.game.status='racing';hear(5)
  Object.assign(s.game,{status:'won',winner:'red'})
  s.after=0;hear(0)
  audio.stop()
  Object.assign(s,{mode:'demo',game:startHeat(),time:8,rate:.25})
  hear(5)
  audio.stop()
  assert.equal(active().length,0)
  s.time=15;hear(5)
  s.time=raceTime;hear(0)
  audio.close()
  assert.ok(nodes.every(n=>n.disconnected),'Audio graph leaked a node')
})

test('blue hoof sounds follow the same stagger as the lead buffalo',async t=>{
  const {audio,s,nodes}=await setup(t)
  s.game=startHeat('blue')
  s.game.online=true
  const hooves=()=>nodes.filter(n=>n.buffer?.duration===.29).length
  s.game.blue.x=.31
  audio.update(s,5.98)
  assert.equal(hooves(),0,'Red rear hoof played in the blue lane')
  s.game.blue.x=1.22
  audio.update(s,6)
  assert.equal(hooves(),1,'Missed the blue foreleg at its plant')
})

for(const colour of ['red','blue'])test('both buffaloes and the runner sound once per contact, '+colour,async t=>{
  const {audio,s,nodes,buffers}=await setup(t)
  const {readFile}=await import('node:fs/promises')
  const marks=JSON.parse(await readFile(new URL('../realism/assets/Contacts.json',import.meta.url),'utf8'))
  const contacts=marks[colour==='red'?'Red':'Indigo']
  const initial=buffers.length
  s.game=startHeat(colour)
  s.game[colour].speed=10
  const shift=colour==='red'?0:.173
  const heard=[]
  for(let i=0;i<=250;i++){
    s.game[colour].x=4.21*i/250
    const before=nodes.length
    audio.update(s,s.time)
    audio.update(s,s.time)
    for(const n of nodes.slice(before)){
      if(n.buffer && !n.loop)heard.push({clip:n.buffer,phase:(i/250+shift)%1})
    }
  }
  assert.equal(heard.length,10)
  assert.equal(buffers.length,initial)
  for(const [i,[,,phase]] of contacts.entries()){
    const expected=(phase-(i<8?.026:.031)+1)%1
    const hit=heard.find(h=>Math.abs(h.phase-expected)<.0041)
    assert.ok(hit,'Missed contact '+i)
    const data=hit.clip.getChannelData(0)
    const peak=Math.max(...data.map(Math.abs))
    assert.ok(peak>.01 && peak<.24)
    assert.equal(Math.abs(data.at(-1)),0)
  }
})
