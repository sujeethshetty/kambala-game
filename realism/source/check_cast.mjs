import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Vector3,Box3} from 'three'

function moistureLayers(skin,models,name) {
  const tint=skin.geometry.attributes.color
  let damp=0,dry=0
  for(let i=0;i<tint.count;i++){
    if(tint.getW(i)<.68)damp++
    if(tint.getW(i)>.94)dry++
  }
  assert.ok(tint.itemSize===4 && damp>75 && dry>tint.count*.4,'Missing oil distribution on '+name)
  const moisture=models.find(o=>o.material.name==='Sweat')
  const tear=models.find(o=>o.material.name==='Tear film')
  assert.ok(moisture?.isSkinnedMesh && moisture.geometry.attributes.position.count>2700,'No sweat on '+name)
  assert.ok(tear?.isSkinnedMesh && tear.geometry.index.count>1800,'Missing clear eye surface on '+name)
  const lids=tear.geometry.attributes.uv1
  for(let j=0;j<lids.count;j++)assert.ok(lids.getX(j)>.87 && lids.getY(j)>.87,'Eye opacity region')
}

function expression(skin,models) {
  const jaw=skin.skeleton.bones.findIndex(b=>b.name==='Jaw')
  assert.ok(jaw>=0 && skin.skeleton.bones[jaw].parent.name.startsWith('Head'),'Unbound jaw')
  const {skinIndex,skinWeight}=skin.geometry.attributes
  let movement=0,blend=0
  for(let i=0;i<skinIndex.array.length;i++){
    if(skinIndex.array[i]!==jaw)continue
    const w=skinWeight.array[i]
    if(w>.86)movement++
    if(w>.11 && w<.75)blend++
  }
  assert.ok(movement>200 && blend>120,'Check jaw, lip and cheek weights')
  const uv=skin.geometry.attributes.uv1
  let seam=0
  for(let i=0;i<uv.count;i++){
    const offset=Math.abs(uv.getY(i)-.5167)
    if(offset<.004 || offset>.0115 || uv.getX(i)<.9111 || uv.getX(i)>.9128)continue
    const slot=skinIndex.array.subarray(4*i,4*i+4).indexOf(jaw)
    assert.ok(slot>=0 && skinWeight.array[i*4+slot]>.69,'Lower lip pinned to upper lip')
    seam++
  }
  assert.ok(seam>4,'Missing lip edge')
  const enamel=models.find(o=>o.material.name.split('.')[0]==='Enamel')
  assert.ok(enamel?.isSkinnedMesh && enamel.geometry.attributes.position.count>80,'Missing dental arch')
  const range=new Box3().setFromBufferAttribute(enamel.geometry.attributes.position).getSize(new Vector3())
  assert.ok(range.x>.045 && range.x<.058 && range.y<.016 && range.y>.013,'Teeth out of scale')
  const inside=models.find(o=>o.material.name==='Inner lip')
  assert.ok(inside?.isSkinnedMesh && inside.geometry.attributes.position.count>900,'Light leaking into the mouth')
  const palate=new Box3().setFromBufferAttribute(inside.geometry.attributes.position).getSize(new Vector3())
  assert.ok(palate.x<.105 && palate.y<.115 && palate.z<.155,'Mouth mask extends beyond the face')
  return range
}

async function check(name) {
  assert.ok(['Red','Indigo','Champion','BlueChampion'].includes(name),'Unknown performer')
  const root=new URL('../assets/',import.meta.url)
  const raw=await readFile(new URL(name+'.glb',root))
  const actor=await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),'')
  const models=[]
  actor.scene.traverse(o=>{if(o.isMesh)models.push(o)})
  const skin=models.find(o=>o.material.name==='Athlete')
  assert.ok(skin?.isSkinnedMesh,'No fitted MPFB runner in '+name)
  const eye=models.find(o=>o.material.name==='Cornea')
  for(const layer of [skin,eye]){
    const uv=layer?.geometry.attributes.uv1
    assert.ok(uv && uv.count===layer.geometry.attributes.position.count && uv.array.every(Number.isFinite),'Unmapped '+layer?.name)
    const box=new Box3().setFromBufferAttribute(layer.geometry.attributes.position)
    assert.ok(box.min.y>-.025 && box.max.y>1.55)
  }
  const iris=await readFile(new URL('Iris.tex',root))
  assert.equal(iris.length,4+iris.readUInt32LE(0)**2*4,'Outer eye membrane lost its alpha channel')
  assert.ok(iris[4+4*(950*1024+956)+3]<64,'Opaque outer eye')
  const p=skin.geometry.attributes.position
  const tris=skin.geometry.index.array
  let covered=0
  for(let i=0;i<tris.length;i+=3){
    const h=p.getY(tris[i])
    if(h>.821 && h<.96)covered++
  }
  assert.equal(covered,0,'Exposed skin inside the waist wrap')
  moistureLayers(skin,models,name)
  const teeth=expression(skin,models)
  const n=skin.geometry.attributes.position.count
  assert.ok(n>=28000 && n<95000,'Actor budget '+n)
  const hair=models.find(o=>o.material.name==='Groom')
  assert.ok(hair?.geometry.attributes.position.count>11000,'Missing strand silhouette')
  const cloth=models.find(o=>o.name.includes('runner_skin') && o.material.name==='Weave')
  if(name==='Red'||name==='Indigo'){
    assert.ok(cloth,'Missing team cloth')
    const {position,color}=cloth.geometry.attributes
    let red=0,blue=0
    for(let i=0;i<position.count;i++){
      if(position.getY(i)<1.66)continue
      red+=color.getX(i)
      blue+=color.getZ(i)
    }
    assert.ok(name==='Red'?red>blue*1.5:blue>red*1.5,'Team headcloth does not match '+name)
  }
  for(const joint of ['Thorax','DeltoidL','ElbowL','ElbowR','PalmR','FootL','Head']){
    assert.ok(skin.skeleton.bones.some(b=>b.name.split('_')[0]===joint),'Unbound '+joint)
  }
  const extent=new Box3().setFromBufferAttribute(eye.geometry.attributes.position).getSize(new Vector3())
  assert.ok(extent.x<.119 && extent.x>.075 && extent.y<.048,'Eye proportions')
  console.log(name,n,'MPFB vertices, head, wet eyes and fitted arms verified')
  return teeth
}

assert.ok(process.argv.length>2,'Pass at least one runner or winner')
const arches=new Map()
for(const name of process.argv.slice(2))arches.set(name,await check(name))
for(const [athlete,champ] of [['Red','Champion'],['Indigo','BlueChampion']]){
  if(arches.has(athlete) && arches.has(champ))assert.ok(arches.get(athlete).distanceTo(arches.get(champ))<.00005,'Smile stretched the teeth')
}
