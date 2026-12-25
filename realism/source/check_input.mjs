import assert from 'node:assert/strict'
import {racePads, viewMenu, screenBudget} from './input.mjs'
import {cameraNames} from './show.mjs'

function padTest() {
  const history=[],captured=[]
  const drive={setPointerCapture:id=>captured.push(id)},strike={}
  const pointer=id=>({pointerId:id,button:0,preventDefault(){}})
  racePads(drive,strike,key=>history.push(key))
  drive.onpointerdown(pointer(2))
  drive.onpointerdown(pointer(3))
  strike.onpointerdown(pointer(4))
  strike.onclick({detail:1})
  drive.onpointerup(pointer(3))
  assert.deepEqual(history,['ArrowUp','Space'],'Second finger released the drive or struck twice')
  drive.onpointercancel(pointer(2))
  drive.onlostpointercapture(pointer(2))
  strike.onclick({detail:0})
  assert.deepEqual(captured,[2])
  assert.deepEqual(history,['ArrowUp','Space','release','Space'])
}

function menuTest(){
  const make=()=>({hidden:false,attrs:{},focus(){},setAttribute(key,value){this.attrs[key]=value}})
  const menu=make(),button=make(),label=make(),items=cameraNames.map(make)
  const changes=[]
  const handler=viewMenu(button,label,menu,items,cameraNames,n=>changes.push(n))
  const key=(code,repeat=false)=>handler({code,repeat,preventDefault(){}})
  assert.ok(menu.hidden && button.attrs['aria-expanded']==='false')
  button.onclick()
  assert.ok(!menu.hidden)
  key('ArrowRight')
  key('Enter')
  assert.equal(label.textContent,'Chase')
  assert.equal(items[1].attrs['aria-checked'],'true')
  assert.ok(menu.hidden)
  key('KeyC')
  key('KeyC',true)
  assert.equal(label.textContent,'Trackside')
  button.onclick()
  items[5].onclick()
  key('KeyC')
  assert.deepEqual(changes,['Chase','Trackside','Head-on','Auto'])
  button.onclick()
  key('Escape')
  assert.equal(menu.hidden,true)
  assert.ok(!handler({code:'Space'}))
  assert.equal(label.textContent,'Auto')
}

function screens(){
  for(const [w,h] of [[320,568],[390,844],[844,390],[768,1024],[1180,820],[1366,1024]]){
    const quality=screenBudget(w,h,3,true)
    assert.ok(quality.compact)
    assert.ok(w*h*quality.ratio**2<=(Math.min(w,h)<600?760001:1450001),'Too many pixels for touch mode')
    assert.ok(quality.shadow<=1536 && quality.water<=896)
    assert.deepEqual(quality,screenBudget(h,w,3,true),'Rotation changed device budget')
  }
  const desktop=screenBudget(1920,1080,1,false)
  assert.ok(!desktop.compact && desktop.shadow===2048 && desktop.water===1280 && desktop.ratio===1)
  assert.throws(()=>screenBudget(0,900,2,false),RangeError)
}

padTest()
menuTest()
screens()
console.log('Simultaneous hold and strike, pointer cancellation, camera menu, Escape and C cycling verified.')
