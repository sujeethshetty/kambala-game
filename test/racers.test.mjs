import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {InstancedMesh,ShaderLib,Vector2,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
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
    meshes.find(o=>o.material.name===name).material.onBeforeCompile(shader)
    assert.ok(shader.uniforms.runTime)
    assert.equal(shader.uniforms.runTime,runTime)
    assert.match(shader.fragmentShader,/splatter/)
    if(name==='Buffalo')assert.match(shader.fragmentShader,/skylight=.*\*hideEdge;/,'No blue wash at normal incidence')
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

test('each spectator raises the rigged arms, with matching shadows and planted feet',async()=>{
  const crowd=await rig('Crowd')
  const actors=crowd.getObjectsByProperty('isSkinnedMesh',true)
  assert.equal(actors.length,6)
  for(const actor of actors){
    const clock={value:new Vector2()}
    actor.material.userData.passingTeam=clock
    const batch=new InstancedMesh(actor.geometry.clone(),actor.material,1)
    stands.reactToRace(batch,actor)
    const {position,cheer}=batch.geometry.attributes
    assert.ok(cheer?.normalized && cheer.count===position.count)
    assert.ok(cheer.array.includes(255))
    checkInfluence(actor,cheer)
    const shader={...ShaderLib.depth,uniforms:{}}
    batch.customDepthMaterial.onBeforeCompile(shader)
    assert.equal(shader.uniforms.passingTeam,clock)
    assert.match(shader.vertexShader,/cheer\.x/)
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
