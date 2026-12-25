import {EventEmitter} from 'node:events'

// A Mac hosts both players in the same process. Keep a spent code retired
// until the launcher quits, even after its race record expires.
export function memoryStore(){
  const records=new Map(),spent=new Set(),events=new EventEmitter()
  function get(code){
    const room=records.get(code)
    if(!room)return null
    if(room.expires>Date.now())return room.value
    records.delete(code)
    return null
  }
  return {
    async get(code){return get(code)},
    async swap(code,old,next){
      // Keep the check and update in one turn of the event loop.
      if(get(code)!==old || (!old && spent.has(code)))return false
      if(!old)for(const key of records.keys())get(key)
      if(JSON.parse(next).state.joined)spent.add(code)
      records.set(code,{value:next,expires:Date.now()+900000})
      events.emit(code,next)
      return true
    },
    async watch(code,signal,notify){
      events.on(code,notify)
      signal.addEventListener('abort',()=>events.off(code,notify),{once:true})
      notify(null)
    }
  }
}
