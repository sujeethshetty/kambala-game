import * as THREE from 'three'
import {gameAssets} from './loading.mjs'
import {cameraNames,createShow,raceTime,finishHold,countdownTime,length} from './show.mjs'
import {session,step,press,finished,showResult,resultReady,roundLabel,outcome} from './controls.mjs'
import {hitDelay,finishLine,championshipWin} from './heat.mjs'
import {soundTrack} from './audio.mjs'
import {photography} from './photography.mjs'
import {podiumClock} from './pacing.mjs'
import {stageLoader,warmFrame} from './warmup.mjs'
import {lobby} from './lobby.mjs'
import {entrance} from './entrance.mjs'
import {racePads,viewMenu,screenBudget} from './input.mjs'

function element(id) {
  const node=document.querySelector(id)
  if(!node)throw Error('Missing '+id)
  return node
}

function label(id,text) {
  const el=element('#'+id)
  if(el.textContent!==text)el.textContent=text
}

function teamName(colour) {
  return colour==='red'?'Red':'Blue'
}

function meters(g,waiting) {
  label('racer',teamName(g.team)+' · '+(g.online?g.score[g.team]+'–'+g.score[g.opponent]:g.round+'/3'))
  element('#racer').className=g.team
  label('timer',g.time.toFixed(3)+' s')
  element('#red').value=g.red.x
  element('#blue').value=g.blue.x
  const age=g.time-g.swing
  const snap=age>=hitDelay && age<hitDelay+.128 && g.status==='racing'
  element('#strike').disabled=element('#reset').disabled=waiting
  element('#strike').classList.toggle('snap',snap)
  element('#drive').setAttribute('aria-pressed',String(g.driving))
}

function result(g) {
  const kick=g.status==='disqualified',won=g.status==='won'
  const copy=outcome(g)
  const gap=Math.abs(g.red.x-g.blue.x)
  const margin=gap<.01?'under 1 cm':gap.toFixed(2)+' m'
  const detail=won?'You finished '+margin+' ahead.':'You finished '+margin+' behind.'
  const elapsed=g.time.toFixed(3)+' s'
  const out=g.opponentOut?g.opponent:(kick||g.bothOut)?g.team:null
  label('summary',roundLabel(g)+' · '+(out?g[out].x.toFixed(0)+' m':elapsed))
  label('result',copy.title)
  label('retry',copy.action)
  element('#retry').disabled=Boolean(g.waiting)
  label('teams',g.online?'Leave race':'Change team')
  if(g.online){
    element('#reason').hidden=kick
    const text=g.status==='tie'||g.opponentOut?copy.caption:detail
    label('reason',kick?'':text)
    return
  }
  element('#reason').hidden=kick
  label('reason',kick?'':won && g.round===3?copy.caption:detail)
}

function lights(s) {
  const counting=s.mode==='countdown'
  const go=s.mode==='race' && s.time<.68
  const panel=element('#countdown')
  panel.hidden=!(s.playing && (counting||go))
  if(panel.hidden)return
  label('roundLabel',s.game.online?'Round '+s.game.round:roundLabel(s.game))
  const tick=Math.floor(s.time),age=s.time-tick
  label('signal',go?'GO!':String(countdownTime-tick))
  panel.classList.toggle('go',go)
  const signal=element('#signal')
  signal.style.transform='scale('+(1+.25*Math.exp(-age*13))+')'
  panel.style.opacity=String(go?1-THREE.MathUtils.smoothstep(age,.43,.68):1)
  for(let i=0;i<3;i++)element('#lamp'+(i+1)).classList.toggle('lit',go||i<=tick)
}

function photo(s) {
  const g=s.game
  const shot=(g.online?g.photoFinish:Boolean(g.winner)) && s.after<finishHold
  element('#winner').hidden=!shot || !s.playing
  const flash=element('#flash')
  flash.hidden=!shot || s.after>=.26 || !s.playing
  if(!flash.hidden)flash.style.opacity=String((1-s.after/.26)**2)
  if(!shot)return
  const copy=outcome(g)
  label('flag',showResult(s)?copy.title:'Finish')
  label('winningTime',showResult(s) && g.status==='won'?copy.caption:finishLine+' m · '+g.time.toFixed(3)+' s')
}

function hud(s,angle) {
  const demo=s.mode==='demo',ready=s.mode==='ready',waiting=s.mode==='countdown'
  const resultVisible=resultReady(s)
  element('#intro').hidden=element('#briefing').hidden=!ready
  element('#live').hidden=ready||demo||s.game.status!=='racing'
  element('#finish').hidden=!resultVisible
  element('#preview').hidden=!demo
  element('#mode').hidden=!(ready||demo)
  element('#history').hidden=!ready
  if(ready)label('seriesLabel',s.game.round===1?'3 rounds':roundLabel(s.game))
  element('#pause').hidden=!demo
  element('#pauseBanner').hidden=ready||demo||s.game.online||s.playing||finished(s)
  element('#sound').setAttribute('aria-pressed',String(s.sound))
  label('mode',demo?'Play game':'Watch demo')
  label('sound',s.sound?'Sound on':'Sound off')
  if(demo)label('pause',s.playing?'Pause':'Play')
  element('#friends').hidden=!ready
  element('#reset').hidden=Boolean(s.game.online)
  lights(s)
  photo(s)
  if(resultVisible)return result(s.game)
  if(waiting || (s.mode==='race' && s.game.status==='racing'))return meters(s.game,waiting)
  if(!demo)return
  element('#speed').setAttribute('aria-pressed',String(s.rate!==1))
  element('#seek').value=s.time
  element('output').value='0:'+String(Math.floor(s.time)).padStart(2,'0')+' / 0:'+Math.floor(length)
  label('chapter',s.time<raceTime?'Celebration':'Race')
  label('label',s.time<raceTime?angle:s.stageError?'Celebration unavailable':angle==='Trophy'?'Victory':'Preparing celebration…')
}

function selectKey(e,send) {
  const red=e.code==='Digit1'||e.code==='Numpad1'
  const blue=e.code==='Digit2'||e.code==='Numpad2'
  if(red||blue)send(red?'red':'blue')
  if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
    e.preventDefault()
    element(e.code==='ArrowLeft'?'#chooseRed':'#chooseBlue').focus()
  }
}

function keys(s,send,menu) {
  const buttons=['ArrowUp','Space','Enter','KeyP','KeyR']
  window.addEventListener('keydown',e=>{
    if(element('#reader').open || e.ctrlKey||e.altKey||e.metaKey)return
    if(menu(e))return
    if(s.mode==='ready')return selectKey(e,send)
    // Escape returns focus to the camera button. Keep Space on the cane in a race.
    if(e.code==='Space' && (document.activeElement===element('#home') ||
      (s.mode==='demo' && document.activeElement===element('#angle'))))return
    if(!buttons.includes(e.code))return
    if(document.activeElement?.matches('select,input') && e.code!=='Space')return
    if(e.code==='Enter' && document.activeElement?.matches('button'))return
    e.preventDefault()
    if(!e.repeat)send(e.code==='Space' && s.mode==='demo'?'KeyP':e.code)
  })
  window.addEventListener('keyup',e=>{if(e.code==='ArrowUp' && !element('#reader').open)send('release')})
  const pause=()=>{if(s.playing)send('KeyP')}
  window.addEventListener('blur',pause)
  document.onvisibilitychange=()=>{if(document.hidden)pause()}
  racePads(element('#drive'),element('#strike'),send)
}

function navigation(s,send) {
  const reader=element('#reader'),home=element('#home')
  home.onclick=()=>{
    home.blur()
    send('ready')
  }
  element('#history').onclick=()=>{
    if(s.mode!=='ready')return
    reader.showModal()
    reader.scrollTop=0
  }
  reader.onclick=event=>{
    if(!event.target.closest('[data-play]'))return
    event.preventDefault()
    reader.close()
  }
  reader.onclose=()=>{s.dirty=true}
}

function cameraControl(s,send) {
  const menu=element('#cameraMenu')
  const trigger=element('#angle')
  const views=cameraNames.map((_,i)=>element('#view'+i))
  const change=name=>{
    s.view=name
    if(s.mode==='demo' && s.time>=raceTime)send('chapter')
    s.dirty=true
  }
  const handler=viewMenu(trigger,element('#cameraName'),menu,views,cameraNames,change)
  const dismiss=event=>{
    if(!menu.hidden && !event.target.closest('#views'))trigger.click()
  }
  window.addEventListener('pointerdown',dismiss,true)
  window.addEventListener('focusin',dismiss)
  return handler
}

function controls(el,s,send) {
  keys(s,send,cameraControl(s,send))
  navigation(s,send)
  element('#chooseRed').onclick=()=>send('red')
  element('#chooseBlue').onclick=()=>send('blue')
  element('#leave').onclick=()=>send('ready')
  element('#teams').onclick=()=>send('teams')
  element('#reset').onclick=()=>send('KeyR')
  element('#retry').onclick=()=>send('Enter')
  element('#mode').onclick=()=>send(s.mode==='demo'?'teams':'demo')
  element('#pause').onclick=element('#resume').onclick=()=>send('KeyP')
  element('#sound').onclick=()=>send('sound')
  element('#speed').onclick=()=>send('slow')
  element('#chapter').onclick=()=>send('chapter')
  element('#seek').oninput=()=>send('seek')
  const wide=element('#wide')
  wide.hidden=!document.fullscreenEnabled
  wide.onclick=()=>document.fullscreenElement?document.exitFullscreen():el.requestFullscreen()
  document.onfullscreenchange=()=>label('wide',document.fullscreenElement?'Exit full screen':'Full screen')
}

function clock(s,audio,show) {
  const podium=podiumClock(s)
  let demoShown=false
  const waiting=()=>s.mode==='demo' && s.time>=raceTime && !s.stageError && (!show.stageReady() || !demoShown)
  const online=lobby(element,s,audio)
  let last=performance.now()
  function advance(now,draw=false) {
    const previous=s.time,mode=s.mode
    if(!online.advance() && !waiting())step(s,Math.max(0,now-last)*.001)
    last=Math.max(now,last)
    if(s.mode!=='demo' || s.time<raceTime)demoShown=false
    if(draw)podium.advance(now)
    if(waiting())audio.stop()
    else audio.update(s,previous,mode)
  }
  function send(code) {
    advance(performance.now())
    const old=s.game
    if(code==='sound')s.sound=!s.sound
    else if(code==='slow')s.rate=s.rate===1?.25:1
    else if(code==='chapter')s.time=s.time<raceTime?raceTime:0
    else if(code==='seek')s.time=Number(element('#seek').value)
    else if(!online.input(code))press(s,code)
    if(old!==s.game || ['slow','chapter','seek'].includes(code))audio.stop()
    if(s.sound && s.playing)audio.unlock()
    if(!waiting())audio.update(s,s.time)
    s.dirty=true
  }
  function presented(angle){
    podium.presented(angle)
    if(s.mode==='demo' && angle==='Trophy' && !demoShown){
      demoShown=true
      last=Math.max(last,performance.now())
    }
  }
  return {advance,send,presented,after:podium.after,dispose:online.dispose}
}

function shot(show,s,aspect,now,after) {
  if(s.mode==='demo')return show.update(s.time,aspect,s.view)
  if(s.mode==='ready')return show.start(s.game,null,aspect,now*.001)
  if(s.mode==='countdown')return show.start(s.game,s.time,aspect)
  return show.game(s.game,after,aspect,s.view)
}

function display(el) {
  const touch=window.matchMedia('(pointer: coarse)').matches
  return screenBudget(Math.max(1,el.clientWidth),Math.max(1,el.clientHeight),window.devicePixelRatio||1,touch,{
    hardwareConcurrency:window.navigator?.hardwareConcurrency??8,
    deviceMemory:Reflect.get(window.navigator??{},'deviceMemory')??8
  })
}

function drawScene(el,renderer,s,show,look,stage,timer,title,resize,reduce){
  const reader=element('#reader')
  let previousDraw=-100
  renderer.setAnimationLoop(now=>{
    if(reader.open)return
    const hold=show.stageReady() && finished(s) && championshipWin(s.game) && (!reduce || (s.podiumTime??0)<6)
    const idle=s.mode==='ready'||hold
    if(!s.playing && !s.dirty && (!idle||document.hidden||now-previousDraw<(hold?41:32)))return
    previousDraw=now
    timer.advance(now,true)
    stage.update()
    if(title.layout(s.mode==='ready'))resize()
    const aspect=el.clientWidth/Math.max(1,el.clientHeight)
    const frame=shot(show,s,aspect,now,timer.after())
    frame.camera.userData.reduceMotion=reduce
    title.compose(frame,now)
    look.focus(frame.camera)
    renderer.render(frame.scene,frame.camera)
    timer.presented(frame.angle)
    hud(s,frame.angle)
    s.dirty=false
  })
}

function start(el,renderer,show,raw,look,files) {
  const s={...session(),view:'Auto',dirty:true,sound:typeof AudioContext!=='undefined'}
  const audio=soundTrack(raw,error=>{
    console.error(error)
    s.sound=false
    s.dirty=true
    element('#sound').disabled=true
  })
  element('#sound').disabled=!s.sound
  const stage=stageLoader(s,show,files,renderer)
  const timer=clock(s,audio,show)
  controls(el,s,timer.send)
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const title=entrance(el,element('#chooseRed'),element('#chooseBlue'),reduce)
  const resize=()=>{
    const width=Math.max(1,el.clientWidth),height=Math.max(1,el.clientHeight)
    renderer.setPixelRatio(display(el).ratio)
    renderer.setSize(width,height,false)
    s.dirty=true
  }
  window.addEventListener('resize',resize)
  window.addEventListener('pagehide',event=>{
    if(event.persisted)return
    stage.close()
    timer.dispose()
    title.dispose()
    audio.close()
    renderer.setAnimationLoop(null)
    look.dispose()
    renderer.dispose()
  })
  resize()
  drawScene(el,renderer,s,show,look,stage,timer,title,resize,reduce)
  element('header').hidden=element('footer').hidden=false
  element('#loading').hidden=true
}

function fallback(error) {
  console.error(error)
  element('main').classList.toggle('lineup',false)
  element('header').hidden=element('footer').hidden=element('canvas').hidden=true
  const video=element('video')
  element('#unavailable').hidden=video.hidden=false
  video.src='Kambala.mp4'
  element('#loading').hidden=true
  video.onerror=()=>{
    element('#loading').hidden=false
    element('#unavailable').hidden=true
    element('#loading [role=status]').textContent='Reload the page to try again.'
    element('#loading progress').hidden=true
  }
}

async function open() {
  const el=element('main'),canvas=element('canvas')
  const quality=display(el)
  const renderer=new THREE.WebGLRenderer({canvas,antialias:!quality.compact,powerPreference:'high-performance',outputBufferType:THREE.HalfFloatType})
  let look,files
  try {
    const sets=JSON.parse(element('#resources').textContent)
    files=gameAssets(quality.compact?sets.compact:sets.desktop,element('#loading progress'))
    look=photography(renderer,quality)
    const show=await createShow(files.load,quality,true)
    const frame=show.start(session().game,null,el.clientWidth/Math.max(1,el.clientHeight))
    const [raw]=await Promise.all([files.load('Preview.wav'),warmFrame(renderer,frame)])
    start(el,renderer,show,raw,look,files)
  } catch(error) {
    files?.close()
    look?.dispose()
    renderer.dispose()
    throw error
  }
}

open().catch(fallback)
