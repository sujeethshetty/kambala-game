import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Vector3} from 'three'
import {teamRig} from './show.mjs'

function verifyPlant(rig,lane,slot,start) {
  const stance=slot<8?.21:.155
  const planted=[]
  for(let k=0;k<18;k++){
    const phase=start+3+.009+(stance-.020)*k/17
    const travel=(phase-lane*.173)*4.21
    rig.place(travel,1,.28,-1,lane,travel/11)
    planted.push(rig.feet[slot].localToWorld(new Vector3(0,slot<8?.15:.069,0)))
  }
  for(const direction of ['x','y','z']){
    const axis=planted.map(p=>p[direction])
    const drift=Math.max(...axis)-Math.min(...axis)
    assert.ok(drift<.005,rig.prefix+' foot '+slot+' slipped along '+direction+' by '+drift+' m')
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
  assert.equal(contacts[name].length,10)
  for(const [slot,[x,y,p,size]] of contacts[name].entries()){
    assert.equal(size,slot<8?1:.68)
    assert.ok(p>=0 && p<1)
    rig.place(4.21*p,1,-1,-1,0,p)
    const foot=rig.feet[slot].localToWorld(new Vector3(0,slot<8?.15:.069,0))
    const gap=Math.hypot(x-foot.x,-y+rig.z-foot.z)
    assert.ok(gap<(slot<8?.04:.095) && foot.y<.123,'Incorrect contact '+name+' '+slot+' '+gap+' '+foot.y)
    verifyPlant(rig,i,slot,p)
  }
  console.log(name,'eight hooves and two runner contacts checked against game rig')
}
