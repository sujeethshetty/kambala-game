import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Scene,ShaderLib,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {createShow,raceTime} from '../realism/source/show.mjs'
import {startHeat,finishLine} from '../realism/source/heat.mjs'
import {setting} from '../realism/source/setting.mjs'
import {audience} from '../realism/source/stands.mjs'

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

test('spectators on both banks keep distinct neighbours and replay the same seating',async()=>{
  const seats=await load('Seats.json')
  const make=async()=>{
    const scene=new Scene()
    scene.add((await load('Landscape.glb')).scene)
    return audience(scene,seats)
  }
  const people=await make()
  assert.deepEqual(people,await make())
  assert.ok(people.length>550)
  assert.equal(new Set(people.map(p=>p[0])).size,6)
  let repeats=0
  for(const [i,[model,x,z]] of people.entries()){
    for(const [other,u,v] of people.slice(i+1)){
      if(model!==other)continue
      const separation=Math.hypot(u-x,v-z)
      assert.ok(separation>1.7,'Identical spectators within arm’s reach')
      if(separation<2.4)repeats++
    }
  }
  assert.ok(repeats<45,repeats+' pairs wearing the same costume side by side')
})

test('the crowd keeps dyed folds, woven hems and individual skin tones in the shadow of the canopy',async()=>{
  const show=await createShow(load,undefined,true)
  const {scene}=show.start(startHeat(),null,16/9)
  const seats=scene.getObjectByName('Spectators').children
  const shader={...ShaderLib.physical,uniforms:{}}
  seats[0].material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/complexion/)
  assert.match(shader.vertexShader,/blink/,'Use a different blink clock at each seat')
  assert.match(shader.fragmentShader,/iris/,'Missing eyes on the crowd')
  assert.match(shader.fragmentShader,/hem/)
  assert.match(shader.fragmentShader,/fold/)
})

function checkFoothills(scene,compact){
  const ridge=scene.getObjectByName('Wooded foothills')
  assert.ok(ridge?.isMesh && ridge.layers.isEnabled(0),'Missing low ridge and its reflection')
  const {position,normal,color}=ridge.geometry.attributes
  const greens=Array.from({length:color.count},(_,i)=>color.getY(i))
  assert.ok(Math.max(...greens)-Math.min(...greens)>.1,'The foothills need distinct stands of trees')
  assert.ok(ridge.geometry.index.count/3<=(compact?9000:18000))
  assert.ok(position.array.every(Number.isFinite) && normal.array.every(Number.isFinite))
  const point=new Vector3()
  for(let i=0;i<position.count;i++){
    point.fromBufferAttribute(position,i)
    const end=Math.max(0,-point.z,point.z-finishLine)
    assert.ok(Math.hypot(point.x-3.2,end)>55,'Hills crossed the paddy')
  }
  const shader={...ShaderLib.lambert,uniforms:{}}
  ridge.material.onBeforeCompile(shader)
  assert.equal(shader.uniforms.sunAxis,scene.getObjectByName('Flooded lanes').material.uniforms.sunDirection)
  assert.match(shader.fragmentShader,/valleyMist/)
}

for(const compact of [false,true])test('open paddy and award architecture on '+(compact?'compact':'full')+' cameras',async()=>{
  const quality=compact?{compact,water:640,shadow:1024}:undefined
  const show=await createShow(load,quality)
  const {scene}=show.start(startHeat(),null,16/9)
  clearOpening(scene)
  checkFoothills(scene,compact)
  assert.match(scene.getObjectByName('Sky').material.fragmentShader,/fwidth\(p\)/,
    'Cloud octaves should fade at the pixel limit')
  const roof=scene.getObjectByName('Festival awnings').children[0].children[0]
  const {flex}=roof.geometry.attributes
  assert.ok(flex && roof.customDepthMaterial,'Wind needs to reach the awning and its shadow')
  assert.ok(flex.getX(0)>.3 && flex.getX(5)===0 && flex.getX(7)===0,'Pin the cloth at the eave and ridge')
  clearBank(scene,'Start_bank',0)
  clearBank(scene,'Finish_bank',finishLine)
  assert.ok(scene.getObjectByName('Near fronds')?.count>0)
  checkWaterline(show)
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

function checkWaterline(show){
  const fallen=Object.assign(startHeat(),{time:2.73,status:'disqualified'})
  fallen.red={x:25,speed:11.25}
  for(const aspect of [1,4/3,1.69,1024/600,16/9,844/390]){
    for(const after of [0,.12,.31,1.12]){
      const {camera}=show.game(fallen,after,aspect)
      const edge=new Vector3(0,-1,-1).unproject(camera)
      assert.ok(edge.y>.071,'Fall camera clipped the water at aspect '+aspect+' after '+after)
    }
  }
}

test('the full camera skips a trailing team, then restores it when looking back',async()=>{
  const show=await createShow(load,undefined,true)
  const game=startHeat()
  game.time=18
  game.red.x=172
  game.blue.x=144
  const {scene}=show.game(game,0,16/9,'Chase')
  const seat=scene.getObjectByName('Spectators').children
  for(const far of seat.filter(o=>!o.layers.isEnabled(0))){
    const near=seat.find(o=>o.layers.isEnabled(0) && o.geometry.attributes.position===far.geometry.attributes.position)
    assert.ok(near && near.geometry.attributes.normal===far.geometry.attributes.normal,
      'A change of detail must preserve the pose and lighting')
    assert.ok(far.geometry.index.count<.6*near.geometry.index.count,'Distant fans still use full meshes')
    assert.ok(far.geometry.index.array.every(index=>index<near.geometry.attributes.position.count))
  }
  const rival=scene.getObjectByName('Indigo_lead').parent
  assert.equal(rival.visible,false)
  show.game(game,0,16/9,'Head-on')
  assert.equal(rival.visible,true)
  show.start(game,null,16/9)
  assert.equal(rival.visible,true)
})

test('the finish bank and the last spectator seats follow the race distance',async()=>{
  const {scene}=await load('Landscape.glb')
  const end=scene.getObjectByName('Finish_bank')
  assert.ok(Math.abs(end.position.z+140-finishLine)<.001)
  const seats=await load('Seats.json')
  const farthest=Math.max(...seats.map(seat=>-seat[2]))
  assert.ok(farthest>finishLine && farthest<finishLine+10)
})
