import {advanceRace,newRace,raceInput} from '../realism/source/heat.mjs'

export class RoomError extends Error {}

function encode(bytes){
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}

function credential(){
  return encode(crypto.getRandomValues(new Uint8Array(24)))
}

// Redis stores and relays the room. Only the seated client needs the raw secret.
async function verifier(token){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))
  return encode(new Uint8Array(hash))
}

function invite(){
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>alphabet[n%32]).join('')
}

function other(team){
  return team==='red'?'blue':'red'
}

export async function createRoom(store,team){
  if(!store?.swap || !['red','blue'].includes(team))throw new RoomError('Choose a team.')
  const player={token:credential(),connection:credential()}
  const state={version:1,joined:false,closed:false,start:0,heat:null,
    ready:{red:false,blue:false},score:{red:0,blue:0}}
  const value=JSON.stringify({owner:team,seats:{[team]:{id:await verifier(player.token),connection:player.connection}},state})
  for(let attempt=0;attempt<5;attempt++){
    const code=invite()
    if(await store.swap(code,null,value))return {code,team,...player}
  }
  throw new RoomError('No code available. Try again.')
}

async function change(store,code,edit){
  if(!store?.get || !store.swap || typeof code!=='string' || !/^[A-Z2-9]{6}$/.test(code))
    throw new RoomError('Enter a six-character code.')
  for(let attempt=0;attempt<8;attempt++){
    const old=await store.get(code)
    if(!old)throw new RoomError('Race expired or code invalid.')
    const room=JSON.parse(old)
    if(room.state.closed)throw new RoomError('Race closed.')
    const result=edit(room)
    if(JSON.stringify(room)===old)return result
    room.state.version++
    if(await store.swap(code,old,JSON.stringify(room)))return result
  }
  throw new RoomError('Race busy. Please reconnect.')
}

export async function enter(store,code,token=undefined){
  if(token!==undefined && (typeof token!=='string'||!token))throw new RoomError('Invalid seat.')
  const secret=token??credential(),id=await verifier(secret)
  return change(store,code,({owner,seats,state})=>{
    const team=token?['red','blue'].find(key=>seats[key]?.id===id):other(owner)
    if(!team)throw new RoomError('Invalid seat.')
    if(!token && state.joined)throw new RoomError('This code has already been used.')
    if(!token)state.joined=true
    const connection=credential()
    seats[team]={id,connection}
    return {team,code,token:secret,connection}
  })
}

function ready(state,team,now){
  if(!state.joined || state.heat?.status==='racing')return
  state.ready[team]=true
  if(!state.ready.red || !state.ready.blue)return
  if(Math.max(state.score.red,state.score.blue)===2)state.score={red:0,blue:0}
  state.ready={red:false,blue:false}
  state.start=now+3500
  state.heat=newRace()
}

function update(state,team,action,now){
  if(action==='leave'){
    state.closed=true
    return
  }
  const heat=state.heat
  if(action==='ready')return ready(state,team,now)
  if(heat?.status!=='racing')return
  advanceRace(heat,Math.max(heat.time,(now-state.start)/1000))
  if(heat.winner)state.score[heat.winner]++
  if(action==='tick' || (now<state.start && action==='strike'))return
  raceInput(heat,team,action)
}

export async function command(store,seat,action,now,start=undefined){
  if(typeof seat?.token!=='string' || !seat.connection || !['red','blue'].includes(seat.team))throw new RoomError('Invalid seat.')
  if(!Number.isFinite(now) || !['drive','release','strike','tick','ready','leave'].includes(action))
    throw new RoomError('Invalid control.')
  const id=await verifier(seat.token)
  return change(store,seat.code,({seats,state})=>{
    const current=seats[seat.team]
    if(current?.id!==id || current.connection!==seat.connection)throw new RoomError('Inactive seat.')
    if(start===undefined || start===state.start || action==='leave')update(state,seat.team,action,now)
    return state
  })
}
