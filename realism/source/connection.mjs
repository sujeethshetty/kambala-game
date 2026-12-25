function packet(client,data){
  const msg=JSON.parse(data)
  if(msg.kind==='error')return client.fail(msg.message)
  if(msg.kind==='seat'){
    client.seat={kind:'resume',team:msg.team,token:msg.token,code:msg.code}
    client.save(client.seat)
    client.offset=msg.now-Date.now()
    client.socket.send(JSON.stringify({kind:'ping',sent:Date.now()}))
    return
  }
  if(msg.kind==='pong'){
    client.offset=msg.now-(msg.sent+Date.now())/2
    return
  }
  if(msg.kind!=='state' || !client.seat)throw Error('Invalid race response.')
  if(msg.state.closed)return client.fail('Your friend left the race.')
  clearTimeout(client.timeout)
  const returning=!client.connected
  client.connected=true
  client.retries=0
  client.state=msg.state
  const heat=msg.state.heat
  if(returning && heat?.status==='racing'){
    const held=client.driveStart===msg.state.start
    if(heat[client.seat.team].driving!==held)client.send(held?'drive':'release')
  }
  client.changed(client)
}

function heartbeat(client){
  let count=0
  client.pulse=setInterval(()=>{
    if(++count>17 || Date.now()-client.lastHeard>30000)return client.socket.close()
    if(client.socket.readyState===1)client.socket.send(JSON.stringify({kind:'ping',sent:Date.now()}))
  },12000)
}

function dial(client,hello){
  const url=new URL('/api/race',location.origin)
  url.protocol=location.protocol==='https:'?'wss:':'ws:'
  const socket=new WebSocket(url)
  client.socket=socket
  client.lastHeard=Date.now()
  client.timeout=setTimeout(()=>socket.close(),10000)
  socket.onopen=()=>{
    if(client.closed)return
    socket.send(JSON.stringify(hello))
    heartbeat(client)
  }
  socket.onmessage=event=>{
    if(client.closed)return
    client.lastHeard=Date.now()
    try {
      packet(client,event.data)
    } catch(error){
      console.error(error)
      client.fail('Could not read the race. Please try again.')
    }
  }
  socket.onerror=()=>console.error('Race server connection failed.')
  socket.onclose=()=>{
    clearInterval(client.pulse)
    clearTimeout(client.timeout)
    if(client.closed)return
    client.connected=false
    if(!client.seat || ++client.retries>4)return client.fail('Race connection lost. Please try again.',client.seat)
    client.reconnecting()
    client.timeout=setTimeout(()=>dial(client,client.seat),350*client.retries)
  }
}

export function connect(hello,changed,reconnecting,error,save){
  if(!hello?.kind || ![changed,reconnecting,error,save].every(f=>typeof f==='function'))throw TypeError('Missing race callbacks')
  const seat=hello.kind==='resume'?hello:null
  const client={seat,state:null,socket:null,closed:false,connected:false,driveStart:null,retries:0,offset:0,
    timeout:0,pulse:0,changed,reconnecting,save,
    send(kind){
      const start=client.state?.start??0
      if(kind==='drive'||kind==='release')client.driveStart=kind==='drive'?start:null
      if(!client.connected || client.socket?.readyState!==1 || !client.seat)return false
      client.socket.send(JSON.stringify({kind,start}))
      return true
    },
    close(){
      client.closed=true
      clearInterval(client.pulse)
      clearTimeout(client.timeout)
      client.socket?.close()
    },
    fail(message,retry=null){
      client.close()
      error(message,retry)
    }
  }
  dial(client,hello)
  return client
}
