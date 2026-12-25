import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {AnimationMixer, Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

function sample(scene,meshes,mixer,time) {
  mixer.setTime(time)
  scene.updateMatrixWorld(true)
  return meshes.map(mesh=>{
    const positions=mesh.geometry.attributes.position
    const vertex=new Vector3()
    const result=[]
    for(let i=0;i<positions.count;i+=19){
      mesh.getVertexPosition(i,vertex)
      mesh.localToWorld(vertex)
      assert.ok(Number.isFinite(vertex.lengthSq()) && vertex.length()<6,'Invalid skinned position')
      result.push(vertex.x,vertex.y,vertex.z)
    }
    return result
  })
}

async function verify(file) {
  assert.ok(file,'Supply the exported spectators GLB')
  const bytes=await readFile(file)
  const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
  const {scene,animations}=gltf
  const meshes=[]
  scene.traverse(o=>{if(o.isSkinnedMesh) meshes.push(o)})
  assert.equal(meshes.length,6,'One skinned mesh per spectator')
  assert.equal(animations.length,6,'One independent clip per spectator')
  const mixer=new AnimationMixer(scene)
  for(const mesh of meshes) {
    assert.equal(mesh.skeleton.bones.length,9)
    assert.ok(mesh.name.startsWith('MPFB_spectator'),'Missing adult crowd mesh')
    const faces=mesh.geometry.index.count/3
    assert.ok(faces>3500 && faces<11100,'Unexpected crowd cost '+faces)
    assert.ok(mesh.geometry.attributes.uv,'Missing fabric coordinates')
    assert.ok(mesh.geometry.attributes.color && mesh.material.vertexColors)
    assert.ok(!mesh.material.map,'Unexpected texture')
  }
  for(const clip of animations) {
    assert.ok(Math.abs(clip.duration-6)<.001,'Include the closing pose of the loop')
    mixer.clipAction(clip).play()
  }
  const first=sample(scene,meshes,mixer,0)
  const motion=[.273,.728,1.637,2.371,3.593,4.836,5.315].map(t=>sample(scene,meshes,mixer,t))
  const last=sample(scene,meshes,mixer,5.9999)
  for(const [i,points] of first.entries()) {
    assert.ok(motion.some(frame=>points.some((v,j)=>Math.abs(v-frame[i][j])>.045)),'Frozen spectator '+i)
    assert.ok(points.every((v,j)=>Math.abs(v-last[i][j])<.003),'Jump at seam '+i)
  }
  console.log(file,bytes.length,'bytes. Verified six coloured skinned meshes and six looping clips.')
}

await verify(process.argv[2])
