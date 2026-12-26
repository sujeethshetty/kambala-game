import * as T from 'three'
import {trunks} from './coconut-trunk.mjs'
import {crown} from './coconut-leaves.mjs'

// The Blender export batches the stumps with the fence and fruit with the
// fronds. Both silhouettes vary per bank, including the mirrored middle run.
function centers(geo,select) {
  const {position:p,color:c}=geo.attributes
  const point=new T.Vector3(),clusters=[]
  for(let i=0;i<p.count;i++){
    if(!select(c,p,i))continue
    point.fromBufferAttribute(p,i)
    const match=clusters.find(box=>box.distanceToPoint(point)<1.14)
    if(match)match.expandByPoint(point)
    else clusters.push(new T.Box3(point.clone(),point.clone()))
    if(clusters.length>12)throw Error('Unexpected palm clusters in field')
  }
  return clusters.map(box=>box.getCenter(new T.Vector3()))
}

function bark(c,i) {
  return Math.abs(c.getZ(i)-.03)<.003 && c.getX(i)<.12
}

function thin(geometry,keep) {
  const idx=geometry.index.array
  const clean=[]
  for(let i=0;i<idx.length;i+=3){
    if(keep(geometry.attributes.color,idx[i]))clean.push(idx[i],idx[i+1],idx[i+2])
  }
  geometry.setIndex(clean)
}

// Keep only the eave vertices in the GPU buffers as well as in the index.
function thatch(geometry) {
  thin(geometry,(c,i)=>c.getX(i)>.38)
  if(!geometry.index.count)return null
  const indices=geometry.index.array
  const vertices=Array.from(new Set(indices))
  const map=new Map(vertices.map((n,i)=>[n,i]))
  for(const [key,src] of Object.entries(geometry.attributes)){
    const data=src.array.slice(0,vertices.length*src.itemSize)
    const dst=new T.BufferAttribute(data,src.itemSize,src.normalized)
    vertices.forEach((v,i)=>dst.copyAt(i,src,v))
    geometry.setAttribute(key,dst)
  }
  geometry.setIndex(Array.from(indices,i=>map.get(i)))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

function replace(wood,leaves,compact) {
  const feet=centers(wood,(c,p,i)=>p.getY(i)<-.045 && bark(c,i))
  const tops=centers(leaves,(c,_p,i)=>c.getX(i)>.32 && c.getX(i)<.35)
  if(!feet.length || feet.length!==tops.length)throw Error('Missing palm roots or fruit')
  const markers=feet.map(foot=>{
    const distance=top=>(foot.x-top.x)**2+(foot.z-top.z)**2
    const top=tops.reduce((a,b)=>distance(a)<distance(b)?a:b)
    if(distance(top)>4)throw Error('Palm canopy detached from trunk')
    return {foot,top}
  })
  thin(wood,(c,i)=>!bark(c,i))
  return {markers,stems:trunks(markers,compact),roof:thatch(leaves)}
}

function plant(bank,palm,cache,trees,compact) {
  const wood=bank.children.find(obj=>obj.material?.name==='Timber')
  if(!wood?.geometry)throw Error('Field requires exported timber')
  const source=palm.geometry
  if(!cache.has(source))cache.set(source,replace(wood.geometry,source,compact))
  const {markers,stems,roof}=cache.get(source)
  if(roof){
    const hut=new T.Mesh(roof,palm.material.clone())
    hut.name='Thatched roof'
    hut.material.name='Thatch'
    hut.receiveShadow=hut.castShadow=true
    bank.add(hut)
  }
  palm.geometry=stems
  for(const marker of markers){
    const position=marker.top.clone().applyMatrix4(bank.matrix)
    const angle=position.x*2.613+position.z*.367
    const size=.962+.103*Math.cos(4.82*angle)
    const tilt=new T.Euler(.104*Math.cos(3.5*angle),angle,.17*Math.sin(1.83*angle),'YXZ')
    const matrix=new T.Matrix4().makeRotationFromEuler(tilt)
    matrix.scale(new T.Vector3(size,.94+.142*Math.sin(2.19*angle),size*1.067)).setPosition(position)
    const tint=new T.Color(1+.21*Math.cos(angle),.93+.176*Math.sin(angle),1)
    trees.push({matrix,tint,z:position.z})
  }
}

function batches(landscape,trees,compact) {
  const material=new T.MeshLambertMaterial({name:'Coconut leaves',vertexColors:true,side:T.DoubleSide})
  const meshes=[true,false].map(near=>{
    const mesh=new T.InstancedMesh(crown(compact,near),material,trees.length)
    mesh.name=near?'Near fronds':'Distant fronds'
    mesh.receiveShadow=true
    mesh.castShadow=near
    mesh.frustumCulled=false
    landscape.add(mesh)
    return mesh
  })
  return z=>{
    if(!Number.isFinite(z))throw RangeError('Invalid palm viewpoint')
    const reach=compact?31:39
    if(trees.every(t=>t.near===(Math.abs(t.z-z)<reach)))return
    for(const m of meshes)m.count=0
    for(const tree of trees){
      tree.near=Math.abs(tree.z-z)<reach
      const mesh=meshes[tree.near?0:1]
      mesh.setMatrixAt(mesh.count,tree.matrix)
      mesh.setColorAt(mesh.count++,tree.tint)
    }
    for(const m of meshes){
      m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=true
      m.visible=m.count>0
    }
  }
}

export function coconutPalms(landscape,compact=false) {
  if(!landscape?.isObject3D || typeof compact!=='boolean')throw TypeError('Missing coconut banks')
  const trees=[],cache=new Map()
  for(const bank of landscape.children){
    const palm=bank.children.find(mesh=>mesh.material?.name==='Palm')
    if(!palm)continue
    bank.updateMatrix()
    plant(bank,palm,cache,trees,compact)
  }
  if(trees.length!==23)throw Error('Coconut placement changed')
  const update=batches(landscape,trees,compact)
  update(0)
  return update
}
