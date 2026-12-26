import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {createShow,finishHold,raceTime} from '../realism/source/show.mjs'
import {startHeat} from '../realism/source/heat.mjs'

async function raw(name){
  const bytes=await readFile(new URL('../realism/assets/'+name,import.meta.url))
  if(name.endsWith('.json'))return JSON.parse(bytes.toString())
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)
  return name.endsWith('.glb')?new GLTFLoader().parseAsync(buffer,''):buffer
}

test('race can start without the stage and deferred trophy playback uses the animated costumes',async()=>{
  const requested=[]
  const show=await createShow(file=>{requested.push(file);return raw(file)},undefined,true)
  assert.equal(requested.length,14)
  assert.ok(!requested.some(n=>/Champion|Dance|Pavilion/.test(n)))
  const {scene,camera}=show.start(startHeat(),null,16/9)
  assert.ok(scene.getObjectByName('Red_lead').parent.userData.mudLoad.runTime)
  const crowd=scene.getObjectByProperty('isInstancedMesh',true)
  assert.ok(crowd)
  const seat=[]
  scene.traverse(o=>{if(o.material?.name==='Spectator')seat.push(o)})
  assert.ok(seat.length && seat.every(o=>o.geometry.attributes.cheer))
  const height=show.update(10.2,16/9,'Runner').camera.position.y
  camera.userData.reduceMotion=true
  const still=show.update(10.2,16/9,'Runner').camera.position.y
  assert.ok(Math.abs(height-still)>.0001 && Math.abs(height-still)<.016)
  assert.equal(show.stageReady(),false)
  assert.equal(show.update(raceTime+1,16/9).scene,scene)
  await Promise.all([show.prepareStage(),show.prepareStage()])
  assert.equal(show.stageReady(),true)
  assert.equal(requested.length,19)
  assert.equal(new Set(requested).size,19)
  const trophy=show.update(raceTime+1.4,16/9)
  assert.equal(trophy.angle,'Trophy')
  assert.ok(trophy.scene.getObjectByName('Garland swing')?.isBone)
  const won=startHeat('red',3)
  Object.assign(won,{status:'won',winner:'red'})
  const podium=t=>{
    const view=show.game(won,finishHold+6+t,16/9)
    assert.equal(view.angle,'Trophy')
    const cast=view.scene.getObjectByName('CrimsonDance')
    return ['Pleat2','Garland swing','Chest','FootL'].map(n=>cast.getObjectByName(n).quaternion.toArray())
  }
  const held=podium(0),live=podium(1.38)
  for(let i=0;i<3;i++)assert.notDeepEqual(held[i],live[i],'Still costume after the cup lift')
  assert.deepEqual(held[3],live[3],'A planted foot moved after the lift')
  assert.deepEqual(podium(1.38),live,'Held pose depends on render rate')
  assert.deepEqual(podium(0),held)
  assert.equal(show.start(startHeat('blue'),null,9/16).scene,scene)
})
