import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {AnimationMixer,Scene,Quaternion,Vector3,ShaderLib} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {stageDetails} from '../realism/source/stage.mjs'

async function dancer(name){
  const raw=await readFile(new URL('../realism/assets/'+name+'.glb',import.meta.url))
  const model=await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),'')
  const mixer=new AnimationMixer(model.scene)
  mixer.clipAction(model.animations[0]).play()
  const bone=key=>model.scene.getObjectByName(key)
  const wool=model.scene.getObjectsByProperty('isMesh',true).find(part=>part.material.name==='Wool')
  return {model,mixer,bone,wool}
}

function checkRig({bone,wool}){
  const paint={...ShaderLib.physical,uniforms:{}}
  bone('Dancer_face').material.onBeforeCompile(paint)
  assert.match(paint.fragmentShader,/shellEdge/,'Smooth stage face contour')
  assert.doesNotMatch(paint.vertexShader+paint.fragmentShader,/\\n/,'Invalid GLSL line break')
  if(bone('CrimsonDance'))assert.ok(bone('Plume backing')?.isMesh,'Crown lacks lining')
  const strand=bone('Garland swing')
  assert.ok(strand?.parent===bone('Chest'),'Chest must anchor the garland')
  assert.ok(wool.skeleton.bones.includes(strand),'Loose wool must follow its own joint')
  const {skinIndex}=wool.geometry.attributes
  assert.ok(skinIndex.array.includes(wool.skeleton.bones.indexOf(strand)))
  assert.ok(skinIndex.array.every(code=>code<wool.skeleton.bones.length))
  assert.ok(bone('Left pendant')?.parent?.parent===bone('Head'),'Left pendant anchor')
  assert.ok(bone('Right pendant')?.parent?.parent===bone('Head'),'Right pendant anchor')
}

function pose(actors,sample,time){
  for(const {mixer} of actors)mixer.setTime(time)
  sample(time)
  return actors.flatMap(({bone})=>['Pleat0','Pleat8','Train','Garland swing','Left pendant','Right pendant'].flatMap(n=>bone(n).quaternion.toArray()))
}

test('the skirts and garlands move after a turn without changing the choreography',async()=>{
  const actors=await Promise.all(['CrimsonDance','EmeraldDance'].map(dancer))
  const scene=new Scene()
  scene.add(...actors.map(a=>a.model.scene))
  const [red,green]=actors.map(actor=>actor.model)
  assert.throws(()=>stageDetails(scene,red,green,'mobile'),/stage/i)
  const sample=stageDetails(scene,red,green,false)
  actors.forEach(checkRig)
  const border=scene.getObjectByName('Flower canopy')
  assert.ok(border?.isInstancedMesh && border.count<700)
  for(const a of actors){
    const fixed=['Hips','Chest','Head','FootL','FootR','PalmL','PalmR']
    const matrices=()=>fixed.map(k=>a.bone(k).matrixWorld.clone())
    a.mixer.setTime(3.28)
    scene.updateMatrixWorld(true)
    const initial=matrices()
    const panel=a.bone('Pleat0').quaternion.clone()
    const train=a.bone('Train').quaternion.clone()
    sample(3.28)
    scene.updateMatrixWorld(true)
    assert.deepEqual(matrices(),initial)
    assert.ok(panel.angleTo(a.bone('Pleat0').quaternion)>.045,'Rigid pendant panel')
    assert.ok(train.angleTo(a.bone('Train').quaternion)>.045,'Rigid back sash')
    assert.ok(a.bone('Garland swing').quaternion.angleTo(new Quaternion())>.02,'Rigid garland')
  }
  actors.forEach(actor=>checkMotion(actor,sample))
  const reference=pose(actors,sample,2.41)
  pose(actors,sample,5.91)
  assert.deepEqual(pose(actors,sample,2.41),reference)
  assert.deepEqual(pose(actors,sample,2.41),reference)
  assert.throws(()=>sample(NaN))
  assert.throws(()=>sample(-1))
  assert.throws(()=>sample(6.1))
})

function checkMotion({mixer,bone},sample){
  let maximum=0,past=0,pendant=0
  const previous=new Quaternion()
  for(let i=0;i<144;i++){
    mixer.setTime(i/24)
    const hem=bone('Pleat3')
    const start=new Vector3(0,.49,0).applyQuaternion(hem.quaternion)
    sample(i/24)
    const shift=start.distanceTo(new Vector3(0,.49,0).applyQuaternion(hem.quaternion))
    maximum=Math.max(maximum,shift)
    if(i>=108)past=Math.max(past,shift)
    const drop=bone('Left pendant').quaternion
    pendant=Math.max(pendant,previous.angleTo(drop))
    previous.copy(drop)
  }
  assert.ok(maximum>.052 && maximum<.16,'Skirt follow-through outside the fitted movement range')
  assert.ok(past>.018,'Held trophy pose has no fabric motion')
  assert.ok(pendant>.01 && pendant<.28,'Pendant should move smoothly')
}
