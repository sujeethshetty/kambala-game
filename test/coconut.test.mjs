import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptSimplifier} from 'three/addons/libs/meshopt_simplifier.module.js'
import {lighterMesh} from '../scripts/compact-mesh.mjs'
import {eveningLight} from '../realism/source/evening.mjs'

async function bank(compact) {
  const data=await readFile('realism/assets/Landscape.glb')
  const {scene}=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.length),'')
  const seen=new Set()
  await MeshoptSimplifier.ready
  scene.traverse(mesh=>{
    if(compact)lighterMesh(mesh,MeshoptSimplifier,seen)
    if(mesh.material?.name==='Brass.001')mesh.material.name='Brass'
  })
  return scene
}

function poses(meshes) {
  const matrix=new T.Matrix4()
  const keys=[]
  for(const mesh of meshes){
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix)
      const {x,y,z}=new T.Vector3().setFromMatrixPosition(matrix)
      assert.ok(y>4.8 && y<9.3,'Crown left the trunk')
      assert.ok(z< -15 || Math.abs(x-3.2)>8,'New palm in the racing lanes')
      keys.push([x,y,z].map(p=>p.toFixed(2)).join('/'))
    }
  }
  return keys.sort()
}

function countTriangles(meshes) {
  return meshes.reduce((total,m)=>total+m.geometry.index.count/3*m.count,0)
}

for(const compact of [false,true])test('Coconut landmarks, animation and budget on '+(compact?'phones':'desktop'),async()=>{
  const {coconutPalms}=await import('../realism/source/coconut.mjs')
  const landscape=await bank(compact)
  const palm=bank=>landscape.getObjectByName(bank).children.find(node=>node.material.name==='Palm')
  const roof=palm('Start_bank')
  const wood=landscape.getObjectByName('Start_bank').children.find(o=>o.material.name==='Timber')
  const initial=wood.geometry.index.count
  const travel=coconutPalms(landscape,compact)
  assert.throws(()=>travel(NaN))
  assert.ok(wood.geometry.index.count<initial && wood.geometry.index.count>150,'Keep the rail and hut timber')
  assert.ok(roof.geometry.boundingBox.max.y>6)
  assert.equal(palm('Middle_bank').geometry,palm('Return_bank').geometry)
  const hut=landscape.getObjectByName('Thatched roof')?.geometry
  assert.ok(hut?.index.count>3000)
  assert.equal(hut.attributes.position.count,new Set(hut.index.array).size,'Unused crown vertices in the roof buffer')
  assert.ok(hut.boundingBox.max.y<3.1)
  const leaves=landscape.children.filter(m=>m.isInstancedMesh)
  assert.equal(leaves.length,2)
  travel(-2)
  const initialCount=leaves[0].count
  const locations=poses(leaves)
  assert.equal(new Set(locations).size,19,'Check palm positions along the banks')
  assert.ok(initialCount>=7,'Missing home detail')
  assert.ok(countTriangles(leaves)<(compact?123000:226000))
  const {flex,color}=leaves[0].geometry.attributes
  assert.ok(flex.array.some(x=>x===0) && flex.array.some(x=>x>231),'Wind must bend tips only')
  assert.ok(color.array.every(Number.isFinite) && flex.count===color.count)
  travel(166)
  assert.ok(leaves[0].count<initialCount)
  assert.deepEqual(poses(leaves),locations)
  travel(-2)
  assert.equal(leaves[0].count,initialCount)
  assert.deepEqual(poses(leaves),locations)
  const water=new T.Mesh(new T.PlaneGeometry(),new T.ShaderMaterial({uniforms:{time:{value:1}}}))
  water.name='Flooded lanes'
  const scene=new T.Scene()
  scene.add(landscape,water)
  eveningLight(scene,true,compact)
  const stem={...T.ShaderLib.physical,uniforms:{}}
  roof.material.onBeforeCompile(stem)
  assert.match(stem.fragmentShader,/barkFibre/)
  for(const m of [leaves[0].material,leaves[0].customDepthMaterial]){
    const shader={...T.ShaderLib.lambert,uniforms:{}}
    m.onBeforeCompile(shader)
    assert.equal(shader.uniforms.breeze,water.material.uniforms.time)
    assert.ok(shader.vertexShader.includes('instanceMatrix'))
  }
})
