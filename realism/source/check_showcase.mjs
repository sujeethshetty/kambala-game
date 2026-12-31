import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3, Box3, Matrix4, Raycaster, ACESFilmicToneMapping, PCFShadowMap, ShaderLib} from 'three'
import {photography} from './photography.mjs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {advanceHeat,cane,drive,startHeat,finishLine,topSpeed,newRace,raceInput,advanceRace} from './heat.mjs'
import {session} from './controls.mjs'
import {raceFrame} from './online.mjs'
import {createShow, length, raceTime, cameraNames} from './show.mjs'

async function load(file) {
  const data=await readFile(new URL('../assets/'+file,import.meta.url))
  if(file.endsWith('json'))return JSON.parse(data.toString('utf8'))
  const bytes=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
  if(!file.endsWith('.glb'))return bytes
  return new GLTFLoader().parseAsync(bytes,'')
}

function distance(t) {
  const duration=Math.max(0,t-.55)
  const u=Math.min(1,duration/1.1)
  return (finishLine+6)*(Math.max(0,duration-1.1)+1.1*(u**3-.5*u**4))/(raceTime-1.1)
}

function verifyShot(show,t,aspect,name) {
  const {scene,camera}=show.update(t,aspect,name)
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  assert.ok(camera.position.y>.1 && camera.position.length()<finishLine+19)
  assert.ok(camera.projectionMatrix.elements.every(Number.isFinite))
  const award=t>=raceTime
  const rig=scene.getObjectByName(award?'Winner':'Red_lead')
  const point=new Vector3()
  rig.getWorldPosition(point)
  if(!award) assert.ok(Math.abs(point.z-(distance(t)-2.08))<.001,'Travel drift')
  point.y+=1.04
  point.project(camera)
  if(name==='Auto' && !award && t/raceTime>.49 && t/raceTime<.8)return
  if(name==='Runner'||name==='Hooves')return
  assert.ok(point.z<1 && Math.abs(point.x)<1.04 && Math.abs(point.y)<1.04,JSON.stringify({t,aspect,name,point}))
}

const show=await createShow(load)
function live(heat,after=0,angle='Auto') {
  const {scene,camera}=show.game(heat,after,16/9,angle)
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  return {scene,camera}
}

function onScreen(point,camera) {
  const p=point.project(camera)
  assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1 && Math.abs(p.z)<1,JSON.stringify(p))
}

function clearNearBank(camera) {
  const rail=new Vector3(-3.03,1.35,camera.position.z)
  assert.ok(rail.project(camera).z< -1,'Near-side audience blocks the camera')
}

// Sample the actual casting and wick tips. The old bank positions still exist
// in the GLB buffers even though their triangles are no longer drawn.
function lampProfile(scene,station){
  const samples=[],matrix=new Matrix4(),origin=new Vector3()
  for(const name of ['Turned brass lamps','Oil flames']){
    const mesh=scene.getObjectByName(name)
    const pos=mesh.geometry.attributes.position
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix)
      origin.setFromMatrixPosition(matrix)
      if(origin.x>0 || Math.abs(origin.z-station)>.32)continue
      for(let j=0;j<pos.count;j++)samples.push(new Vector3().fromBufferAttribute(pos,j).applyMatrix4(matrix))
    }
  }
  return samples
}

function testForeground() {
  const state=startHeat('blue')
  drive(state,true)
  advanceHeat(state,7.45)
  const lamps=lampProfile(live(state).scene,61)
  assert.ok(lamps.length>500,'Missing near-bank lamp')
  for(const view of ['Auto','Trackside','Runner']){
    const camera=live(state,0,view).camera
    checkLamp(lamps,camera,view)
  }
}

function checkLamp(points,camera,view) {
  const point=new Vector3()
  for(let i=0;i<=96;i++){
    const z=56.2+i*.1
    for(const lamp of points){
      point.copy(lamp)
      point.z+=camera.position.z-z
      point.project(camera)
      const visible=Math.abs(point.x)<=1 && Math.abs(point.y)<=1 && point.z>=-1 && point.z<=1
      assert.ok(!visible,view+' sliced a near-bank lamp at station '+z.toFixed(1))
    }
  }
}

function testCane() {
  const game=startHeat()
  drive(game,true)
  advanceHeat(game,2)
  const model=live(game).scene.getObjectByName('Red_runner')
  assert.ok(model.getObjectByName('Cane').getWorldPosition(new Vector3()).y<1.15)
  cane(game)
  for(let i=0;i<65;i++) {
    advanceHeat(game,2+.01*i)
    const {scene,camera}=live(game)
    const lead=scene.getObjectByName('Red_lead')
    assert.ok(Math.abs(lead.getWorldPosition(new Vector3()).z-game.red.x+2.08)<.001)
    const point=model.getObjectByName('Cane4').localToWorld(new Vector3(0,.222,0))
    onScreen(point.clone(),camera)
    clearNearBank(camera)
    const close=live(game,0,'Runner').camera
    clearNearBank(close)
    onScreen(point,close)
    if(i===18)assert.ok(model.getObjectByName('Cane').getWorldPosition(new Vector3()).y>1.6)
  }
}

function testRoundFinish(team,round) {
  const g=startHeat(team,round)
  drive(g,true)
  for(let i=0;i<30;i++){
    advanceHeat(g,1.07*i)
    cane(g)
  }
  assert.equal(g.status,'won')
  const end=live(g,3.35).scene
  assert.ok(!end.getObjectByName('Winner') && end.getObjectByName('Red_lead'),'Cup before the final')
}

function animalSize(scene,name) {
  const animal=scene.getObjectByName(name)
  const body=animal.children.find(o=>o.name.endsWith('_skin'))
  const part=kind=>body.children.find(o=>o.material?.name===kind)
  const bounds=kind=>new Box3().setFromBufferAttribute(part(kind).geometry.attributes.position).getSize(new Vector3())
  const p=part('Buffalo').geometry.attributes.position
  let lo=Infinity,hi=-Infinity
  for(let i=0;i<p.count;i++){
    if(Math.abs(p.getZ(i))>.2 || p.getY(i)<.95 || p.getY(i)>1.25)continue
    lo=Math.min(lo,p.getX(i))
    hi=Math.max(hi,p.getX(i))
  }
  return {body:hi-lo,horn:bounds('Horn').z,hoof:bounds('Hoof wall').toArray()}
}

function testRivals(team) {
  const actor=team==='red'?'Red':'Indigo'
  const rival=team==='red'?'Indigo':'Red'
  const pose=round=>{
    const game=startHeat(team,round)
    const {scene}=show.start(game,0,16/9)
    return [actor+'_lead',rival+'_lead',rival+'_mate'].map(name=>animalSize(scene,name))
  }
  const [a,b,c]=[1,2,3].map(pose)
  assert.deepEqual(a[0],c[0],'Player pair changed strength')
  for(const idx of [1,2]){
    assert.ok(a[idx].body<b[idx].body && b[idx].body<c[idx].body,'Rival has no build variation')
    assert.ok(a[idx].horn+.08<b[idx].horn && b[idx].horn+.08<c[idx].horn,'Rival has no horn variation')
    assert.deepEqual(a[idx].hoof,c[idx].hoof,'Hooves moved off the ground')
  }
  assert.deepEqual(a,pose(1),'Model changes accumulated on retry')
  const lobby=show.start(startHeat(),null,16/9).scene
  assert.deepEqual(animalSize(lobby,rival+'_lead'),c[1],'Team selection retained a weaker pair')
}

function testFinish() {
  const slow=startHeat(),fast=startHeat('red',3)
  advanceHeat(slow,45)
  assert.equal(slow.status,'lost')
  assert.ok(live(slow,2).scene.getObjectByName('Red_runner'))
  drive(fast,true)
  for(let i=0;i<32;i++) {
    advanceHeat(fast,i*1.06)
    cane(fast)
  }
  assert.equal(fast.status,'won')
  assert.ok(live(fast,.2).scene.getObjectByName('Red_lead'))
  const trophy=live(fast,4).scene
  assert.ok(trophy.getObjectByName('Winner')&&trophy.getObjectByName('EmeraldDance'))
}

function testFall() {
  const game=startHeat()
  for(const time of [0,.7,1.4,2.1]){
    advanceHeat(game,time)
    cane(game)
  }
  advanceHeat(game,2.5)
  assert.equal(game.status,'disqualified')
  const approach=live({...game,status:'racing'}).camera.clone()
  const {scene}=live(game)
  const runner=scene.getObjectByName('Red_runner')
  const splash=scene.getObjectByName('Fall spray')
  assert.ok(splash && !splash.visible)
  assert.ok(splash.material.opacity<=.62,'Opaque mud on impact')
  assert.equal(splash.geometry.index?.count,6,'Use the round, directional beads for the landing')
  const impact=scene.getObjectByName('Flooded lanes').material.uniforms.impact
  assert.ok(impact && impact.value.z<0,'Water does not track the landing')
  for(let i=0;i<=32;i++){
    const {camera}=live(game,i/60)
    const step=camera.position.distanceTo(approach.position)
    assert.ok(step<(i===0?.001:.38),'Auto camera jumped '+step+' metres on the kick')
    assert.ok(camera.quaternion.angleTo(approach.quaternion)<.055)
    clearNearBank(camera)
    approach.copy(camera)
  }
  assert.ok(!scene.children.some(o=>o.geometry?.type==='TorusGeometry'),'Geometric ring on the water')
  for(let i=0;i<55;i++){
    const t=.04*i
    const {camera}=live(game,t)
    clearNearBank(camera)
    onScreen(runner.getObjectByName('Head_2').getWorldPosition(new Vector3()),camera)
    if(i!==28)continue
    const hips=runner.getObjectByName('Hips').getWorldPosition(new Vector3())
    const hit=impact.value
    assert.ok(splash.visible && splash.count>100,'Missing impact spray')
    const colours=Array.from({length:splash.count},(_,j)=>splash.instanceColor.getX(j))
    assert.ok(Math.max(...colours)>.8 && Math.min(...colours)<.12,'Landing needs bright water and dark clay')
    assert.ok(Math.abs(hit.z-.23)<.001,'Impact clock is out of sync')
    assert.ok(Math.hypot(hit.x-hips.x,hit.y-hips.z)<.13,'Impact misses the runner')
    assert.ok(Math.hypot(hit.x-splash.position.x,hit.y-splash.position.z)<.001,'Spray missed the wake')
  }
  const rest=runner.getWorldPosition(new Vector3())
  live(game,2.45)
  assert.ok(rest.distanceTo(runner.getWorldPosition(new Vector3()))<.002,'Rider drift after impact')
  assert.ok(!splash.visible)
  assert.ok(live(startHeat()).scene.getObjectByName('Red_runner').getObjectByName('Head_2').getWorldPosition(new Vector3()).y>1.2)
  assert.ok(impact.value.z<0,'Old impact at restart')
}

function teamPose(game,colour){
  const {scene}=live(game,0,'Chase')
  const name=colour==='red'?'Red':'Indigo'
  const team=scene.getObjectByName(name+'_runner').parent
  const joints=['Hips','Head_2','Loop','Lead8','Cane4','Beam']
  const pose=joints.map(key=>team.getObjectByName(key).getWorldPosition(new Vector3()).sub(team.position))
  const soles=scene.getObjectByName('Flooded lanes').material.uniforms.soles.value
  const offset=game.team===colour?0:10
  for(const v of soles.slice(offset,offset+10))pose.push(new Vector3(v.x,v.y,v.z).sub(team.position))
  return pose
}

function testFriendStrides(){
  const heat=newRace()
  raceInput(heat,'blue','drive')
  advanceRace(heat,1.4)
  raceInput(heat,'red','strike')
  const state={heat,start:1000,score:{red:0,blue:0},ready:{}}
  const original=structuredClone(state)
  for(const now of [2630,2840,3250]){
    const a=session(),b=session()
    raceFrame(a,state,'red',now)
    raceFrame(b,state,'blue',now)
    for(const colour of ['red','blue']){
      const first=teamPose(a.game,colour),second=teamPose(b.game,colour)
      assert.ok(first.every((p,i)=>p.distanceTo(second[i])<.0001),colour+' stride changed with the viewer')
    }
  }
  assert.deepEqual(state,original,'Rendering changed the online heat')
}

function testLaneSpeed(game){
  for(const colour of ['red','blue']){
    const other=colour==='blue'?'red':'blue'
    const slow=teamPose(game,colour),peer=teamPose(game,other)
    const fast={...game,[colour]:{...game[colour],speed:topSpeed}}
    const loaded=teamPose(fast,colour)
    assert.ok(slow[0].z-loaded[0].z>.04,colour+' runner ignored its own speed')
    assert.ok(slow.slice(6,14).every((p,i)=>p.distanceTo(loaded[i+6])<.0001),'Hooves slipped at the same distance')
    assert.deepEqual(teamPose(fast,other),peer,'One team’s speed affected the other')
  }
}

function testFriendFall() {
  const heat=newRace()
  for(const time of [0,.7,1.4,2.1]){
    advanceRace(heat,time)
    raceInput(heat,'blue','strike')
  }
  advanceRace(heat,3)
  const state={start:1000,score:{red:2,blue:0},heat,ready:{}}
  const s=session()
  for(const team of ['red','blue']){
    raceFrame(s,state,team,1000+heat.time*1000+1120)
    const {scene,camera,angle}=show.game(s.game,s.after,16/9)
    camera.updateMatrixWorld()
    assert.equal(angle,'Fall','Show the disqualification on both screens')
    const runner=scene.getObjectByName('Indigo_runner')
    const hip=runner.getObjectByName('Hips').getWorldPosition(new Vector3())
    const hit=scene.getObjectByName('Flooded lanes').material.uniforms.impact.value
    assert.ok(Math.hypot(hit.x-hip.x,hit.y-hip.z)<.13 && scene.getObjectByName('Fall spray').visible)
    onScreen(hip,camera)
    assert.equal(show.game(s.game,4,16/9).angle,team==='red'?'Trophy':'Fall')
  }
}

function testStartLamp(team,aspect) {
  const state=startHeat(team)
  const {scene}=show.start(state,0,aspect)
  scene.updateMatrixWorld(true)
  const lamp=lampProfile(scene,-3.15)
  assert.ok(lamp.length>1200,'Keep the brass lamp and both tiers of wicks')
  const p=new Vector3()
  for(let frame=64;frame<=180;frame++){
    const camera=show.start(state,frame/60,aspect).camera
    camera.updateMatrixWorld(true)
    for(const point of lamp){
      p.copy(point).project(camera)
      const outside=Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1.005
      const overhead=camera.near<.14 && p.z>.80 && point.distanceTo(camera.position)>1.6
      assert.ok(outside || overhead,'Lamp clipped during the turn at '+frame/60)
    }
  }
}

function testCountdown() {
  const state=startHeat('blue')
  const {scene,camera}=show.start(state,null,16/9)
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  const red=scene.getObjectByName('Red_lead'),blue=scene.getObjectByName('Indigo_lead')
  onScreen(red.getWorldPosition(new Vector3()).setY(1),camera)
  onScreen(blue.getWorldPosition(new Vector3()).setY(1),camera)
  assert.ok(red.getWorldPosition(new Vector3()).x<blue.getWorldPosition(new Vector3()).x)
  const begin=show.start(state,0,16/9).camera.position.clone()
  const grid=show.start(state,2.99,16/9)
  grid.scene.updateMatrixWorld(true)
  assert.ok(begin.distanceTo(grid.camera.position)>1,'Countdown camera does not move')
  assert.ok(Math.abs(blue.getWorldPosition(new Vector3()).x+.886)<.01)
  assert.ok(Math.abs(blue.getWorldPosition(new Vector3()).z+2.08)<.01)
  assert.ok(!scene.getObjectByName('Spray 0').visible)
}

function testOrbit(team,willWin) {
  const g=startHeat(team,3)
  if(willWin)drive(g,true)
  for(let i=0;i<32;i++){
    advanceHeat(g,i*1.06)
    if(willWin)cane(g)
  }
  assert.equal(g.status,willWin?'won':'lost')
  const prefix=g.winner==='red'?'Red':'Indigo'
  const before=live({...g,status:'racing',winner:null}).camera.clone()
  const {scene,camera}=live(g,0)
  if(willWin) {
    assert.ok(before.position.distanceTo(camera.position)<.001,'Jump across the track at the finish')
    assert.ok(before.quaternion.angleTo(camera.quaternion)<.001)
    assert.equal(before.fov,camera.fov)
  }
  const rig=scene.getObjectByName(prefix+'_lead')
  const joint=rig.getObjectByName('RearR')
  const hoof=joint.matrixWorld.clone()
  const origin=camera.position.clone()
  const spray=scene.getObjectByName('Spray 0')
  const splats=spray.geometry.attributes.position.array.slice(0,150)
  for(let i=1;i<=24;i++) {
    const shot=live(g,i/10,'Hooves')
    assert.equal(shot.scene,scene)
    assert.ok(hoof.equals(joint.matrixWorld),'Animal moved during the freeze')
    assert.deepEqual(spray.geometry.attributes.position.array.slice(0,150),splats)
    onScreen(rig.getWorldPosition(new Vector3()).setY(1.25),camera)
    onScreen(scene.getObjectByName(prefix+'_mate').getWorldPosition(new Vector3()).setY(1.25),camera)
  }
  assert.ok(camera.position.distanceTo(origin)>5,'No orbit')
  assert.ok(live(g,3).scene.getObjectByName(prefix+'_lead').getWorldPosition(new Vector3()).z>finishLine-2)
  const end=live(g,6).scene
  if(willWin) {
    assert.ok(end.getObjectByName('Winner') && end.getObjectByName('CrimsonDance'))
    assert.ok(end.getObjectByName(team+' champion')?.visible,'Wrong winner on stage')
    assert.ok(!end.getObjectByName(g.opponent+' champion')?.visible)
  } else assert.ok(!end.getObjectByName('Winner'),'Loss went to the stage')
}

function testBlue() {
  const g=startHeat('blue')
  advanceHeat(g,1)
  for(const time of [1,1.7,2.4,3.1]){
    advanceHeat(g,time)
    cane(g)
  }
  advanceHeat(g,3.29)
  const {scene}=live(g)
  const runner=scene.getObjectByName('Indigo_runner')
  assert.ok(runner.getObjectByName('Cane').getWorldPosition(new Vector3()).y>1.56)
  assert.ok(scene.getObjectByName('Red_runner').getWorldPosition(new Vector3()).x>5)
  advanceHeat(g,3.5)
  live(g,1.05)
  assert.ok(runner.getObjectByName('Hips').getWorldPosition(new Vector3()).y<.3)
  assert.ok(scene.getObjectByName('Red_runner').getObjectByName('Hips').getWorldPosition(new Vector3()).y>.65)
  assert.ok(scene.getObjectByName('Fall spray').visible)
}

function testSupporters() {
  const state=startHeat('blue')
  const {scene}=live(state,0,'Chase')
  assert.ok(scene.getObjectByName('Raised banks')?.geometry.index.count>300,'No raised viewing banks')
  assert.ok(scene.getObjectByName('Festival awnings')?.children.length>4,'No shade over the crowd')
  const people=scene.getObjectByName('Spectators').children
  const near=people.filter(group=>group.layers.isEnabled(0))
  assert.ok(near.length>=18,'Avoid synchronized cheering')
  const places=people.flatMap(batch=>Array.from({length:batch.count},(_,i)=>{
    const values=batch.instanceMatrix.array
    return {x:values[i*16+12],z:values[i*16+14],rise:values[i*16+13],size:values[i*16+5]}
  }))
  assert.ok(places.some(p=>p.rise>.41 && Math.abs(p.x-3.2)>8.6),'No spectators up on the bank')
  assert.ok(Math.max(...places.map(p=>p.size))-Math.min(...places.map(p=>p.size))>.20,'Same height')
  const row=places.filter(p=>p.x>10 && p.x<11.12).sort((a,b)=>a.z-b.z)
  const gaps=row.slice(1).map((p,i)=>p.z-row[i].z)
  assert.ok(gaps.some(g=>g<.953) && gaps.some(g=>g>1.29),'Spectators evenly spaced')
  const snapshot=()=>people.map(o=>o.instanceMatrix.array.slice(0,16*o.count))
  const rest=snapshot()
  const shader={vertexShader:'#include <begin_vertex>\\n#include <color_vertex>',fragmentShader:'',uniforms:{}}
  near[0].material.onBeforeCompile(shader)
  const reaction=shader.uniforms.passingTeam
  assert.ok(reaction && shader.vertexShader.includes('watchAngle'),'Spectators do not track the pair')
  const initial=reaction.value.y
  advanceHeat(state,5.13)
  live(state)
  assert.ok(reaction.value.y>initial+25,'Crowd gaze lagging behind')
  live(startHeat('blue'),0,'Chase')
  assert.equal(reaction.value.y,initial)
  assert.deepEqual(snapshot(),rest,'Crowd changes after returning to the start')
}

function testCrowdUpdates() {
  const frame=show.update(4.7,16/9,'Chase')
  const groups=frame.scene.getObjectByName('Spectators').children
  const active=new Set(groups.filter(m=>m.visible).map(m=>m.geometry.attributes.position))
  const meshes=groups.filter(m=>m.layers.isEnabled(0) && active.has(m.geometry.attributes.position)).map(m=>m.geometry)
  assert.ok(meshes.length>=6)
  for(const geometry of meshes){
    const reference=geometry.clone()
    reference.computeVertexNormals()
    assert.deepEqual(geometry.attributes.normal.array,reference.attributes.normal.array,'Changed crowd lighting')
    reference.dispose()
  }
  const versions=()=>meshes.map(g=>[g.attributes.position.version,g.attributes.normal.version])
  const before=versions()
  show.update(4.7,16/9,'Chase')
  assert.deepEqual(versions(),before,'Re-uploaded an unchanged cheering pose')
  show.update(4.75,16/9,'Chase')
  assert.notDeepEqual(versions(),before,'Stale crowd animation')
}

function testCourse() {
  const field=live(startHeat()).scene
  const end=field.getObjectByName('Finish_bank')
  assert.ok(end,'Original field is too short for the extended heat')
  assert.ok(new Box3().setFromObject(end).max.z>finishLine+10)
  const spans=['Start_bank','Middle_bank','Return_bank','Final_bank','Finish_bank']
  const bounds=spans.map(name=>new Box3().setFromObject(field.getObjectByName(name)))
  for(let i=1;i<bounds.length;i++) {
    assert.ok(Math.abs(bounds[i].min.z-bounds[i-1].max.z)<.001,'Gap between sections')
  }
  const banks=spans.map(name=>field.getObjectByName(name))
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,2.2)
  for(const edge of [0,41.68,121.68,201.68,281.68,finishLine,finishLine+9]) {
    for(const dx of [-.03,.03]) {
      ray.ray.origin.set(dx>0?6.4:0,2,edge+dx)
      const hit=ray.intersectObjects(banks)[0]
      assert.ok(hit && hit.point.y>-.035 && hit.point.y<.071,'Check mud under the water at '+edge)
    }
  }
  const lanes=field.getObjectByName('Flooded lanes')
  const bed=new Box3().setFromObject(lanes)
  assert.ok(bed.min.z< -7 && bed.max.z>finishLine+10)
  const g=startHeat()
  for(const t of [2,10,15,20,25,29]) {
    advanceHeat(g,t)
    const {scene,camera}=live(g)
    const fans=scene.getObjectByName('Spectators').children
    assert.ok(fans.every(o=>o.material.name==='Spectator' && o.material.normalMap),'Missing woven crowd clothing')
    assert.ok(fans.reduce((sum,o)=>sum+o.count,0)>25,'Empty stands')
    const reflected=fans.filter(o=>o.layers.isEnabled(0))
    assert.ok(fans.filter(o=>!o.layers.isEnabled(0)).every(o=>!o.castShadow))
    assert.ok(reflected.some(o=>o.count>0) && reflected.length<fans.length,'No distance limit on reflections')
    const focus=g.red.x-2.08
    const distances=reflected.flatMap(o=>Array.from({length:o.count},(_,i)=>Math.abs(o.instanceMatrix.array[16*i+14]-focus)))
    assert.ok(distances.every(x=>x<11),'Distant spectators still drawing in reflections')
    assert.ok(fans.every(o=>o.layers.test(camera.layers)),'Missing spectators')
    assert.ok(scene.getObjectByName('Spray 0').visible)
  }
}

function closure(scene,name) {
  const group=scene.getObjectByName(name+'_upper_lids')
  assert.ok(group,'Missing eyelids on '+name)
  const layer=group.children.find(o=>o.isSkinnedMesh)
  return layer.morphTargetInfluences[layer.morphTargetDictionary.Blink]
}

function testBlinking() {
  const actors=['Red_lead','Red_mate','Indigo_lead','Indigo_mate','Red_runner','Indigo_runner']
  const g=startHeat()
  const first=new Map()
  for(let i=0;i<=118;i++) {
    const {scene}=show.start(g,null,16/9,i/30)
    for(const name of actors) {
      if(closure(scene,name)>.96 && !first.has(name))first.set(name,i)
    }
  }
  assert.equal(first.size,6)
  assert.equal(new Set(first.values()).size,6,'All actors blinked together')
  const f=first.get('Red_lead')/30
  assert.ok(closure(show.start(g,null,16/9,f+.26).scene,'Red_lead')<.01)
  assert.ok(closure(show.start(g,null,16/9,f).scene,'Red_lead')>.96)
  const stage=new Set()
  for(let i=0;i<120;i++) {
    const scene=show.update(raceTime+i/30,16/9).scene
    for(const name of ['Winner','CrimsonDance','EmeraldDance']){
      if(closure(scene,name)>.96)stage.add(name)
    }
  }
  assert.equal(stage.size,3,'Missing blink on stage')
}

function testJaw() {
  for(const team of ['red','blue']){
    const g=startHeat(team)
    const rig=live(g).scene.getObjectByName((team==='blue'?'Indigo':'Red')+'_runner')
    const jaw=rig.getObjectByName('Jaw')
    assert.ok(jaw?.isBone,'Missing jaw')
    const rest=jaw.quaternion.clone()
    drive(g,true)
    advanceHeat(g,2.41)
    live(g)
    assert.ok(jaw.quaternion.angleTo(rest)>.015,'Mouth stays still at speed')
    cane(g)
    advanceHeat(g,2.691)
    live(g)
    const open=jaw.quaternion.clone()
    assert.ok(open.angleTo(rest)>.106 && open.angleTo(rest)<.27,'Unnatural opening during effort')
    live(g)
    assert.ok(open.angleTo(jaw.quaternion)<.0001,'Jaw accumulates on the same frame')
    advanceHeat(g,3.06)
    live(g)
    assert.ok(jaw.quaternion.angleTo(rest)<.102,'Mouth remains open after stroke')
    live(startHeat(team))
    assert.ok(rest.angleTo(jaw.quaternion)<.0001,'Jaw failed to reset')
  }
}

function testBreath() {
  const state=startHeat('blue')
  drive(state,true)
  advanceHeat(state,4.8)
  const {scene}=live(state)
  const rib=scene.getObjectByName('Indigo_runner').getObjectByName('Thorax')
  assert.ok(rib?.isBone,'Rigid runner torso')
  const rest=rib.scale.x
  advanceHeat(state,5.25)
  live(state)
  assert.ok(Math.abs(rib.scale.x-rest)>.006 && Math.abs(rib.scale.x-1)<.04,'Missing rib expansion')
  const held=rib.scale.x
  live(state)
  assert.equal(held,rib.scale.x,'Breathing changed on a frozen pose')
}

function testIdle() {
  const state=startHeat()
  const pose=t=>{
    const scene=show.start(state,null,16/9,t).scene
    scene.updateMatrixWorld(true)
    const actor=scene.getObjectByName('Red_lead')
    const rider=scene.getObjectByName('Red_runner')
    const bones=['FrontL','RearR','Head','EarL','TailSwitch','Ribs']
    assert.ok(actor.getObjectByName('Ribs'),'Chest needs an independent breathing control')
    return [...bones.map(key=>actor.getObjectByName(key)),rider.getObjectByName('Chest')].map(b=>b.matrixWorld.clone())
  }
  const start=pose(.04),second=pose(.81),again=pose(.04)
  for(let i=0;i<start.length;i++){
    assert.ok(start[i].equals(again[i]),'Idle offsets accumulated on seek')
    if(i<2)assert.ok(start[i].equals(second[i]),'Standing hoof slid')
    else assert.ok(!start[i].equals(second[i]),'Stiff idle joint '+i)
  }
}

function testOpenPaddies(scene) {
  const extraTrees=['Coconut groves','Banana plants','Areca palms','Mango trees','Jackfruit trees']
  for(const name of extraTrees)assert.ok(!scene.getObjectByName(name),'Unexpected extra planting on the field: '+name)
  for(const bank of ['Start_bank','Middle_bank','Return_bank','Final_bank','Finish_bank']){
    const parts=scene.getObjectByName(bank).children
    const palms=parts.find(o=>o.material.name==='Palm')
    assert.ok(palms?.visible && palms.geometry.boundingBox.max.y>6,'Missing original coconut palms on '+bank)
    const horizon=parts.find(o=>o.material.name==='Canopy')
    assert.ok(horizon.geometry.boundingBox.max.y>10,'Missing distant hills')
    assert.ok(horizon.geometry.index.count/3<20000,'Dense tree line behind '+bank)
  }
}

function testFieldDetail() {
  const g=startHeat()
  const {scene}=live(g)
  const plants=scene.getObjectByName('Rice')
  testOpenPaddies(scene)
  assert.ok(plants?.children.length>20,'Missing planted 3D field')
  const channel=plants.children.find(p=>p.name==='Channel banks')
  assert.ok(channel?.isInstancedMesh && channel.visible && channel.count>1600)
  assert.ok(channel.geometry.attributes.color,'Leaves need separate root and tip colours')
  const strip=plants.children.find(p=>p.name==='Paddy' && p.visible)
  const positions=strip.instanceMatrix.array
  const pots=Array.from({length:strip.count},(_,i)=>i).filter(i=>positions[i*16+12]>13)
  const heights=pots.map(i=>positions[i*16+5])
  const shades=pots.map(i=>strip.instanceColor.array[i*3])
  assert.ok(Math.max(...heights)-Math.min(...heights)>.72,'No variation in crop height')
  assert.ok(Math.max(...shades)-Math.min(...shades)>.44,'Uniform crop colour')
  assert.ok(pots.some(i=>positions[i*16+5]>1.19),'Missing ripe grain')
  assert.ok(channel.geometry.attributes.color.getX(70)>1,'Missing yellow rice tips')
  const fields=scene.getObjectByName('Lowland rice')
  assert.ok(fields?.isMesh && fields.geometry.attributes.position.count>10000,'Replace the raised rice slabs')
  assert.ok(scene.getObjectByName('Middle_bank').children.filter(o=>o.material?.name==='FarRice').every(m=>!m.visible))
  const tile={vertexShader:'',fragmentShader:'#include <color_fragment>',uniforms:{}}
  fields.material.onBeforeCompile(tile)
  assert.ok(tile.fragmentShader.includes('riceFurrow'),'Flat fields beyond the bank')
  const sky=scene.getObjectByName('Sky')
  assert.ok(sky?.isMesh && sky.material.uniforms.evening,'No live sky')
  const wind={uniforms:{},fragmentShader:'',vertexShader:'#include <common>\n#include <begin_vertex>'}
  channel.material.onBeforeCompile(wind)
  const time=wind.uniforms.breeze
  const churn=scene.getObjectByName('Flooded lanes').material.uniforms.churn
  assert.deepEqual(churn.value.toArray(),[0,0],'Disturbed water at the starting line')
  assert.equal(time.value,0)
  drive(g,true)
  advanceHeat(g,14)
  live(g)
  assert.equal(time.value,14)
  testChase(g,scene,plants)
  assert.ok(churn.value.x>.5 && churn.value.y>.5,'Both teams should churn the standing water')
  assert.equal(sky.material.uniforms.evening.value,14)
  assert.ok(!channel.visible && plants.children.filter(p=>p.visible).length<=12,'Distant crops still drawing')
  advanceHeat(g,36)
  live(g,0)
  const fixed=time.value
  live(g,2)
  assert.equal(time.value,fixed,'Wind moved during the finish freeze')
  assert.equal(sky.material.uniforms.evening.value,fixed)
  testSpray(scene)
}

function testChase(g,scene,plants){
  const fans=scene.getObjectByName('Spectators')
  const seats=()=>fans.children.reduce((count,batch)=>count+batch.count,0)
  const side=seats()
  const chase=live(g,0,'Chase').camera
  const racingLens=chase.fov,position=chase.position.clone()
  chase.userData.reduceMotion=true
  live(g,0,'Chase')
  assert.ok(chase.fov<racingLens && chase.userData.rush===0)
  assert.ok(position.distanceTo(chase.position)<.022)
  chase.userData.reduceMotion=false
  live(g,0,'Chase')
  assert.ok(chase.position.equals(position),'Repeating the same frame moved the camera')
  const player=new Vector3(0,1,g.red.x-2.08).applyMatrix4(chase.matrixWorldInverse)
  const rival=new Vector3(6.4,1,g.red.x-4.08).applyMatrix4(chase.matrixWorldInverse)
  assert.ok(rival.z<player.z,'The rival dominates the chase when trailing by two metres')
  const posts=scene.getObjectByName('Bamboo ties')
  assert.ok(posts?.isInstancedMesh && posts.count>=8)
  for(let i=0;i<posts.count;i++){
    assert.ok(Math.abs(posts.instanceMatrix.array[16*i+12]-3.2)>6.12,'Post inside the lane')
  }
  assert.ok(seats()>side,'Spectators outside the side shot still drawing')
  const crops=plants.children.filter(o=>o.visible)
  assert.ok(crops.length<=8,'Rice behind the camera still drawing')
  assert.ok(crops.some(o=>o.geometry.index.count<=72) && crops.some(o=>o.geometry.index.count>=150),
    'Distant stems receive the same detail as the foreground')
  live(g)
  assert.equal(seats(),side,'View-dependent crowd changed when the same camera returned')
}

function testSpray(scene){
  const spray=scene.getObjectByName('Spray 0')
  assert.equal(spray.geometry.attributes.uv?.count,spray.geometry.attributes.position.count,'Missing splash coordinates')
  assert.ok(spray.material[0].transparent && !spray.material[0].flatShading)
  assert.ok(spray.layers.isEnabled(0) && !spray.getObjectByName('Water beads').layers.isEnabled(0),
    'The water should reflect the large fans of spray')
  const wake=spray.geometry.attributes.normal
  assert.ok(!spray.material[1].flatShading && wake,'Wake needs stable surface normals at grazing angles')
  for(let i=wake.count-30*3*34;i<wake.count;i++){
    assert.ok(Math.abs(new Vector3().fromBufferAttribute(wake,i).length()-1)<1e-5,'Invalid ripple normal')
  }
  const beads=spray.getObjectByName('Water beads')
  assert.ok(beads?.isInstancedMesh && beads.geometry.index.count===6)
  const shader={...ShaderLib.basic,uniforms:{}}
  beads.material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/velocity\.xy/,'Drops should stretch along their projected flight')
  assert.match(shader.fragmentShader,/dot\(bead,bead\)/,'Missing round silhouette on the droplet quad')
  assert.match(shader.fragmentShader,/glint/,'A close bead needs a highlight facing the sun')
  assert.ok(beads.count>100 && beads.count<beads.instanceMatrix.count,'No droplet culling')
}

function testPhotography(){
  const renderer={shadowMap:{},setEffects(passes){this.passes=passes}}
  const look=photography(renderer)
  try{
    assert.equal(renderer.toneMapping,ACESFilmicToneMapping,'Apply ACES once at HDR output')
    assert.ok(renderer.toneMappingExposure>0)
    assert.ok(renderer.shadowMap.enabled && renderer.shadowMap.type===PCFShadowMap)
    const [bloom,grade]=renderer.passes
    assert.ok(bloom.strength>0 && bloom.threshold>1,'Reserve bloom for bright emitters')
    assert.ok(grade.needsDepthTexture && grade.material.fragmentShader.includes('ambient(p)'))
  }finally{
    look.dispose()
  }
  assert.deepEqual(renderer.passes,[])
}

function compiled(material){
  const shader={...ShaderLib.physical,uniforms:{}}
  material.onBeforeCompile(shader)
  return shader
}

function testScattering(material){
  const shader=compiled(material)
  const profile=shader.uniforms.diffusion?.value
  assert.ok(profile?.isDataTexture && shader.fragmentShader.includes('textureLod(diffusion,'),material.name+' diffusion')
  const {data,width,height}=profile.image
  const edge=4*((height-1)*width+Math.floor(width/2))
  assert.ok(data[edge]>data[edge+1] && data[edge+1]>data[edge+2],'Red light should travel further')
  assert.ok(data[4*Math.floor(width/2)]<data[edge],'Curvature should affect scattered light')
  assert.ok(shader.fragmentShader.includes('fresnelRim'))
  return profile
}

function testStageLight(stage) {
  const gala=new Map()
  stage.traverse(obj=>{if(obj.isMesh && obj.material.name)gala.set(obj.material.name,obj.material)})
  assert.ok(gala.get('Athlete')?.map?.channel===1 && gala.get('Cornea')?.alphaTest>0,'Missing champion textures')
  stage.getObjectByName('Winner').traverse(obj=>{
    const m=obj.material
    if(m?.map?.image.data?.length===1024*1024){
      assert.ok(compiled(m).fragmentShader.includes('vMapUv).rrr'),'Missing neutral texture on '+m.name)
    }
  })
  const actor=stage.getObjectByName('CrimsonDance')
  actor.traverse(obj=>{if(obj.isMesh && obj.material.name)gala.set(obj.material.name,obj.material)})
  const skin=gala.get('Stage skin')
  assert.equal(testScattering(skin),testScattering(gala.get('Athlete')))
  assert.ok(skin?.map===gala.get('Athlete').map && skin.normalMap && skin.vertexColors,'No skin under stage makeup')
  assert.ok(skin.roughness>.74 && skin.specularIntensity<.54,'Shiny pigment')
  assert.ok(gala.get('Jewel')?.clearcoat<.3 && gala.get('Mirror')?.metalness>.9,'Crown finishes')
  assert.ok(gala.get('Brass').roughness>.53,'Costume trim should have a brushed finish')
  const fabric=gala.get('Silk')
  assert.ok(fabric?.sheen<.2 && fabric.normalMap && fabric.roughness>.84 && fabric.specularIntensity<.45,'Shiny stage fabric')
  const wool=gala.get('Wool')
  assert.ok(wool?.sheen>.4 && wool.normalMap && wool.roughness>.8,'Missing wool tufts')
  const lamps=stage.children.filter(o=>o.isPointLight)
  assert.equal(lamps.length,8,'Include the four hanging lamps')
  assert.equal(lamps.filter(o=>o.position.z< -1.8 && o.position.y>1.6).length,4,'Hanging lights must reach the curtains')
  flames(stage,8)
  const flame=lamps[0].intensity
  const levels=stage.getObjectByName('Oil flames').geometry.attributes.radiance
  assert.ok(levels && levels.count===128,'Flames and lamps should share their pulse')
  const start=levels.getX(0)
  show.update(raceTime+1.27,16/9)
  assert.notEqual(lamps[0].intensity,flame)
  assert.ok(Math.abs(levels.getX(0)/start-lamps[0].intensity/flame)<1e-5,'Glow drifts away from its flames')
  show.update(raceTime+1,16/9)
  assert.equal(lamps[0].intensity,flame)
}

function flames(scene,count) {
  const tips=scene.getObjectByName('Oil flames')
  assert.ok(tips?.isInstancedMesh && tips.count===count*16,'Two tiers of eight real wicks per stand')
  assert.ok(tips.material.transparent && !tips.material.depthWrite,'Solid flame surface')
  assert.ok(tips.geometry.attributes.position.count>32,'Use rounded tapering flame geometry')
  const seeds=tips.geometry.attributes.variation
  assert.equal(new Set(seeds.array).size,count*16,'The flames share a flicker phase')
  scene.traverse(obj=>{
    if(obj.material?.name==='Wicks')assert.equal(obj.visible,false,'Old solid wicks still visible')
  })
  return tips.material.uniforms.flameTime
}

function testBankLamps() {
  const g=startHeat()
  const {scene}=live(g)
  const lights=scene.children.filter(o=>o.isPointLight)
  assert.equal(lights.length,4,'Keep lighting near the two teams within budget')
  const clock=flames(scene,58)
  const water=scene.getObjectByName('Flooded lanes')
  assert.ok(water.material.uniforms.bankLamps?.value.isDataTexture,'Missing light on water')
  assert.equal(clock.value,0)
  const samples=[]
  for(let i=0;i<=30;i++){
    show.start(g,null,16/9,i/30)
    samples.push(lights[0].intensity)
  }
  assert.ok(Math.max(...samples)>1.2*Math.min(...samples),'Weak lamp flicker')
  show.start(g,null,16/9,.5)
  assert.equal(samples[15],lights[0].intensity,'Flicker should be stable when replayed')
  drive(g,true)
  for(const t of [3,9,18,25]){
    advanceHeat(g,t)
    live(g)
    const z=g.red.x-2.08
    assert.ok(lights.every(light=>Math.abs(light.position.z-z)<18 && !light.castShadow))
    assert.ok(lights.some(light=>light.position.x<0) && lights.some(light=>light.position.x>8))
  }
  advanceHeat(g,38)
  live(g,0)
  const atLine=lights.map(o=>o.intensity)
  const frozen=clock.value
  live(g,2)
  assert.equal(clock.value,frozen,'Flicker moved through the frozen finish')
  assert.deepEqual(lights.map(o=>o.intensity),atLine)
}

function testTwilight(scene) {
  const sky=scene.getObjectByName('Sky')
  const water=scene.getObjectByName('Flooded lanes')
  const ground=scene.getObjectByName('Start_bank').children.find(o=>o.material?.name==='Clay')
  assert.ok(sky.material.uniforms.evening && scene.fog.color.b>scene.fog.color.r,'Flat beige haze')
  const shader={vertexShader:'#include <fog_pars_vertex>\\n#include <fog_vertex>',
    fragmentShader:'#include <fog_pars_fragment>\\n#include <lights_pars_begin>\\n#include <opaque_fragment>\\n#include <fog_fragment>',uniforms:{}}
  ground.material.onBeforeCompile(shader)
  assert.equal(shader.uniforms.bankLamps.value,water.material.uniforms.bankLamps.value)
  assert.ok(shader.fragmentShader.includes('hazeRay') && shader.fragmentShader.includes('lampWash'))
  assert.ok(shader.fragmentShader.includes('softDistance'),'Blown brass highlight')
  assert.ok(shader.uniforms.mist?.value.isData3DTexture,'Missing field mist volume')
  assert.equal(shader.uniforms.mistTime,water.material.uniforms.time,'Fog should pause with the race')
  assert.match(shader.fragmentShader,/textureLod\(mist,/)
  assert.match(sky.material.fragmentShader,/clouds\(p\+noise/)
  assert.ok(water.isWater && water.material.uniforms.mirrorSampler.value.isRenderTargetTexture)
  assert.match(water.material.fragmentShader,/caustic.*shadow/)
  assert.match(water.material.fragmentShader,/reflected,fresnel/)
  assert.ok(water.material.fragmentShader.includes('lampReflection'),'Missing broken reflection')
}

function testLight() {
  const {scene}=live(startHeat())
  const stage=show.update(raceTime+1,16/9).scene
  testStageLight(stage)
  testTwilight(scene)
  const sun=scene.getObjectByName('Flooded lanes').material.uniforms.sunDirection
  const lights=scene.children.filter(o=>o.isDirectionalLight)
  const key=lights.find(o=>o.castShadow)
  const axis=key.position.clone().sub(key.target.position).normalize()
  show.start(startHeat(),null,16/9)
  assert.ok(key.position.z-key.target.position.z<13,'Preserve the title light before the first menu draw')
  live(startHeat())
  assert.ok(axis.dot(sun.value)>.99999,'Light must follow the reflected sun')
  assert.equal(scene.getObjectByName('Sky').material.uniforms.sunAxis,sun)
  assert.ok(lights.every(o=>o===key || o.intensity<key.intensity*.28),'Competing keys')
  const shades=[]
  scene.traverse(o=>{if(o.material?.name==='Canopy')shades.push(o.castShadow)})
  assert.ok(shades.length && shades.every(Boolean),'Missing canopy shade')
  for(const world of [scene,stage]){
    assert.ok(world.environment?.isTexture && world.environment!==world.background,'Missing HDR lighting')
    assert.ok(world.environment.image.width>=1024)
    const light=world.children.find(o=>o.isDirectionalLight && o.castShadow)
    assert.ok(light?.shadow.radius>2 && light.shadow.mapSize.width>=2048,'Hard shadows')
  }
  const groups=new Map()
  scene.traverse(o=>{if(o.isMesh && o.material.name)groups.set(o.material.name,o.material)})
  for(const name of ['Buffalo','Clay','Timber','Weave','Skin','Brass','Horn']){
    const m=groups.get(name)
    assert.ok(m?.isMeshStandardMaterial && m.normalMap && m.aoMap && m.roughnessMap && m.map,name+' surface incomplete')
    assert.ok(m.normalMap.image.width>=2048 && m.map.image.width>=1024)
    assert.ok(m.aoMap===m.roughnessMap && m.map!==m.normalMap)
  }
  assert.ok(groups.get('FarRice')?.map && groups.get('FarRice').normalMap,'Plain rectangular crop plots')
  for(const name of ['Tear film','Sweat']){
    const gloss=groups.get(name)
    assert.ok(gloss?.transparent && !gloss.depthWrite && gloss.roughness<.24,'Opaque '+name)
  }
  const sweat=groups.get('Sweat')
  assert.ok(sweat.opacity<.25 && sweat.envMapIntensity<1.1,'Beads overwhelm the skin')
  assert.ok(groups.get('Hoof wall')?.roughness>.6 && !groups.get('Hoof wall').transparent,'Hoof needs its own dark material')
  const runner=scene.getObjectByName('Red_runner')
  runner.traverse(o=>{
    if(o.material?.name==='Cornea')assert.ok(o.layers.isEnabled(0),'No eyes in water')
  })
  const hide=groups.get('Buffalo'),skin=groups.get('Skin')
  const athlete=compiled(groups.get('Athlete'))
  assert.ok(!athlete.uniforms.diffusion && athlete.fragmentShader.includes('fresnelRim'),'Keep diffusion off racers')
  const flank=compiled(hide)
  assert.match(flank.fragmentShader,/coatGrain/)
  assert.match(flank.fragmentShader,/wetLegs/)
  assert.equal(hide.map.image.data.length,1024*1024,'Store the neutral grain once per pixel')
  assert.match(flank.fragmentShader,/vMapUv\).rrr/)
  assert.match(compiled(groups.get('Clay')).fragmentShader,/bankSpecular/)
  assert.match(scene.getObjectByName('Flooded lanes').material.fragmentShader,/siltDepth/)
  assert.match(compiled(groups.get('Coconut leaves')).fragmentShader,/leafLight/)
  assert.ok(flank.fragmentShader.includes('fresnelRim') && !flank.uniforms.diffusion)
  assert.notEqual(skin.normalMap===hide.normalMap,true,'The runner needs a separate skin texture')
  assert.ok(skin.roughnessMap!==hide.roughnessMap && skin.map!==hide.map)
  assert.ok(skin.clearcoat===0 && skin.specularIntensity<.8,'Varnished skin')
  assert.ok(hide.clearcoat<.08 && hide.roughness>.6 && hide.sheen>.12,'Smooth shell on the buffalo')
  assert.ok(groups.get('Muzzle').clearcoat>.2 && groups.get('Brass').metalness>.8)
  const cloth=groups.get('Weave')
  assert.ok(cloth.roughness>groups.get('Horn').roughness)
  assert.ok(cloth.sheen<.1 && cloth.roughness>.88 && cloth.specularIntensity<.38,'Wet cotton looks like satin')
  const water=scene.getObjectByName('Flooded lanes').material
  assert.ok(water.uniforms.normalSampler.value.image.width>=512)
  assert.equal(water.uniforms.bed.value,groups.get('Clay').map)
  const soles=water.uniforms.soles.value
  assert.equal(soles.length,20)
  const still=soles.map(p=>p.z)
  const film={uniforms:{},vertexShader:'',fragmentShader:''}
  groups.get('Buffalo').onBeforeCompile(film)
  const silt=film.uniforms.mudLoad
  assert.equal(silt?.value,0,'Pair needs clean flanks at the starting line')
  const g=startHeat()
  drive(g,true)
  advanceHeat(g,3)
  live(g)
  assert.ok(silt.value>0 && silt.value<1,'Mud failed to collect along the lane')
  assert.ok(soles.every((p,i)=>p.z>still[i]+12 && Number.isFinite(p.y)),'Contact shadows fell behind')
  assert.ok(soles.some(p=>p.w>.5) && soles.some(p=>p.w<.2),'No change in hoof load')
  live(startHeat())
  assert.equal(silt.value,0,'Mud carried over from the last game')
  assert.ok(soles.every((p,i)=>Math.abs(p.z-still[i])<.000001),'Hoof contacts changed at restart')
}

testPhotography()
testIdle()
testJaw()
testBreath()
testBlinking()
testFieldDetail()
testBankLamps()
testLight()
testCourse()
testCrowdUpdates()
testSupporters()
testForeground()
testCountdown()
for(const team of ['blue','red']){
  for(const aspect of [16/9,4/3,9/16])testStartLamp(team,aspect)
}
testCane()
testFriendStrides()
for(const player of ['red','blue']){
  const game=startHeat(player)
  advanceHeat(game,1.9)
  testLaneSpeed(game)
  const s=session()
  raceFrame(s,{heat:newRace(),start:0,score:{red:0,blue:0},ready:{}},player,1900)
  testLaneSpeed(s.game)
}
testFinish()
for(const team of ['red','blue']){
  testRoundFinish(team,1)
  testRoundFinish(team,2)
  testRivals(team)
}
testFall()
testFriendFall()
testBlue()
for(const team of ['blue','red']) {
  testOrbit(team,true)
  testOrbit(team,false)
}
console.log('Live play checked with the moving stroke, a win, a loss and a kick into the water.')
const opening=show.update(0,16/9)
opening.scene.updateMatrixWorld(true)
const still=opening.scene.getObjectByName('Red_runner')
assert.ok(still.getWorldPosition(new Vector3()).distanceTo(new Vector3(0,0,-4.712))<.001,'Missing ready pose')
for(const lane of ['Red','Indigo']) {
  const grip=opening.scene.getObjectByName(lane+'_runner').getObjectByName('PalmR')
  const line=opening.scene.getObjectByName(lane+'_yoke').getObjectByName('Lead8')
  const offset=grip.worldToLocal(line.getWorldPosition(new Vector3()))
  for(let j=1;j<81;j++){
    const {scene}=show.update(j/40,16/9)
    scene.updateMatrixWorld(true)
    assert.ok(grip.localToWorld(offset.clone()).distanceTo(line.getWorldPosition(new Vector3()))<.009,'Moving rope gap')
  }
  show.update(0,16/9)
  opening.scene.updateMatrixWorld(true)
}
assert.ok(!opening.scene.getObjectByName('Spray 0').visible,'Old spray at the start')
const finish=show.update(raceTime-.001,16/9)
finish.scene.updateMatrixWorld(true)
for(const n of ['Red_runner','Indigo_runner'])assert.ok(finish.scene.getObjectByName(n).getWorldPosition(new Vector3()).z>finishLine,'Runner did not finish')
assert.ok(length>raceTime && raceTime>30)
for(const aspect of [16/9,4/3,9/16]) {
  for(const angle of cameraNames) {
    for(let i=0;i<52;i++)verifyShot(show,i*length/52,aspect,angle)
  }
}
const {scene}=show.update(3.312,16/9,'Auto')
const frames=new Set()
for(let i=0;i<121;i+=4) {
  const {scene}=show.update(3.2+.017*i,16/9,'Auto')
  const mesh=scene.getObjectByName('Spray 0')
  const box=new Box3().setFromBufferAttribute(mesh.geometry.attributes.position)
  assert.ok(box.max.y<2 && box.max.y>.34)
  frames.add(box.max.y)
}
assert.ok(frames.size>25)
assert.ok(scene.getObjectByName('Spectators').children.length>=6)
console.log('Both teams travel the full distance. Six camera modes, stage, crowd and water evaluated in three aspect ratios.')
