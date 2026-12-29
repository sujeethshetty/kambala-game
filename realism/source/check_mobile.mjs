import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3, Raycaster} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {createShow,cameraNames,finishHold} from './show.mjs'
import {screenBudget} from './input.mjs'
import {startHeat,advanceHeat,drive,cane} from './heat.mjs'

async function load(file) {
  const data=await readFile(new URL('../assets/'+file,import.meta.url))
  if(file.endsWith('.json'))return JSON.parse(data.toString())
  const bytes=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
  if(file.endsWith('.glb'))return new GLTFLoader().parseAsync(bytes,'')
  return bytes
}

function matches(frame,quality) {
  const lamp=frame.scene.children.find(o=>o.isDirectionalLight&&o.castShadow)
  assert.equal(lamp.shadow.mapSize.x,quality.shadow,'Oversized phone shadows')
  const water=frame.scene.getObjectByName('Flooded lanes')
  if(water)assert.equal(water.material.uniforms.mirrorSampler.value.image.width,quality.water,'Oversized water render')
  frame.camera.updateMatrixWorld()
  assert.ok(frame.camera.projectionMatrix.elements.every(Number.isFinite))
}

function framing(frame,quality){
  matches(frame,quality)
  const {camera,scene}=frame
  assert.ok(camera.near<=.14,'Vertical shot clips the foreground')
  const ray=new Raycaster()
  ray.setFromCamera({x:0,y:-.907},camera)
  if(frame.angle==='Trophy'){
    assert.ok(ray.intersectObject(scene.getObjectByName('Courtyard')).length,'Stage floor ends in the picture')
    const winner=scene.getObjectByName('Winner').getWorldPosition(new Vector3())
    assert.ok(Math.abs(winner.project(camera).x)<.32,'Winner outside the frame')
    return
  }
  const hit=ray.ray.intersectPlane({normal:new Vector3(0,1,0),constant:-.07},new Vector3())
  assert.ok(hit && hit.distanceTo(camera.position)>camera.near,'Water below the visible picture')
}

function mobileMeshes(scene,stage=false) {
  let triangles=0,lids=0
  scene.traverse(o=>{
    if(!o.isSkinnedMesh && o.material?.name!=='Spectator')return
    const {index,attributes,morphAttributes}=o.geometry
    const count=attributes.position.count
    assert.ok(index.array.every(i=>i<count),'Invalid lightweight mesh index')
    assert.ok(Object.values(attributes).every(a=>a.count===count),'Missing surface or joint data')
    if(morphAttributes.position)lids+=index.count/3
    if(o.isSkinnedMesh)triangles+=index.count/3
    if(o.material.name==='Spectator')assert.ok(count<1500,'Drawing the full crowd on a phone')
    if(o.material.name==='Athlete')assert.ok(attributes.uv1 && attributes.skinWeight && count>12000)
  })
  assert.equal(lids,(stage?3:6)*3858,'A mobile model lost the blink shapes')
  assert.ok(triangles<(stage?470000:585000) && triangles>230000,'Check mobile character detail, got '+triangles)
  console.log(stage?'Ceremony':'Race',triangles,'mobile character triangles')
  if(stage)return
  const water=scene.getObjectByName('Flooded lanes')
  assert.equal(water.material.uniforms.soles.value.length,20,'Do not skip mobile foot impacts')
  assert.ok(scene.getObjectByName('Lowland rice').geometry.index.count/3<60000)
  const flames=scene.getObjectByName('Oil flames')
  assert.ok(flames.count===66*16 && flames.geometry.index.count/3<=72,'Check compact oil lights')
  const skin=scene.getObjectByName('Red_runner_skin_5').material
  assert.ok(skin.normalMap.image.width===1024 && skin.map.image.width===2048,'Keep facial texture detail')
}

function raceDetail(show) {
  const game=startHeat('red',1)
  drive(game,true)
  for(let i=0;i<21;i++){
    advanceHeat(game,i*1.07)
    cane(game)
  }
  const {scene}=show.game(game,0,390/844)
  const red=scene.getObjectByName('Red_lead').parent
  const blue=scene.getObjectByName('Indigo_lead').parent
  assert.ok(red.visible && !blue.visible,'Still drawing a rival far behind the portrait camera')
  show.start(game,null,390/844)
  assert.ok(red.visible && blue.visible,'Lost the pair when going home')
  const bank=name=>scene.getObjectByName(name).children.find(m=>m.material.name==='Clay').geometry
  const middle=bank('Middle_bank')
  assert.equal(middle,bank('Return_bank'),'Keep shared landscape geometry')
  assert.ok(middle.index.count/3<53000,'Full bank detail on a small screen')
  show.update(10,844/390,'Trackside')
  const plots=scene.getObjectByName('Middle rice').children.filter(o=>o.visible)
  assert.ok(plots.length && plots.every(o=>o.boundingBox?.min.x>9.32),'Drawing rice behind the camera')
  const paddies=scene.getObjectByName('Rice').children.filter(o=>o.visible && o.name==='Paddy')
  assert.ok(paddies.length && paddies.every(o=>o.geometry.index.count/3<=24),'Full detail on distant rice')
}

function groundAtEdge(camera,view,side=false){
  camera.updateMatrixWorld()
  for(const x of [-1,1]){
    const edge=new Vector3(x,-1,-1).unproject(camera)
    assert.ok(edge.y>.071,'Looking through water in '+view+' at '+camera.aspect+' ('+edge.y+')')
    if(side)assert.ok(edge.x> -3.08,'Sliced foreground lamp in '+view+' at '+camera.aspect+' ('+edge.x+')')
  }
}

function landscapeOrbit(show,game,aspect){
  const grid=show.start(game,3,aspect).camera.clone()
  const drive=show.game({...game,status:'racing',winner:null},0,aspect,'Auto').camera.clone()
  const finish=show.game(game,0,aspect).camera.clone()
  assert.ok(grid.quaternion.angleTo(drive.quaternion)<.002,'Camera jump at launch')
  assert.ok(drive.quaternion.angleTo(finish.quaternion)<.002 && drive.position.distanceTo(finish.position)<.002,
    'Camera jump entering the finish')
  for(let i=0;i<=24;i++){
    groundAtEdge(show.start(game,3*i/24,aspect).camera,'countdown',i===24)
    groundAtEdge(show.game(game,finishHold*i/24,aspect).camera,'finish',i===0)
  }
}

function controlsClear(show,aspect,view) {
  const game=startHeat('blue',2)
  drive(game,true)
  const point=new Vector3()
  const limit=aspect<1?.815:aspect>1.9?.757:.794
  for(let step=0;step<18;step++){
    advanceHeat(game,1.5+.025*step)
    const {scene,camera}=show.game(game,0,aspect,view)
    camera.updateMatrixWorld()
    const feet=scene.getObjectByName('Flooded lanes').material.uniforms.soles.value
    for(const sole of feet.slice(0,10)){
      point.set(sole.x,sole.y,sole.z).project(camera)
      assert.ok(Math.abs(point.x)<1 && Math.abs(point.z)<1,'Player outside '+view+' at '+aspect)
      assert.ok((1-point.y)/2<limit,'Foot behind the controls in '+view+' at '+aspect)
    }
  }
}

function stageEdges(field,frame) {
  const plant=frame.scene.getObjectByName('Pavilion plants')
  assert.ok(plant?.isInstancedMesh,'Bare space beside the stage on wide phones')
  assert.ok(!field.getObjectByName('Banana plants') && !field.getObjectByName('Coconut groves'),
    'Keep the pavilion foliage off the rice field')
  const sides=new Set()
  for(let i=0;i<plant.count;i++){
    const [x,,z]=plant.instanceMatrix.array.subarray(i*16+12,i*16+15)
    assert.ok(Math.abs(x)>5 && z< -4,'Foliage crossing a stage curtain')
    sides.add(Math.sign(x))
  }
  assert.equal(sides.size,2)
}

async function testPhone() {
  const quality=screenBudget(390,844,3,true)
  const show=await createShow(load,quality)
  const game=startHeat('blue',3)
  drive(game,true)
  const field=show.start(game,null,390/844).scene
  mobileMeshes(field)
  assert.ok(!field.getObjectByName('Fine spray'),'Mist on the low tier')
  assert.ok(field.getObjectByName('Water beads'),'Missing low-tier impacts')
  raceDetail(show)
  for(const aspect of [1024/768,1180/820,568/244,844/390,16/9,768/1024,390/844]){
    for(const view of ['Auto','Chase','Trackside'])controlsClear(show,aspect,view)
    if(aspect>=1)for(const view of ['Auto','Trackside'])groundAtEdge(show.game(startHeat(),0,aspect,view).camera,view,true)
  }
  framing(show.start(game,1,390/844),quality)
  const aim=show.start(game,3,390/844).camera.clone()
  const first=show.game(game,0,390/844,'Auto').camera
  assert.ok(aim.position.distanceTo(first.position)<.006 && aim.quaternion.angleTo(first.quaternion)<.002,'Jump between portrait countdown and Auto')
  for(let i=0;i<30;i++){
    advanceHeat(game,1.07*i)
    cane(game)
    if(i%3!==0)continue
    for(const angle of cameraNames)framing(show.game(game,0,390/844,angle),quality)
  }
  assert.equal(game.status,'won')
  for(const aspect of [4/3,16/9,844/390])landscapeOrbit(show,game,aspect)
  for(let i=0;i<41;i++)framing(show.game(game,i*.08,390/844),quality)
  framing(show.game(game,finishHold+5,390/844),quality)
  mobileMeshes(show.game(game,finishHold+5,390/844).scene,true)
  const landscape=show.game(game,finishHold+5,844/390)
  matches(landscape,quality)
  stageEdges(field,landscape)
  console.log('Phone render budget applies in the race, at the finish and on stage.')
}

await testPhone()
