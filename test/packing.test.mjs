import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {ZSTDDecoder} from 'three/addons/libs/zstddec.module.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptSimplifier} from 'three/addons/libs/meshopt_simplifier.module.js'
import {unpackModel,unpackAsset} from '../scripts/asset-bytes.mjs'
import {lighterMesh} from '../scripts/compact-mesh.mjs'

function decode(decoder,file) {
  return decoder.decode(new Uint8Array(readFileSync(new URL('../'+file,import.meta.url))))
}

function meshes(asset) {
  const items=[]
  asset.scene.traverse(object=>{if(object.isMesh)items.push(object)})
  return items
}

function compare(a,b) {
  assert.equal(a.name,b.name)
  assert.equal(a.material.name,b.material.name)
  const left=a.geometry,right=b.geometry
  assert.deepEqual(left.index.array,right.index.array)
  assert.deepEqual(Object.keys(left.attributes),Object.keys(right.attributes))
  for(const [tag,attr] of Object.entries(left.attributes)){
    assert.equal(attr.normalized,right.attributes[tag].normalized)
    assert.deepEqual(attr.array,right.attributes[tag].array)
  }
  for(const [key,variants] of Object.entries(left.morphAttributes)){
    assert.deepEqual(variants.map(v=>v.array),right.morphAttributes[key].map(v=>v.array))
  }
}

async function compareMobile(raw,baked) {
  const parse=bytes=>new GLTFLoader().parseAsync(bytes.buffer,'')
  const original=await parse(raw),compact=await parse(baked)
  const seen=new Set()
  original.scene.traverse(object=>lighterMesh(object,MeshoptSimplifier,seen))
  const a=meshes(original),b=meshes(compact)
  assert.equal(a.length,b.length)
  a.forEach((mesh,i)=>compare(mesh,b[i]))
  assert.deepEqual(original.animations.map(a=>a.tracks),compact.animations.map(a=>a.tracks))
}

test('every shipped desktop asset is lossless and all nine phone models match runtime simplification',async()=>{
  const decoder=new ZSTDDecoder()
  await Promise.all([decoder.init(),MeshoptSimplifier.ready])
  const files=readdirSync(new URL('../dist/generated/',import.meta.url)).filter(n=>n.endsWith('.bin'))
  const inputs=readdirSync(new URL('../public/assets/',import.meta.url))
  assert.equal(inputs.length,20)
  assert.equal(files.length,29)
  for(const input of inputs){
    const name=input.slice(0,-4)
    const source=decode(decoder,'public/assets/'+input)
    const original=name.endsWith('.glb')?unpackModel(source):source
    const asset=prefix=>unpackAsset(name,decode(decoder,'dist/generated/'+files.find(n=>n.startsWith(prefix))))
    const actual=asset(name+'.desktop.')
    assert.equal(actual.byteLength,actual.buffer.byteLength)
    assert.ok(Buffer.from(actual).equals(original),name+' changed')
    if(name.endsWith('.glb'))await compareMobile(original,asset(name+'.compact.'))
  }
})

test('reject invalid asset lengths, unsupported names and malformed model headers',()=>{
  assert.throws(()=>unpackAsset('Iris.tex',new Uint8Array(13)))
  assert.throws(()=>unpackAsset('Preview.wav',new Uint8Array(40)))
  assert.throws(()=>unpackAsset('Red.glb',new Uint8Array(28)))
  assert.throws(()=>unpackAsset('../Red.glb',new Uint8Array(16)))
})
