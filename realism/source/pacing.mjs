import {championshipWin} from './heat.mjs'
import {finished} from './controls.mjs'
import {finishHold} from './show.mjs'

// The race clock can keep moving during a slow asset load, first draw or
// online snapshot. Measure the dance from the frame AFTER the first submission.
export function podiumClock(s){
  if(!s?.game)throw TypeError('Missing playback state')
  let submitted=false,last=null
  const due=()=>s.mode==='race' && s.after>=finishHold && championshipWin(s.game)
  s.podiumTime=null
  return {
    advance(now){
      if(!Number.isFinite(now))throw RangeError('Invalid frame timestamp')
      if(!due()){
        submitted=false
        last=null
        s.podiumTime=null
        return
      }
      if(!submitted)return
      if(!s.playing && !finished(s)){
        last=null
        return
      }
      const delta=last===null?0:Math.max(0,now-last)*.001
      s.podiumTime=(s.podiumTime??0)+delta
      last=now
    },
    presented(angle){
      if(angle==='Trophy' && due())submitted=true
    },
    after(){
      return due()?finishHold+(s.podiumTime??0):s.after
    }
  }
}
