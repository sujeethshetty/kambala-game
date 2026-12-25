import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {DataTexture} from 'three'
import {sprayMesh} from './spray.mjs'

const marks=JSON.parse(await readFile(new URL('../assets/Contacts.json',import.meta.url),'utf8'))
const create=()=>sprayMesh(marks,new DataTexture())
const actor=(d,speed=10)=>({prefix:'Red',phase:d/4.21,distance:d,strength:1,speed,fall:-1})
const {mesh,draw}=create()
const beads=mesh.getObjectByName('Water beads')
assert.ok(beads.material.transparent && !beads.material.depthWrite && beads.material.opacity<=.43,
  'Spray beads should let the runner show through')
assert.ok(beads.material.color.r<.52 && beads.material.color.g<.24,'Uncoloured spray')
draw(0,{...actor(0,0),strength:0})
assert.ok(!mesh.visible)
draw(.022,actor(.003,.5))
const empty=mesh.getObjectByName('Fine spray')
assert.ok(empty.count===0 && empty.instanceColor,'Empty launch must still have its instance attribute')
const noise=empty.material.uniforms.chop.value
assert.ok(noise?.isData3DTexture && noise.image.depth>=32,'Projected spray stretches into lines at the low camera')
for(let i=1;i<=110;i++)draw(i/100,actor(i*.1))
const films=mesh.material[0].uniforms.filmStrength
assert.ok(films && films.value.length===40,'No breakup over a spray sheet’s lifetime')
const fan=mesh.geometry.attributes.position
const tops=Array.from({length:40},(_,i)=>fan.getY(588*i+294+6*42+20))
assert.ok(Math.max(...tops)>.78 && Math.max(...tops)<1.55,'Lift jet should break near the upper leg')
assert.ok(mesh.material[1].opacity>=.21 && mesh.material[1].opacity<=.44,'Missing translucent wake')
const normal=mesh.geometry.attributes.normal
const active=films.value.findIndex(f=>f>.7)
assert.ok(active>=0)
for(let j=0;j<588;j++){
  const k=588*active+j
  const n=Math.hypot(normal.getX(k),normal.getY(k),normal.getZ(k))
  assert.ok(Math.abs(n-1)<1e-4,'Missing smooth water direction on the rising sheet')
}
const strength=films.value.slice()
assert.ok(strength.some(f=>f>0 && f<1) && strength.some(f=>f===0),'Old spray sheets are still solid')
const saved=beads.instanceMatrix.array.slice(0,16*beads.count)
assert.ok(beads.count>500 && saved.every(Number.isFinite))
draw(1.1,actor(11))
assert.deepEqual(films.value,strength,'Spray sheet changed during the freeze')
assert.deepEqual(beads.instanceMatrix.array.slice(0,saved.length),saved,'Droplets changed when the camera froze')
const deltaHistory=[]
const sheet=mesh.geometry.attributes.position
const slot=2*10+3
for(let j=1;j<=3;j++){
  draw(1.1+j*.01,actor(11+j*.135,13.5))
  const v=slot*588+294+6*42+19
  deltaHistory.push(sheet.getY(v))
}
assert.ok(deltaHistory[0]>.09)
assert.ok(Math.abs(deltaHistory[2]-2*deltaHistory[1]+deltaHistory[0]+.000981)<.00009,
  'The team accelerated but the airborne sheet did not follow gravity')
draw(0,{...actor(0,0),strength:0})
assert.equal(mesh.visible,false)
const second=create()
second.draw(2,{...actor(22,11),prefix:'Indigo',phase:22/4.21+.173})
assert.ok(second.mesh.getObjectByName('Clods').count>50)
function runningSpray(speed) {
  const {mesh,draw}=create()
  const beads=mesh.getObjectByName('Water beads')
  let high=0,close=0,rising=0
  for(let frame=0;frame<160;frame++){
    const time=frame/96
    draw(time,actor(speed*time,speed))
    if(frame<120)continue
    const a=beads.instanceMatrix.array
    for(let j=0;j<beads.count*16;j+=16) {
      const x=a[j+12],y=a[j+13],z=a[j+14]
      assert.ok(Math.abs(x)<2.84 && y>=.07 && y<2.82,'Spray outside the lane')
      if(z> -3.28 && y>.34)close++
      if(y>1.51)high++
      if(z> -3.3 && y>1.23)rising++
    }
  }
  return {high:high/40,close:close/40,rising:rising/40}
}
const sprint=runningSpray(12.6),slow=runningSpray(6.1)
console.log('Airborne water near the team and over shoulder level',sprint,slow)
assert.ok(sprint.high>18 && slow.high===0,'No high spray at racing speed')
assert.ok(sprint.close>500 && sprint.rising>24,'Fine spray is too far behind the feet')
const mist=second.mesh.getObjectByName('Fine spray')
assert.ok(mist?.isInstancedMesh && mist.count>100 && mist.material.transparent,'Missing suspended spray')
const frame=mist.instanceMatrix.array.slice(0,16*mist.count)
second.draw(2,{...actor(22,11),prefix:'Indigo',phase:22/4.21+.173})
assert.deepEqual(mist.instanceMatrix.array.slice(0,16*mist.count),frame,'Mist moved after the finish')
console.log('Verified launch, ballistic trajectory, acceleration, freeze, restart and both lanes.')
