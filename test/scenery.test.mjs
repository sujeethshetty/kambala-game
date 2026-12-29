import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {createShow,raceTime} from '../realism/source/show.mjs'
import {startHeat,finishLine} from '../realism/source/heat.mjs'
import {setting} from '../realism/source/setting.mjs'

async function load(file){
  const data=await readFile(new URL('../realism/assets/'+file,import.meta.url))
  if(file.endsWith('json'))return JSON.parse(data.toString('utf8'))
  const bytes=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
  if(!file.endsWith('.glb'))return bytes
  return new GLTFLoader().parseAsync(bytes,'')
}

function clearBank(scene,name,z){
  const bank=scene.getObjectByName(name)
  assert.ok(bank && !bank.children.some(m=>m.material.name==='Banner'),'Team flags left in '+name)
  for(const kind of ['Timber','Weave','Brass']){
    const geo=bank.children.find(m=>m.material.name===kind).geometry
    const p=geo.attributes.position
    const remains=geo.index.array.some(i=>kind==='Weave'?p.getY(i)>3:
      Math.abs(p.getZ(i)+bank.position.z-z)<.113 && (Math.abs(p.getX(i)+4.95)<.113||Math.abs(p.getX(i)-10.82)<.113))
    assert.ok(!remains,kind+' from a flagpole or standard at '+name)
    if(kind!=='Brass')assert.ok(geo.index.count>300,'Missing fencing on '+name)
  }
}

function clearOpening(scene){
  const title=setting(scene)
  try{
    title.enter()
    title.wave(.5)
    const group=scene.getObjectByName('Festival entrance')
    assert.equal(group.children.filter(m=>m.isGroup).length,0,'Flag or pole in team selection')
    assert.equal(group.children.filter(m=>m.isPointLight).length,2)
  }finally{
    title.leave()
    title.dispose()
  }
}

function joinery(award,compact){
  const old=award.getObjectByName('Laterite_platform001_1').geometry
  const pos=old.attributes.position
  assert.ok(!old.index.array.some(i=>pos.getZ(i)<-2.33 && pos.getY(i)<2),'Old curtain tie floating behind the cup')
  const columns=award.getObjectByName('Carved timber pillars')
  const entry=award.getObjectByName('Carved doorway')
  const screens=award.getObjectByName('Courtyard screens')
  const porch=award.getObjectByName('Tiled courtyard')
  assert.ok(porch?.isMesh && screens.count===2)
  const objects=[columns,entry,screens,porch]
  let faces=0
  for(const mesh of objects){
    const g=mesh.geometry
    assert.ok(g.attributes.position.array.every(Number.isFinite))
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
    faces+=g.index.count*(mesh.count||1)/3
  }
  assert.ok(faces<(compact?45000:82000),'Pavilion detail budget exceeded')
}

for(const compact of [false,true])test('open paddy and award architecture on '+(compact?'compact':'full')+' cameras',async()=>{
  const quality=compact?{compact,water:640,shadow:1024}:undefined
  const show=await createShow(load,quality)
  const {scene}=show.start(startHeat(),null,16/9)
  clearOpening(scene)
  clearBank(scene,'Start_bank',0)
  clearBank(scene,'Finish_bank',finishLine)
  assert.ok(scene.getObjectByName('Near fronds')?.count>0)
  const award=show.update(raceTime+2,16/9).scene
  assert.equal(award.getObjectByName('Hanging brass lamps')?.count,4)
  assert.equal(award.getObjectByName('Carved timber pillars')?.count,4)
  assert.ok(award.getObjectByName('Courtyard screens')?.isMesh,'No depth behind the stage')
  joinery(award,compact)
  const camera=show.update(raceTime,compact?390/844:16/9).camera
  camera.updateMatrixWorld()
  for(const side of [-1,1]){
    const edge=new Vector3(side*3.87,.26,compact?-1.494:1.59).project(camera)
    assert.ok(Math.abs(edge.x)<1,'Opening shot cuts off the carved posts')
  }
  assert.ok(award.getObjectByName('Flower chains')?.count>170,'No hand tied flowers along the canopy')
  assert.ok(award.getObjectByName('Leaf festoons')?.isInstancedMesh)
})

test('the finish bank and the last spectator seats follow the race distance',async()=>{
  const {scene}=await load('Landscape.glb')
  const end=scene.getObjectByName('Finish_bank')
  assert.ok(Math.abs(end.position.z+140-finishLine)<.001)
  const seats=await load('Seats.json')
  const farthest=Math.max(...seats.map(seat=>-seat[2]))
  assert.ok(farthest>finishLine && farthest<finishLine+10)
})
