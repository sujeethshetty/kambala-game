import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Vector3} from 'three'
import {teamRig} from './show.mjs'
import {topSpeed} from './heat.mjs'

function verifyPlant(rig,lane,slot,start,offset) {
  const stance=slot<8?.228:.175
  const planted=[]
  for(let k=0;k<18;k++){
    const phase=start+3+.009+(stance-.020)*k/17
    const travel=(phase-offset)*4.21
    rig.place(travel,1,.28,-1,lane,travel/11)
    planted.push(rig.feet[slot].localToWorld(new Vector3(0,slot<8?.15:.069,0)))
  }
  const heights=planted.map(p=>p.y)
  const sink=heights[0]-Math.min(...heights)
  assert.ok(sink>(slot<8?.016:.012) && sink<.034,rig.prefix+' contact '+slot+' sank '+sink+' m')
  assert.ok(heights[13]<heights[0]-.008,'Lifted before pushing off')
  const lift=(start+3+stance+.095-offset)*4.21
  rig.place(lift,1,.28,-1,lane,lift/11)
  const clear=rig.feet[slot].localToWorld(new Vector3(0,slot<8?.15:.069,0))
  assert.ok(clear.y>.083,'Foot failed to clear the water after push-off')
  for(const direction of ['x','z']){
    const axis=planted.map(p=>p[direction])
    const drift=Math.max(...axis)-Math.min(...axis)
    assert.ok(drift<.005,rig.prefix+' foot '+slot+' slipped along '+direction+' by '+drift+' m')
  }
}

function verifyRecovery(rig,side,offset,speed){
  const joint=part=>rig.runner.getObjectByName(part+side).getWorldPosition(new Vector3())
  let last,swingX
  for(let i=8;i<=40;i++){
    const step=40+(side==='L'?.5:0)+i/40
    const travel=(step-offset)*4.21
    rig.place(travel,1,-1,-1,0,travel/speed,3,speed)
    const knee=joint('Shin')
    const ankle=joint('Foot')
    if(i===24)swingX=ankle.x
    if(i===40){
      const arc=(swingX-ankle.x)*(side==='L'?-1:1)
      assert.ok(arc>.015 && arc<.05,'Heel must sweep clear, then return to its planting line')
    }
    const angle=joint('Thigh').sub(knee).angleTo(ankle.sub(knee))
    assert.ok(angle<2.94,'Knee locked in the air at frame '+i)
    if(last!==undefined)assert.ok(Math.abs(angle-last)<.4,'Knee snapped at frame '+i)
    last=angle
  }
}

const root=new URL('../assets/',import.meta.url)
const contacts=JSON.parse(await readFile(new URL('Contacts.json',root),'utf8'))
assert.notDeepEqual(contacts.Red,contacts.Indigo)
for(const slot of [0,2,4,6]){
  const span=team=>team[slot+1][0]-team[slot][0]
  assert.ok(span(contacts.Indigo)>span(contacts.Red)+.006,'Stance should follow each animal’s girth')
}
for(const [i,name] of ['Red','Indigo'].entries()) {
  const raw=await readFile(new URL(name+'.glb',root))
  const glb=await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),'')
  const rig=teamRig(glb,i)
  const offset=i*.173
  assert.equal(contacts[name].length,10)
  for(const speed of [7,topSpeed]){
    verifyRecovery(rig,'R',offset,speed)
    verifyRecovery(rig,'L',offset,speed)
  }
  for(const [slot,[x,y,p,size]] of contacts[name].entries()){
    assert.equal(size,slot<8?1:.68)
    assert.ok(p>=0 && p<1)
    rig.place(4.21*(1+p-offset),1,-1,-1,0,p)
    const foot=rig.feet[slot].localToWorld(new Vector3(0,slot<8?.15:.069,0))
    const gap=Math.hypot(x-foot.x,-y+rig.z-foot.z)
    assert.ok(gap<(slot<8?.04:.095) && foot.y<.123,'Incorrect contact '+name+' '+slot+' '+gap+' '+foot.y)
    for(const lane of [0,1])verifyPlant(rig,lane,slot,p,offset)
  }
  console.log(name,'eight hooves and two runner contacts checked against game rig')
}
