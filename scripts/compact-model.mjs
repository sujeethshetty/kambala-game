import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptSimplifier} from 'three/addons/libs/meshopt_simplifier.module.js'
import {lighterMesh} from './compact-mesh.mjs'

function bounds(attr,bytes) {
  const columns=attr.min.length
  if(bytes.length!==4*columns*attr.count || attr.componentType!==5126)throw Error('Unsupported bounds')
  const samples=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
  for(let column=0;column<columns;column++){
    let lo=Infinity,hi=-Infinity
    for(let i=column;i<samples.length;i+=columns){
      lo=Math.min(lo,samples[i])
      hi=Math.max(hi,samples[i])
    }
    attr.min[column]=lo
    attr.max[column]=hi
  }
}

function vertices(attr,old,count,map) {
  const stride=old.length/attr.count
  if(!Number.isInteger(stride)||map.length>attr.count||map.length<count)throw Error('Invalid vertex map')
  const data=Buffer.alloc(stride*count)
  for(let i=0;i<map.length;i++){
    if(map[i]<count)data.set(old.subarray(i*stride,i*stride+stride),map[i]*stride)
  }
  attr.count=count
  if(attr.min)bounds(attr,data)
  return data
}

function reduce(json,views,refs,mesh,prim,map) {
  const {index,attributes}=mesh.geometry
  // Two buffaloes can share the original indices and need different trimmed ones.
  if(refs[prim.indices]>1){
    refs[prim.indices]--
    const copy={...json.accessors[prim.indices]}
    copy.bufferView=json.bufferViews.push({...json.bufferViews[copy.bufferView]})-1
    prim.indices=json.accessors.push(copy)-1
  }
  const attr=json.accessors[prim.indices]
  attr.count=index.count
  views[attr.bufferView]=Buffer.from(index.array.buffer,index.array.byteOffset,index.array.byteLength)
  for(const id of Object.values(prim.attributes)){
    const vertex=json.accessors[id]
    const k=vertex.bufferView
    views[k]=vertices(vertex,views[k],attributes.position.count,map)
  }
}

function writeGLB(json,views) {
  let cursor=0
  const parts=[]
  for(const [i,data] of views.entries()){
    const pad=(4-data.length%4)%4
    json.bufferViews[i].byteOffset=cursor
    json.bufferViews[i].byteLength=data.length
    parts.push(data,Buffer.alloc(pad))
    cursor+=data.length+pad
  }
  json.buffers[0].byteLength=cursor
  const text=Buffer.from(JSON.stringify(json))
  const chunk=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)])
  const header=Buffer.alloc(20),bin=Buffer.alloc(8)
  header.write('glTF')
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(28+chunk.length+cursor,8)
  header.writeUInt32LE(chunk.length,12)
  header.write('JSON',16)
  bin.writeUInt32LE(cursor,0)
  bin.write('BIN',4)
  return Buffer.concat([header,chunk,bin,...parts])
}

export async function compactModel(bytes) {
  if(!(bytes instanceof Uint8Array)||bytes.byteLength!==bytes.buffer.byteLength)throw Error('Expected complete GLB')
  await MeshoptSimplifier.ready
  const {scene,parser}=await new GLTFLoader().parseAsync(bytes.buffer,'')
  const {json,associations}=parser
  if(json.accessors.some((a,i)=>a.byteOffset||a.bufferView!==i||json.bufferViews[i].byteStride))throw Error('Expected tightly packed game models')
  const src=bytes.subarray(new DataView(bytes.buffer).getUint32(12,true)+28)
  const views=json.bufferViews.map(v=>src.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength))
  const refs=new Uint32Array(views.length)
  for(const part of json.meshes)for(const prim of part.primitives)refs[prim.indices]++
  const seen=new Set()
  scene.traverse(mesh=>{
    const map=lighterMesh(mesh,MeshoptSimplifier,seen)
    if(!map)return
    const {meshes,primitives}=associations.get(mesh)
    reduce(json,views,refs,mesh,json.meshes[meshes].primitives[primitives],map)
  })
  return writeGLB(json,views)
}
