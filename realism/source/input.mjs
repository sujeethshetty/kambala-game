export function screenBudget(width,height,dpr,touch,device={hardwareConcurrency:8,deviceMemory:8}) {
  if(![width,height,dpr].every(n=>Number.isFinite(n)&&n>0))throw RangeError('Invalid display size')
  const short=Math.min(width,height)
  const phone=short<=590
  const limited=(device.hardwareConcurrency??8)<=4 || (device.deviceMemory??8)<=4
  const low=phone || limited
  const compact=low || (touch && short<=1050) || Math.max(width,height)<=1024
  const tier=low?'low':compact?'medium':'high'
  const pixels=phone?760000:limited?1060000:compact?1450000:3686400
  const ratio=Math.min(dpr,phone?1.5:2,2560/Math.max(width,height),Math.sqrt(pixels/(width*height)))
  return {ratio,compact,tier,shadow:low?1024:compact?1536:2048,water:low?640:compact?896:1280}
}

// Keep ownership of the drive finger while another finger taps the cane.
export function racePads(drive,strike,send) {
  if(!drive?.setPointerCapture || !strike || typeof send!=='function')throw TypeError('Missing race controls')
  let held=null
  drive.onpointerdown=event=>{
    if(held!==null || event.button!==0)return
    event.preventDefault()
    drive.setPointerCapture(event.pointerId)
    held=event.pointerId
    send('ArrowUp')
  }
  function release(event) {
    if(event.pointerId!==held)return
    held=null
    send('release')
  }
  drive.onlostpointercapture=drive.onpointerup=drive.onpointercancel=release
  strike.onpointerdown=event=>{
    if(event.button!==0 || strike.disabled)return
    event.preventDefault()
    send('Space')
  }
  // Keyboard and assistive activation deliver a click without a pointer tap.
  strike.onclick=event=>{if(!event.detail && !strike.disabled)send('Space')}
  drive.oncontextmenu=strike.oncontextmenu=event=>event.preventDefault()
}

export function viewMenu(trigger,label,menu,items,names,change) {
  if(!trigger||!label||!menu||!names?.length||items?.length!==names.length||typeof change!=='function'){
    throw TypeError('Invalid camera menu')
  }
  let active=0,cursor=0
  function open(value) {
    menu.hidden=!value
    trigger.setAttribute('aria-expanded',String(value))
    cursor=active
    if(value)items[cursor].focus({preventScroll:true})
  }
  function select(index) {
    active=index
    label.textContent=names[index]
    trigger.setAttribute('aria-label','Camera view, '+names[index])
    items.forEach((option,i)=>option.setAttribute('aria-checked',String(i===index)))
    open(false)
    change(names[index])
  }
  open(false)
  trigger.onclick=()=>open(menu.hidden)
  items.forEach((option,i)=>{option.onclick=()=>select(i)})
  return event=>{
    const key=event.code
    if(key==='KeyC'){
      event.preventDefault()
      if(!event.repeat)select((active+1)%names.length)
      return true
    }
    if(menu.hidden)return false
    if(key==='Tab'){open(false);return false}
    event.preventDefault()
    if(key==='Escape'){
      open(false)
      trigger.focus({preventScroll:true})
    }
    if(key==='Enter'||key==='Space')select(cursor)
    const offset={ArrowLeft:-1,ArrowRight:1,ArrowDown:2,ArrowUp:-2}[key]
    if(offset){
      cursor=(cursor+offset+items.length)%items.length
      items[cursor].focus({preventScroll:true})
    }
    return true
  }
}
