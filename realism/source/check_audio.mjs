import assert from 'node:assert/strict'
import {soundTrack} from './audio.mjs'

async function checkFailure(mode) {
  const errors=[]
  let closed=0,disconnected=0
  class Output {
    sampleRate=48000
    state='running'
    createGain(){
      if(mode==='output')throw Error('output')
      return {gain:{},context:this,connect(){},disconnect(){disconnected++}}
    }
    createBuffer(_,count,sampleRate){
      return {sampleRate,getChannelData(){return new Float32Array(count)}}
    }
    async decodeAudioData(){throw Error('decode')}
    close(){closed++;return Promise.resolve()}
  }
  const sound=soundTrack(new ArrayBuffer(44),error=>errors.push(error.message),Output)
  sound.unlock()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(errors,[mode])
  assert.equal(closed,1,'The failed context remained open')
  assert.equal(disconnected,mode==='decode'?2:0,'Every gain node must disconnect on failure')
  sound.close()
  assert.equal(closed,1,'A page close closed the same context twice')
}

async function checkLevels() {
  const heard=[]
  class Output {
    sampleRate=24000
    state='running'
    createGain(){return {gain:{},context:this,connect(){},disconnect(){}}}
    createBuffer(_,count,sampleRate){
      return {sampleRate,duration:count/sampleRate,getChannelData(){return new Float32Array(count)}}
    }
    async decodeAudioData(){return {duration:37.25}}
    createBufferSource(){
      return {playbackRate:{},connect(node){this.bus=node},disconnect(){},stop(){this.onended()},
        start(){heard.push([this.buffer.duration,this.bus.gain.value])}}
    }
    async close(){}
  }
  const audio=soundTrack(new ArrayBuffer(44),assert.fail,Output)
  const s={playing:true,sound:true,mode:'countdown',time:0,rate:1,
    game:{round:1,status:'racing',swing:0,team:'red',red:{x:0}}}
  try {
    audio.unlock()
    await Promise.resolve()
    audio.update(s,0)
    s.mode='race'
    s.time=s.game.time=.33
    s.game.red.x=1
    audio.update(s,0,'countdown')
    s.game.status='won'
    s.game.winner='red'
    s.after=0
    audio.update(s,.33)
    s.after=4
    audio.update(s,.33)
    assert.equal(heard.filter(([length])=>length===37.25).length,1,'No trophy music before the final')
    s.game.round=3
    s.podiumTime=0
    audio.update(s,.33)
    s.mode='demo'
    s.game.status='racing'
    s.game.winner=null
    audio.update(s,.33)
    const scores=heard.filter(([length])=>length===37.25)
    assert.equal(scores.length,3,'Expected music in race, trophy and demo')
    assert.ok(scores.every(([,level])=>Math.abs(20*Math.log10(level/.72)+3)<.05),'Background music should drop by 3 dB')
    const effects=heard.filter(([length])=>length!==37.25)
    assert.deepEqual(effects.map(([duration])=>duration),[.31,.72,.113,.145,.29,3.35])
    assert.ok(effects.every(([,level])=>level===.72),'Race effects changed level')
    s.mode='race'
    Object.assign(s.game,{online:true,score:{red:1,blue:0},winner:'red',status:'won',opponentOut:true,photoFinish:false,time:3})
    s.time=4
    s.after=1
    audio.update(s,3)
    assert.deepEqual(heard.slice(-2).map(([duration])=>duration),[.32,.72],'A kick should never play the finish cue')
  } finally {
    audio.close()
  }
}

await checkLevels()
await checkFailure('output')
await checkFailure('decode')
console.log('Music is 3 dB quieter in the heat, demo and trophy lift. Effects keep their level. Audio failure cleanup passed.')
