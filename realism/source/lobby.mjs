import {connect} from './connection.mjs'
import {inviteLink,raceFrame} from './online.mjs'
import {session,resultReady} from './controls.mjs'

function panel(el,name,message){
  const dialog=el('#lobby')
  for(const section of ['localPlay','pickRoom','invite','paired','reconnect'])el('#'+section).hidden=name!==section
  el('#roomStatus').textContent=message
  el('#lobbyTitle').textContent='Play a friend'
  if(!dialog.open)dialog.showModal()
}

function display(el,client){
  const {seat,state}=client
  if(state.heat){
    el('#lobby').close()
    return
  }
  const name=seat.team==='red'?'Red':'Blue'
  if(!state.joined){
    panel(el,'invite','Waiting for your friend…')
    el('#lobbyTitle').textContent='You’re racing as '+name
    el('#inviteCode').textContent=seat.code.slice(0,3)+' '+seat.code.slice(3)
    el('#shareLink').value=inviteLink(seat.code,location.origin)
    el('#copyLink').textContent='Copy link'
    return
  }
  const ready=state.ready[seat.team]
  panel(el,'paired',ready?'Waiting for your friend…':'Both players must be ready to start.')
  el('#lobbyTitle').textContent='You’re racing as '+name
  for(const team of ['red','blue']){
    const who=team===seat.team?'You':'Friend'
    el('#'+team+'Seat').textContent=(team==='red'?'Red':'Blue')+' · '+who+(state.ready[team]?' ✓':'')
  }
  el('#readyRace').disabled=ready
}

function save(seat){
  try {
    if(seat)sessionStorage.setItem('kambala.seat',JSON.stringify(seat))
    else sessionStorage.removeItem('kambala.seat')
  } catch(error){console.error('Cannot save this seat for reload',error)}
}

function restore(){
  try {
    return JSON.parse(sessionStorage.getItem('kambala.seat')??'null')
  } catch(error){
    console.error('Cannot restore race',error)
    return null
  }
}

async function copyText(el,input,button){
  const field=el(input)
  try {
    await navigator.clipboard.writeText(field.value)
    el(button).textContent='Copied'
  } catch(error){
    console.error('Clipboard unavailable',error)
    field.focus()
    field.select()
    el('#roomStatus').textContent='Copy the selected text.'
  }
}

function wire(el,begin,leave,ready){
  const dialog=el('#lobby'),input=el('#joinCode')
  dialog.onkeydown=event=>event.stopPropagation()
  el('#exitRoom').onclick=leave
  dialog.oncancel=event=>{event.preventDefault();leave()}
  if(location.protocol==='file:'){
    const path=decodeURIComponent(new URL('Play-Kambala.command',location.href).pathname)
    el('#launchGame').value="open '"+path.replaceAll("'","'\\''")+"'"
    el('#friends').onclick=()=>panel(el,'localPlay','')
    el('#copyLaunch').onclick=()=>copyText(el,'#launchGame','#copyLaunch')
    return
  }
  el('#friends').onclick=()=>panel(el,'pickRoom','')
  el('#hostRed').onclick=()=>begin({kind:'create',team:'red'})
  el('#hostBlue').onclick=()=>begin({kind:'create',team:'blue'})
  el('#readyRace').onclick=ready
  el('#joinRoom').onsubmit=event=>{
    event.preventDefault()
    const code=input.value.replace(/\s/g,'').toUpperCase()
    if(!/^[A-Z2-9]{6}$/.test(code))return panel(el,'pickRoom','Enter a six-character invitation code.')
    begin({kind:'join',code})
  }
  el('#copyLink').onclick=()=>copyText(el,'#shareLink','#copyLink')
  const saved=restore()
  const code=new URL(location.href).searchParams.get('join')
  if(code!==null)history.replaceState(null,'',location.pathname)
  if(saved?.token)return begin(saved)
  if(code===null)return
  panel(el,'pickRoom','Choose Join race to claim your place.')
  input.value=code.toUpperCase().slice(0,7)
  el('#joinRace').focus()
}

function controls(s,client,code){
  if(code==='Enter' && resultReady(s) && !s.game.waiting)client.send('ready')
  if(code==='ArrowUp')client.send('drive')
  if(code==='release'||code==='KeyP')client.send('release')
  if(code==='Space' && s.mode==='race')client.send('strike')
  return true
}

export function lobby(el,s,audio){
  if(typeof el!=='function'||!s?.game||!audio)throw TypeError('Missing lobby controls')
  let client,solo
  function leave(){
    client?.send('leave')
    client?.close()
    client=null
    if(location.protocol!=='file:')save(null)
    el('#reconnect').onclick=null
    el('#lobby').close()
    audio.stop()
    if(s.game.online)Object.assign(s,session(),{game:solo})
    s.dirty=true
  }
  function begin(hello){
    if(!s.game.online)solo=s.game
    panel(el,'','Connecting…')
    const changed=connection=>{
      display(el,connection)
      s.dirty=true
    }
    client=connect(hello,changed,()=>panel(el,'','Reconnecting…'),failed,save)
  }
  function failed(message,retry){
    client=null
    if(retry){
      audio.stop()
      s.playing=false
      el('#reconnect').onclick=()=>begin(retry)
      return panel(el,'reconnect',message)
    }
    leave()
    panel(el,'pickRoom',message)
  }
  wire(el,begin,leave,()=>{
    if(s.sound)audio.unlock()
    client.send('ready')
  })
  return {
    advance(){
      if(!client?.state?.heat)return Boolean(s.game.online)
      raceFrame(s,client.state,client.seat.team,Date.now()+client.offset)
      return true
    },
    input(code){
      if(client && (code==='ready'||code==='teams')){leave();return true}
      if(!client?.state?.heat)return Boolean(s.game.online || el('#lobby').open)
      return controls(s,client,code)
    },
    dispose(){client?.close()}
  }
}
