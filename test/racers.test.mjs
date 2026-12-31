import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {InstancedMesh,ShaderLib,Vector2,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {topSpeed} from '../realism/source/heat.mjs'
import {createAction} from '../realism/source/action.mjs'
import {expressions} from '../realism/source/expression.mjs'
import {finishSurfaces} from '../realism/source/surfaces.mjs'
import * as stands from '../realism/source/stands.mjs'

async function bytes(file){
  const raw=await readFile(new URL('../realism/assets/'+file,import.meta.url))
  return raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length)
}

async function rig(name){
  const {scene}=await new GLTFLoader().parseAsync(await bytes(name+'.glb'),'')
  scene.updateMatrixWorld(true)
  return scene
}

function sampleTeam(root){
  const lead=root.getObjectByName('Red_lead'),mate=root.getObjectByName('Red_mate')
  const runner=root.getObjectByName('Red_runner')
  const action=createAction(runner,root.getObjectByName('Red_yoke'),lead,mate)
  const animate=expressions(lead,mate,runner,0)
  const names=['Tail','TailMid','TailSwitch','Left_tassel','Plume','Band_end','Knot_tail','EarL']
  return (time,weight=0,age=-1)=>{
    action.restore()
    action.pose(age,-1)
    animate(time,weight,-1,age)
    root.updateMatrixWorld(true)
    return Object.fromEntries(names.map(key=>[key,root.getObjectByName(key).quaternion.clone()]))
  }
}

test('the tail, tassels and loose cotton move independently without shifting a hoof',async()=>{
  const root=await rig('Red')
  const sample=sampleTeam(root)
  const rest=sample(0)
  const hoof=root.getObjectByName('FrontL').matrixWorld.clone()
  const poses=Array.from({length:51},(_,i)=>sample(i/12))
  for(const [key,q] of Object.entries(rest)){
    const angles=poses.map(p=>q.angleTo(p[key]))
    assert.ok(Math.max(...angles)>.045,key+' motion missing')
  }
  assert.deepEqual(root.getObjectByName('FrontL').matrixWorld,hoof)
  assert.deepEqual(sample(0),rest,'Seeking accumulated a gesture')
})

test('sweat and cloth follow exertion, replay exactly and reset at the line',async()=>{
  const root=await rig('Red')
  await finishSurfaces({Red:{scene:root},Landscape:{}},bytes,true)
  const {runTime}=root.userData.mudLoad
  const meshes=root.getObjectsByProperty('isSkinnedMesh',true)
  for(const name of ['Buffalo','Weave','Athlete']){
    const shader={...ShaderLib.physical,uniforms:{}}
    const material=meshes.find(o=>o.material.name===name).material
    material.onBeforeCompile(shader)
    assert.ok(shader.uniforms.runTime)
    assert.equal(shader.uniforms.runTime,runTime)
    assert.match(shader.fragmentShader,/splatter/)
    if(name==='Buffalo'){
      assert.match(shader.fragmentShader,/skylight=.*\*hideEdge;/,'No blue wash at normal incidence')
      assert.equal(material.clearcoat,0,'A continuous clearcoat makes wet hair look painted')
      assert.doesNotMatch(shader.fragmentShader,/material\.clearcoat\s*\+=/)
      assert.match(shader.fragmentShader,/wetCoat=.*mudLoad.*deposit/,'Keep thick clay dull')
      assert.match(shader.fragmentShader,/roughnessFactor=mix\(.*wetCoat\)/,'Vary roughness with damp hair')
      assert.match(shader.fragmentShader,/diffuseColor\.rgb\*=.*wetCoat/,'Darken patches of soaked hair')
    }
    if(name==='Weave')assert.match(shader.fragmentShader,/fwidth\(twist\)/,'Filter the rope fibres at distance')
    assert.doesNotMatch(shader.fragmentShader,/floor\(patchUV\)/,'Visible grid of mud spots')
    if(name==='Athlete')assert.match(shader.fragmentShader,/runnels.y\+=.*runTime/)
  }
  const sample=sampleTeam(root)
  const start=sample(25)
  assert.equal(runTime.value,0)
  const exertion=sample(6,1,.19)
  assert.equal(runTime.value,6)
  sample(9,1,.44)
  assert.deepEqual(sample(6,1,.19),exertion)
  assert.equal(runTime.value,6)
  assert.deepEqual(sample(25),start)
  assert.equal(runTime.value,0)
})

test('the red runner’s curls sit inside the wrap in the race and at the cup lift',async()=>{
  const Red={scene:await rig('Red')},Champion={scene:await rig('Champion')}
  await finishSurfaces({Red,Champion,Landscape:{}},bytes,true)
  for(const {scene} of [Red,Champion]){
    const hair=scene.getObjectsByProperty('isSkinnedMesh',true).find(o=>o.material.name==='Groom')
    const head=hair.skeleton.bones.findIndex(b=>b.name.startsWith('Head'))
    const p=hair.geometry.attributes.position,v=new Vector3()
    let crown=0
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i).applyMatrix4(hair.bindMatrix).applyMatrix4(hair.skeleton.boneInverses[head])
      if(v.y>.27)crown++
      if(v.y<.204 || v.y>.228)continue
      assert.ok(Math.hypot(v.x,(v.z-.011)*.793)<.085,'Hair through the forehead cloth')
    }
    assert.ok(crown>9000,'Lost the curls above the band')
  }
})

test('runner creases follow the grip and face without changing joint weights or sweat masks',async()=>{
  const scene=await rig('Indigo')
  const skin=scene.getObjectsByProperty('isSkinnedMesh',true).find(o=>o.material.name==='Athlete')
  const {color,skinIndex,skinWeight}=skin.geometry.attributes
  const before=color.clone(),weights=skinWeight.array.slice()
  await finishSurfaces({Indigo:{scene},Landscape:{}},bytes,true)
  const changed=new Set()
  for(let i=0;i<color.count;i++){
    assert.equal(color.getW(i),before.getW(i))
    if(color.getX(i)<before.getX(i)*.96)changed.add(skin.skeleton.bones[skinIndex.getX(i)].name)
  }
  assert.deepEqual(skinWeight.array,weights)
  assert.deepEqual(changed,new Set(['PalmL','PalmR','Head_2','Jaw']))
})

test('eye reflections stay on the corneas and the muzzle uses the skin grain',async()=>{
  const scene=await rig('Red')
  await finishSurfaces({Red:{scene},Landscape:{}},bytes,true)
  const cast=scene.getObjectsByProperty('isSkinnedMesh',true)
  for(const name of ['Eyes','Cornea','Muzzle','Skin']){
    const shader={...ShaderLib.physical,uniforms:{}}
    cast.find(o=>o.material.name===name).material.onBeforeCompile(shader)
    if(name==='Muzzle')assert.match(shader.fragmentShader,/muzzleGrain/)
    else assert.equal(shader.fragmentShader.includes('catchlight'),name!=='Skin')
  }
})

test('each spectator raises the rigged arms, with matching shadows and planted feet',async()=>{
  const crowd=await rig('Crowd')
  const actors=crowd.getObjectsByProperty('isSkinnedMesh',true)
  assert.equal(actors.length,6)
  for(const actor of actors){
    const clock={value:new Vector2()}
    actor.material.userData.passingTeam=clock
    const batch=new InstancedMesh(actor.geometry.clone(),actor.material,1)
    stands.reactToRace(batch,actor)
    const skin=actor.geometry.attributes.color
    const painted=batch.geometry.attributes.color
    const shaded=Array.from({length:skin.count},(_,i)=>i).filter(i=>skin.getX(i)!==painted.getX(i))
    assert.ok(shaded.length>60,'Missing cheek and eye socket shading')
    assert.ok(shaded.every(i=>actor.geometry.attributes.position.getY(i)>1.49 || actor.geometry.attributes.uv.getX(i)>2))
    const {position,cheer}=batch.geometry.attributes
    const portrait=batch.geometry.attributes.portrait
    assert.ok(portrait?.count===position.count && portrait.normalized)
    assert.ok(portrait.array.some(v=>v>0),'Missing face coordinates')
    for(let i=0;i<position.count;i++){
      if(portrait.getY(i))assert.ok(position.getY(i)>1.49)
      if(cheer.getX(i)>.75 && position.getY(i)<1.185)
        assert.ok(batch.geometry.attributes.uv.getX(i)<2,'Blouse extends through the gold cuff')
    }
    assert.ok(cheer?.normalized && cheer.count===position.count)
    assert.ok(cheer.array.includes(255))
    checkInfluence(actor,cheer)
    const shader={...ShaderLib.depth,uniforms:{}}
    batch.customDepthMaterial.onBeforeCompile(shader)
    assert.equal(shader.uniforms.passingTeam,clock)
    assert.match(shader.vertexShader,/cheer\.x/)
    assert.match(shader.vertexShader,/nod/,'Head reactions must also move the shadow')
  }
})

function checkInfluence(actor,weights){
  const {position,skinIndex}=actor.geometry.attributes
  for(let i=0;i<weights.count;i++){
    const joint=actor.skeleton.bones[skinIndex.getX(i)].name
    if(position.getY(i)<.18)assert.equal(weights.getY(i),0,'moving a planted foot')
    if(joint.startsWith('Palm'))assert.ok(weights.getX(i)>.95,'hands left behind')
  }
}

function palmCentre(actor,slot){
  const {position,skinIndex,skinWeight}=actor.geometry.attributes
  const centre=new Vector3(),v=new Vector3()
  let count=0
  for(let i=0;i<position.count;i++){
    if(skinIndex.getX(i)!==slot || skinWeight.getX(i)<.9)continue
    centre.add(actor.getVertexPosition(i,v))
    count++
  }
  assert.ok(count>20)
  return centre.divideScalar(count)
}

test('crowd palms stay over the wrists, clap together and release between waves',async()=>{
  const scene=await rig('Crowd')
  const actors=scene.getObjectsByProperty('isSkinnedMesh',true)
  for(const [i,actor] of actors.entries()){
    const pose=stands.cheerPose(actor,i)
    const span=[],heights=[]
    let previous,first
    for(let frame=0;frame<=96;frame++){
      pose(frame/16)
      scene.updateMatrixWorld(true)
      const hands=[5,8].map(j=>palmCentre(actor,j))
      const wrist=actor.skeleton.bones[5]
      const local=wrist.worldToLocal(actor.localToWorld(hands[0].clone()))
      assert.ok(Math.hypot(local.x,local.z)<.02,'Bent wrist on '+i)
      span.push(hands[0].distanceTo(hands[1]))
      heights.push(Math.max(hands[0].y,hands[1].y))
      if(previous)assert.ok(hands.every((v,k)=>v.distanceTo(previous[k])<.22),'Hand jumped on '+i)
      if(!first)first=hands
      previous=hands
    }
    assert.ok(first.every((v,k)=>v.distanceTo(previous[k])<.001),'Loop seam')
    if(i%3===0){
      assert.ok(Math.max(...span)>.31 && Math.min(...span)<.064 && Math.min(...span)>.018,'Missed clap')
    }else{
      assert.ok(Math.max(...heights)>1.78 && Math.min(...heights)<1.38,'No recovery after cheering')
    }
  }
})

test('soft patches change the brace at a fixed stride without moving the planted foot',async()=>{
  const {teamRig}=await import('../realism/source/show.mjs')
  const asset=await new GLTFLoader().parseAsync(await bytes('Red.glb'),'')
  const pair=teamRig(asset,0)
  const chest=pair.runner.getObjectByName('Chest')
  function sample(cycle){
    const distance=4.21*(cycle+.081)
    pair.place(distance,1,-1,-1,0,4.5)
    const ankle=pair.feet[9].getWorldPosition(new Vector3()).sub(pair.root.position)
    return {rotation:chest.quaternion.clone(),ankle}
  }
  const base=sample(2)
  const other=Array.from({length:13},(_,i)=>sample(3+i))
  assert.ok(other.some(x=>x.rotation.angleTo(base.rotation)>.008),'Same brace on every patch')
  assert.ok(other.every(x=>x.ankle.distanceTo(base.ankle)<.001))
  assert.deepEqual(sample(2),base,'A replay must return to the same pose')
})

function runningPose(pair,cycle,speed){
  const travel=cycle*4.21
  pair.place(travel,1,-1,-1,0,travel/12,3,speed)
  const point=name=>pair.root.getObjectByName(name).getWorldPosition(new Vector3()).sub(pair.root.position)
  const hip=point('Hips'),shoulder=point('Head_2').sub(hip)
  const grip=point('Loop'),mid=point('Lead0').lerp(grip,.5)
  return {hip,lean:Math.atan2(shoulder.z,shoulder.y),sag:mid.y-point('Lead4').y,
    ankle:point('FootR'),gap:point('Lead8').distanceTo(grip),knee:point('ShinR')}
}

test('mud drag loads the runner and rope without displacing the foot or changing travel',async()=>{
  const {teamRig}=await import('../realism/source/show.mjs')
  for(const [index,name] of ['Red','Indigo'].entries()){
    const asset=await new GLTFLoader().parseAsync(await bytes(name+'.glb'),'')
    const pair=teamRig(asset,index)
    // Sample the right-foot plant at phase .12 for each team in the near lane.
    const plants=Array.from({length:12},(_,i)=>i+4.12-index*.173)
    const lags=[]
    for(const cycle of plants){
      const unloaded=runningPose(pair,cycle,0)
      const sprint=runningPose(pair,cycle,topSpeed)
      const lag=unloaded.hip.z-sprint.hip.z
      lags.push(lag)
      assert.ok(pair.distance===cycle*4.21 && pair.root.position.z===pair.distance-2.08)
      assert.ok(sprint.ankle.distanceTo(unloaded.ankle)<.001,'Sliding stance')
      assert.ok(sprint.gap<.01,'Grip separated from rope')
      assert.ok(sprint.lean-unloaded.lean>.17,'Torso still upright under load')
      assert.ok(unloaded.hip.y-sprint.hip.y>.045,'Unloaded knee')
      assert.ok(lag>.065 && lag<.32,'Runner still bolted to the yoke')
      if(lag>.16)assert.ok(Math.abs(sprint.sag)<.016,'Slack rope under tension')
      runningPose(pair,cycle+1,9)
      assert.deepEqual(runningPose(pair,cycle,topSpeed),sprint,'Seek changed the pose')
    }
    assert.ok(Math.max(...lags)-Math.min(...lags)>.07,'No catch and recovery across soft ground')
    assert.throws(()=>runningPose(pair,8,NaN),RangeError)
  }
})

test('the cane speed impulse cannot teleport the runner or the rope hand',async()=>{
  const {teamRig}=await import('../realism/source/show.mjs')
  const {startHeat,advanceHeat,drive,cane,hitDelay}=await import('../realism/source/heat.mjs')
  const asset=await new GLTFLoader().parseAsync(await bytes('Red.glb'),'')
  const pair=teamRig(asset,0),game=startHeat('red',3)
  drive(game,true)
  advanceHeat(game,.31)
  cane(game)
  function pose(delta){
    advanceHeat(game,.31+hitDelay+delta)
    pair.place(game.red.x,1,game.time-game.swing,-1,0,game.time,3,game.red.speed)
    return ['Hips','Head_2','Loop'].map(name=>pair.runner.getObjectByName(name).getWorldPosition(new Vector3()))
  }
  const before=pose(-.00001),after=pose(.00001)
  assert.equal(game.hits,1)
  assert.ok(after.every((p,i)=>p.distanceTo(before[i])<.001),'Body jumped at the speed change')
})
