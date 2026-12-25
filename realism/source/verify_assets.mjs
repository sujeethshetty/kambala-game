import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {AnimationMixer, Vector3, Box3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

function sample(g,mixer,t) {
  mixer.setTime(t)
  g.scene.updateMatrixWorld(true)
  const box=new Box3()
  const p=new Vector3()
  let checksum=0
  g.scene.traverse(o=>{
    if (!o.isSkinnedMesh) return
    for(let i=0;i<o.geometry.attributes.position.count;i+=53) {
      o.getVertexPosition(i,p)
      o.localToWorld(p)
      assert.ok([p.x,p.y,p.z].every(Number.isFinite),'Nonfinite animated vertex')
      checksum+=p.z*p.y+p.x
      box.expandByPoint(p)
    }
  })
  assert.ok(box.min.y>-.1 && box.max.y<3.2 && box.max.y>1.41, JSON.stringify({t,box}))
  return checksum
}

function stageSkin(meshes) {
  const parts=meshes.filter(m=>m.material.name==='Stage skin')
  assert.equal(parts.length,5,'No painted anatomy for face, palms and feet')
  for(const obj of parts){
    const {position,color,uv1}=obj.geometry.attributes
    assert.ok(uv1?.count===position.count && uv1.array.every(Number.isFinite),'Stage makeup lost skin coordinates')
    assert.equal(color.itemSize,4,'Missing pigment mask')
    if(!obj.name.includes('face'))continue
    let bare=0,wash=0,accent=0
    for(let i=0;i<color.count;i++) {
      const v=color.getW(i)
      if(v<.12)bare++
      if(v>.18 && v<.81)wash++
      if(v>.83)accent++
    }
    assert.ok(bare>90 && wash>160 && accent>300,'Missing layers of makeup')
  }
}

async function check(file) {
  const bytes=await readFile(file)
  const g=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
  const meshes=[]
  g.scene.traverse(obj=>{if(obj.isMesh)meshes.push(obj)})
  assert.ok(meshes.length)
  for(const part of meshes){
    assert.ok(!part.material.map && part.geometry.attributes.color?.count===part.geometry.attributes.position.count,
      'Missing vertex colours on '+part.name+' in '+file)
  }
  const labels=new Set(meshes.map(o=>o.material.name.split('.')[0]))
  if(/(Red|Indigo)\.glb$/.test(file)) {
    for(const surface of ['Buffalo','Skin','Timber','Horn','Weave','Brass','Eyes','Fibres','Nasal cavity','Hoof wall']){
      assert.ok(labels.has(surface),'Missing surface group '+surface)
    }
  }
  if(file.endsWith('Dance.glb')){
    stageSkin(meshes)
    assert.ok(g.scene.getObjectByName('GazeL')?.isBone && g.scene.getObjectByName('GazeR')?.isBone,'No gaze in export')
    assert.ok(labels.has('Wool') && labels.has('Groom'),'No tassels or hair in '+file)
    assert.ok(labels.has('Tear film') && labels.has('Cornea'),'Missing eye layers in '+file)
  }
  if(file.endsWith('Landscape.glb'))assert.ok(labels.has('Clay') && labels.has('Palm'),'Untextured field')
  if(file.endsWith('Pavilion.glb')){
    for(const name of ['Timber','Silk','Brass','Wicks','Clay'])assert.ok(labels.has(name),'Stage missing '+name)
  }
  for(const mesh of meshes){
    const role=mesh.material.name.split('.')[0]
    if(!['Buffalo','Timber','Clay','Skin','Weave','Brass','Horn','Palm','Silk','Wool','Athlete','Muzzle','Stage skin'].includes(role))continue
    const uv=mesh.geometry.attributes.uv
    assert.ok(uv && uv.count===mesh.geometry.attributes.position.count && uv.array.every(Number.isFinite),'Missing material coordinates')
  }
  let faces=0
  for (const mesh of meshes) faces+=(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3
  console.log(file,bytes.length,'bytes',faces,'triangles',meshes.length,'meshes',g.animations.map(a=>a.duration))
  if (/Pavilion|Landscape/.test(file)) return
  const race=/Red|Indigo/.test(file)
  if(race || /Champion|Dance/.test(file)) {
    const lids=meshes.filter(o=>o.morphTargetDictionary?.Blink!==undefined)
    assert.equal(new Set(lids.map(o=>o.parent)).size,race?3:1,'One set of eyelids for each actor')
    assert.ok(lids.every(o=>o.parent.name.endsWith('upper_lids')),'Merged lashes lost the blink control')
    for(const eye of lids) {
      const morph=eye.geometry.morphAttributes.position
      assert.equal(morph.length,2)
      const span=eye.geometry.boundingBox.max.y-eye.geometry.boundingBox.min.y
      const travel=morph.map(target=>target.array.reduce((m,n)=>Math.max(m,Math.abs(n)),0))
      assert.ok(travel[0]>.08*span && travel[1]>.17*span && travel[1]>travel[0],'Lid movement outside eye scale '+eye.name)
    }
  }
  const mixer=new AnimationMixer(g.scene)
  assert.ok(g.animations.length>0 && meshes.every(o=>o.isSkinnedMesh),'Missing skin')
  for(const clip of g.animations) {
    assert.ok(Math.abs(clip.duration-(race?40/24:6))<.002,'Clip trimmed incorrectly')
    mixer.clipAction(clip).play()
  }
  const poses=[0,.24,.43,.79,1.13,1.419,2.5,3.67,5.33].map(t=>sample(g,mixer,t))
  assert.ok(Math.max(...poses)-Math.min(...poses)>1,'No movement')
  if (race) assert.ok(Math.abs(poses[0]-sample(g,mixer,40/24))<.08,'Broken stride loop')
}

const assets=process.argv.slice(2)
assert.ok(assets.length)
for (const file of assets) await check(resolve(file))
