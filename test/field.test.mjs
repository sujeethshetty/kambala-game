import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {floodedTrack,disturb} from '../realism/source/paddy.mjs'
import {eveningLight} from '../realism/source/evening.mjs'
import {rice} from '../realism/source/rice.mjs'
import {finishLine} from '../realism/source/heat.mjs'

function shore(){
  const scene=new THREE.Scene()
  const water=floodedTrack(new THREE.Texture(),640)
  scene.add(water)
  const bank={}
  for(const name of ['Clay','FarRice','Palm','Leather']){
    const mat=new THREE.MeshStandardMaterial({name})
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(),mat)
    mesh.name='Start_bank_'+name
    scene.add(mesh)
    bank[name]=mesh
  }
  return {scene,water,bank}
}

function compile(material){
  const shader={...THREE.ShaderLib.physical,uniforms:{}}
  material.onBeforeCompile(shader)
  return shader
}

test('the existing crowns sway on the same clock as the field and their shadows',()=>{
  const {scene,water,bank}=shore()
  eveningLight(scene,true,true)
  const fronds=compile(bank.Palm.material)
  assert.equal(fronds.uniforms.breeze,water.material.uniforms.time)
  assert.match(fronds.vertexShader,/frond/)
  const depth=compile(bank.Palm.customDepthMaterial)
  assert.equal(depth.uniforms.breeze,fronds.uniforms.breeze)
  assert.match(depth.vertexShader,/frond/)
  assert.equal(bank.Clay.customDepthMaterial,undefined)
})

test('open irrigation, water between planting rows and worn clay survive compact mode',()=>{
  const {scene,bank}=shore()
  const sway=rice(scene,true)
  eveningLight(scene,true,true)
  const mud=compile(bank.Clay.material)
  assert.match(mud.fragmentShader,/footprint/)
  assert.match(mud.fragmentShader,/rootlet/)
  const field=compile(bank.FarRice.material)
  assert.match(field.fragmentShader,/channel/)
  assert.match(compile(bank.Leather.material).fragmentShader,/mistTime/)
  sway(5,57)
  const crop=scene.getObjectByName('Rice').children.find(c=>c.visible && c.name==='Paddy' && c.boundingSphere.center.z>40)
  const stems=Array.from({length:crop.count},(_,i)=>crop.instanceMatrix.array.slice(16*i,16*i+16))
  const planted=stems.filter(s=>s[12]>12)
  assert.ok(planted.length>450)
  assert.ok(planted.every(s=>Math.abs(s[12]-3.2-11.2-.62*Math.sin(s[14]*.249))>.44),'Planting blocked the canal')
  assert.ok(Math.max(...planted.map(s=>s[5]))-Math.min(...planted.map(s=>s[5]))>.6)
})

function team(i,distance){
  const identity=new THREE.Matrix4()
  return {x:6.4*i,z:distance-2.08,phase:distance/4.21+.173*i,distance,speed:11,
    prefix:i?'Indigo':'Red',root:{userData:{mudLoad:{value:0}}},fall:-1,strength:1,
    feet:Array(10).fill({matrixWorld:identity}),runner:{matrixWorld:identity}}
}

test('ripples remain anchored at measured impacts, including after a restart and seek',()=>{
  const {water}=shore()
  const marks=['Red','Indigo'].reduce((map,name,i)=>{
    map[name]=Array.from({length:10},(_,k)=>[.68+i*.03,-1.19,.46+k*.01,1])
    return map
  },{})
  const frame=d=>disturb(water,[team(0,d),team(1,d+.8)],d/11,marks)
  frame(14)
  const ripples=water.material.uniforms.hoofTrail.value
  assert.equal(ripples.length,16)
  assert.equal(ripples[0].x,.68)
  assert.ok(Math.abs(ripples[8].x-7.11)<1e-5)
  const snapshot=ripples.map(v=>v.clone())
  const expected=-2.08+1.19+.46*4.21
  assert.ok(Math.abs(ripples[0].y-expected)<1e-5)
  frame(14.1)
  assert.ok(Math.abs(ripples[0].y-expected)<1e-5)
  assert.ok(ripples[0].z>snapshot[0].z)
  frame(0)
  frame(14)
  assert.deepEqual(ripples,snapshot)
})

test('two egrets unfold from the far bank, clear the rail and replay deterministically',async()=>{
  const {egrets}=await import('../realism/source/egret.mjs')
  const scene=new THREE.Scene()
  const pose=egrets(scene)
  assert.throws(()=>pose(NaN))
  const group=scene.getObjectByName('Egrets')
  assert.equal(group.children.length,2)
  pose(35)
  const [first,second]=group.children
  const standing=first.position.clone()
  const rest=second.position.clone()
  assert.ok(standing.x>9 && rest.x>9)
  pose(46)
  assert.ok(first.position.y>standing.y && second.position.equals(rest))
  pose(53)
  assert.ok(first.position.x>10.3 && second.position.y>rest.y)
  scene.updateMatrixWorld(true)
  const beak=first.getObjectByName('Egret head')
  assert.ok(beak && new THREE.Vector3(1,0,0).transformDirection(beak.matrixWorld).y>-.25,
    'The bill should stay near level after takeoff')
  const wing=first.getObjectByName('Wings')
  const deployed=wing.geometry.attributes.position.array.slice()
  const initial=first.position.clone()
  pose(54)
  assert.notDeepEqual(wing.geometry.attributes.position.array,deployed)
  pose(53)
  assert.deepEqual(wing.geometry.attributes.position.array,deployed)
  assert.deepEqual(first.position,initial)
  for(let z=40;z<70;z+=.25){
    pose(z)
    for(const bird of group.children){
      const box=new THREE.Box3().setFromObject(bird,true)
      assert.ok(box.min.x>8.4,'A bird cut in front of the racers')
      if(box.max.x>10.2&&box.min.x<10.4)assert.ok(box.min.y>1.28,'Wing passed through the fence')
    }
  }
  pose(240)
  assert.ok(!group.visible)
  pose(35)
  assert.ok(first.position.equals(standing) && second.position.equals(rest))
})

test('the crown follows a downward water crossing, stays planted and clears on restart',async()=>{
  const {sprayMesh}=await import('../realism/source/spray.mjs')
  const {water}=shore()
  const u=water.material.uniforms
  const set=Array.from({length:10},()=>[.6,0,.7,1])
  const {mesh,draw}=sprayMesh({Red:set,Indigo:set},u.normalSampler.value,u)
  const frame=(t,y)=>{
    u.soles.value.forEach(v=>v.set(.7,.35,0,0))
    u.soles.value[0].set(.72,y,-2+t*4,1)
    draw(t,team(0,11*t))
  }
  frame(0,.23)
  frame(.01,.091)
  const strength=mesh.material[0].uniforms.filmStrength.value
  assert.ok(strength.every(v=>v===0))
  frame(.02,.051)
  assert.equal(strength.filter(v=>v>0).length,1)
  const k=strength.findIndex(v=>v>0)*588
  const pos=mesh.geometry.attributes.position
  const origin=()=>pos.getZ(k)+11*.02-2.08
  assert.ok(Math.abs(origin()+1.94)<.002)
  assert.ok(Math.abs(pos.getX(k)-.72)<.002)
  frame(.03,.041)
  assert.ok(Math.abs(origin()+.11+1.94)<.002)
  let landed=false
  for(let i=4;i<105;i++){
    frame(i/100,.16)
    if(u.landings.value.some(v=>v.w>0))landed=true
  }
  assert.ok(landed,'Missing secondary ripples')
  frame(0,.25)
  assert.ok(u.landings.value.every(v=>!v.w))
})

// Check the crop beyond the irrigation ditch in metre-wide strips on both banks.
function coverage(group,inner,outer){
  const banks=[new Set(),new Set()]
  for(const patch of group.children){
    const matrix=patch.instanceMatrix.array
    for(let i=0;i<patch.count;i++){
      const x=matrix[16*i+12]-3.2,z=matrix[16*i+14]
      if(Math.abs(x)<inner || Math.abs(x)>outer || z<0 || z>=finishLine)continue
      banks[Number(x>0)].add(Math.floor(z))
    }
  }
  return banks.map(bank=>bank.size)
}

for(const compact of [false,true])test('rice covers both sides through the finish, compact='+compact,()=>{
  const {scene}=shore()
  const move=rice(scene,compact)
  move(29,finishLine)
  const full=[finishLine,finishLine]
  assert.deepEqual(coverage(scene.getObjectByName('Rice'),15.35,16.2),full,'Missing planted rows')
  const middle=scene.getObjectByName('Middle rice')
  assert.deepEqual(coverage(middle,21,30),full,'Middle plots end before the finish')
  assert.ok(middle.children.some(p=>p.visible && p.boundingBox.max.z>finishLine))
})

test('middle rice overlaps the planted edge and tapers into the distant field',()=>{
  for(const compact of [false,true]){
    const {scene,bank}=shore()
    const update=rice(scene,compact)
    eveningLight(scene,true,compact)
    update(15,180)
    const patches=scene.getObjectByName('Middle rice')?.children.filter(p=>p.visible)
    const total=patches.reduce((n,p)=>n+p.count,0)
    assert.ok(total>0 && total<=6*64*(compact?42:53),'Bound the active middle distance')
    const patch=patches.find(p=>Math.abs(p.boundingSphere.center.z-180)<20)
    assert.ok(patch.isInstancedMesh && patch.geometry.attributes.position.count/3<=8)
    const fan=patch.material.map
    assert.ok(fan?.generateMipmaps && fan.minFilter===THREE.LinearMipmapLinearFilter)
    assert.ok(patch.material.alphaTest>0 && patch.geometry.attributes.uv)
    const {data}=fan.image
    for(let i=0;i<data.length;i+=4){
      if(!data[i+3])assert.ok(data[i+1]>0,'Transparent texels darken the rice in smaller mip levels')
    }
    assert.ok(patches.every(p=>p.material.map===fan),'Share the same filtered blades across all plots')
    const wind=compile(patch.material).uniforms.breeze
    assert.equal(wind,compile(scene.getObjectByName('Rice').children[0].material).uniforms.breeze)
    const rows=Array.from({length:patch.count},(_,i)=>patch.instanceMatrix.array.subarray(16*i,16*i+16))
    const near=rows.filter(m=>Math.abs(m[12]-3.2)<21)
    const far=rows.filter(m=>Math.abs(m[12]-3.2)>38)
    assert.ok(near.length && far.length && rows.every(m=>Math.abs(m[12]-3.2)>16))
    const height=a=>a.reduce((sum,m)=>sum+m[5],0)/a.length
    assert.ok(height(near)>1.6*height(far))
    // Adjacent hills of rice should meet above the lowland surface.
    const tips=patch.geometry.attributes.position
    const reach=Math.max(...Array.from({length:tips.count},(_,i)=>Math.hypot(tips.getX(i),tips.getZ(i))))
    assert.ok(2*reach>.78,'Tufts cannot span the distance between rows')
    const shader=compile(bank.FarRice.material)
    assert.match(shader.fragmentShader,/fwidth\(rows\)/)
    assert.match(shader.fragmentShader,/fieldDistance/)
    assert.match(shader.fragmentShader,/planted/,'Far parcel boundaries show through the planted rows')
    const version=patch.instanceMatrix.version
    update(16,190)
    assert.equal(patch.instanceMatrix.version,version,'The crops must stay in place')
  }
})

test('runner impressions stay on the clay in both lanes and stop at a fall',()=>{
  const {water}=shore()
  const marks={Red:[],Indigo:[]}
  for(const key of Object.keys(marks))marks[key]=Array.from({length:10},(_,i)=>[-.5,2.53,i===8?.5:0,.68])
  const frame=(distance,fall=-1)=>{
    const red=team(0,distance)
    red.fall=fall
    disturb(water,[red,team(1,distance)],distance/11,marks)
  }
  frame(19)
  const steps=water.material.uniforms.stepTrail.value
  assert.equal(steps.length,4)
  const before=steps.map(p=>p.clone())
  assert.equal(steps[0].x,-.5)
  assert.equal(steps[2].x,5.9)
  assert.ok(Math.abs(steps[0].y-steps[1].y-4.21/2)<1e-6)
  frame(20)
  assert.ok(steps.every((p,i)=>Math.abs(p.y-before[i].y)<1e-6 && p.z>before[i].z))
  frame(21,.24)
  assert.ok(steps[0].w===0 && steps[2].w>0)
  frame(0)
  assert.equal(water.material.uniforms.churn.value.x,0)
  frame(19)
  assert.deepEqual(steps,before)
  assert.match(water.material.fragmentShader,/impression/)
})

test('the second spray sheet waits for the foot to pull clear of the water',async()=>{
  const {sprayMesh}=await import('../realism/source/spray.mjs')
  const {water}=shore(),u=water.material.uniforms
  const marks=Array.from({length:10},()=>[.6,0,.7,1])
  const {mesh,draw}=sprayMesh({Red:marks,Indigo:marks},u.normalSampler.value,u)
  const sheet=mesh.geometry.attributes.position
  const tip=294+6*42+20
  function step(t,y){
    u.soles.value.forEach(v=>v.set(.7,.35,0,0))
    u.soles.value[0].set(.72,y,-1,1)
    draw(t,team(0,11*t))
    return sheet.getY(tip)
  }
  step(0,.13)
  step(.016,.054)
  assert.equal(step(.093,.031),0,'Spray started before the hoof lifted')
  assert.ok(step(.118,.108)>.085,'No resistance on extraction')
  const z=sheet.getZ(tip)+11*.118
  step(.184,.32)
  assert.ok(sheet.getZ(tip)+11*.184<z-.04,'Push-off should throw clay backward')
})

test('a slow plant can still throw a fresh sheet of mud on release',async()=>{
  const {sprayMesh}=await import('../realism/source/spray.mjs')
  const {water}=shore(),uniforms=water.material.uniforms
  const marks=Array.from({length:10},()=>[.6,0,.7,1])
  const {mesh,draw}=sprayMesh({Red:marks,Indigo:marks},uniforms.normalSampler.value,uniforms,true)
  const frame=(t,y)=>{
    uniforms.soles.value.forEach(v=>v.set(.7,.35,0,0))
    uniforms.soles.value[2].set(.72,y,-1,1)
    draw(t,{...team(0,4*t),speed:4,resistance:.75})
  }
  frame(0,.12)
  frame(.02,.053)
  frame(.19,.035)
  frame(.26,.031)
  frame(.29,.12)
  frame(.36,.32)
  const jet=mesh.material[0].uniforms
  assert.ok(jet.releaseStrength?.value[2]>.88)
  assert.ok(jet.filmStrength.value[2]<.4)
})

test('fine spray reaches the flank at a sprint and settles lower at a jog',async()=>{
  const {sprayMesh}=await import('../realism/source/spray.mjs')
  const marks=Array.from({length:10},(_,i)=>[.7,-1,i/10,1])
  const {draw,mesh}=sprayMesh({Red:marks,Indigo:marks},new THREE.Texture())
  const mist=mesh.getObjectByName('Fine spray')
  const plume=speed=>{
    draw(2,{...team(0,2*speed),speed})
    const heights=Array.from({length:mist.count},(_,i)=>mist.instanceMatrix.array[i*16+13])
    assert.ok(heights.every(y=>y>.07 && y<2),'Mist escaped the impact zone')
    return heights.filter(y=>y>.8).length
  }
  assert.ok(plume(11)>20,'Missing suspended spray around the flank')
  assert.equal(plume(5),0)
})

test('distant plots use a coarser mesh while keeping two metre detail beside the banks',()=>{
  const {scene}=shore()
  rice(scene)
  const field=scene.getObjectByName('Lowland rice').geometry
  assert.ok(field.index.count/3<90000)
  const x=[...new Set(Array.from(field.attributes.position.array).filter((_,i)=>i%3===0))]
  assert.ok(x[0]<-226 && x.at(-1)>233)
  assert.ok(x.every((v,i)=>Math.abs(v)>35 || v-x[i-1]<2.01))
})

test('resuming after a seek preserves the previous airborne sheet on the next plant',async()=>{
  const {sprayMesh}=await import('../realism/source/spray.mjs')
  const {water}=shore(),u=water.material.uniforms
  const marks=Array.from({length:10},()=>[.7,0,.3,1])
  const {mesh,draw}=sprayMesh({Red:marks,Indigo:marks},u.normalSampler.value,u)
  const strengths=mesh.material[0].uniforms.releaseStrength.value
  const distance=4.21*1.25
  u.soles.value.forEach(v=>v.set(.7,.11,0,0))
  draw(.5,team(0,distance))
  assert.ok(strengths[0]>.25)
  u.soles.value[0].y=.05
  draw(.517,team(0,distance+.187))
  assert.ok(strengths[0]>.2,'An unrelated live contact erased a replayed splash')
})

test('the spray uses filtered noise and the same changing sunlight as the water',async()=>{
  const {sprayMesh}=await import('../realism/source/spray.mjs')
  const {water}=shore(),u=water.material.uniforms
  const marks=Array.from({length:10},()=>[.7,0,.3,1])
  const {mesh}=sprayMesh({Red:marks,Indigo:marks},u.normalSampler.value,u)
  const mist=mesh.getObjectByName('Fine spray').material.uniforms
  assert.equal(mist.sunAxis,u.sunDirection)
  assert.equal(mist.chop.value.generateMipmaps,true)
  assert.equal(mist.chop.value.minFilter,THREE.LinearMipmapLinearFilter)
  assert.equal(mesh.material[0].uniforms.fine.value,mist.chop.value)
})

test('high frequency water highlights fade before ripples shrink below a pixel',()=>{
  const {water,bank,scene}=shore()
  eveningLight(scene,true,true)
  assert.match(water.material.fragmentShader,/fwidth\(p\)/,'Unfiltered reflected sky at grazing angles')
  assert.match(water.material.fragmentShader,/windRipple/,'The distant surface lost every ripple')
  assert.match(compile(bank.Leather.material).fragmentShader,/fwidth\(point\)/,'Unfiltered wind ripples in the canals')
})
