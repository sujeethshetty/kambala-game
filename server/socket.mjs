import {advanceRace} from '../realism/source/heat.mjs'
import {createRoom,enter,command,RoomError} from './room.mjs'

async function identify(store,message){
  if(message.kind==='create')return createRoom(store,message.team)
  if(message.kind==='join')return enter(store,message.code)
  if(message.kind==='resume' && message.token)return enter(store,message.code,message.token)
  throw new RoomError('Invalid invitation.')
}

function feed(store,seat,signal,send,fail){
  let version=0,finish
  function receive(record){
    if(signal.aborted)return
    if(!record)return fail(new RoomError('Race expired.'))
    const {state,seats}=JSON.parse(record)
    if(state.version<=version)return
    if(seats[seat.team]?.connection!==seat.connection)return fail(new RoomError('Race opened elsewhere.'))
    version=state.version
    send({kind:'state',state,now:Date.now()})
    clearTimeout(finish)
    if(state.closed || state.heat?.status!=='racing')return
    // Calculate the next possible finish or disqualification from the last input.
    const end=structuredClone(state.heat)
    advanceRace(end,45)
    const due=Math.ceil(state.start+end.time*1000)-Date.now()+2
    finish=setTimeout(()=>command(store,seat,'tick',Date.now(),state.start).catch(fail),Math.max(0,due))
  }
  signal.addEventListener('abort',()=>clearTimeout(finish),{once:true})
  const read=()=>store.get(seat.code).then(receive).catch(fail)
  store.watch(seat.code,signal,record=>record?receive(record):read()).catch(fail)
  read()
  return read
}

function limitMessages(socket,handle,fail){
  let queue=Promise.resolve(),backlog=0,until=0,count=0
  socket.on('message',(raw,binary)=>{
    const now=Date.now()
    if(now>=until){until=now+1000;count=0}
    if(binary || ++count>24 || ++backlog>12)return fail(new RoomError('Too many controls.'))
    queue=queue.then(()=>handle(JSON.parse(raw.toString()),now)).catch(fail).finally(()=>{backlog--})
  })
}

export function connectPlayer(socket,store){
  if(!socket?.send || !store?.watch)throw TypeError('Missing socket or room store')
  const session=new AbortController()
  const {signal}=session
  let seat,read,timeout=setTimeout(()=>socket.close(1008,'Join timeout'),10000)
  function send(payload){
    if(socket.readyState===1)socket.send(JSON.stringify(payload))
  }
  function fail(error){
    if(signal.aborted)return
    session.abort()
    if(error instanceof RoomError)send({kind:'error',message:error.message})
    else console.error('Race connection failed',error.message)
    socket.close(error instanceof RoomError?1008:1011)
  }
  socket.on('error',fail)
  socket.on('close',()=>{session.abort();clearTimeout(timeout)})
  limitMessages(socket,async(message,now)=>{
    // A browser can send its leave frame and close in the same event loop turn.
    const leaving=seat && message?.kind==='leave'
    if(!leaving && (signal.aborted || socket.readyState!==1))return
    if(!message?.kind)throw new RoomError('Missing command.')
    if(!seat){
      seat=await identify(store,message)
      if(signal.aborted)return
      clearTimeout(timeout)
      timeout=setTimeout(()=>socket.close(1012,'Reconnect'),240000)
      send({kind:'seat',code:seat.code,team:seat.team,token:seat.token,now:Date.now()})
      read=feed(store,seat,signal,send,fail)
      return
    }
    if(message.kind==='ping'){
      send({kind:'pong',now,sent:message.sent})
      return read()
    }
    if(message.kind==='tick'||!Number.isFinite(message.start))throw new RoomError('Invalid control.')
    await command(store,seat,message.kind,now,message.start)
  },fail)
}
