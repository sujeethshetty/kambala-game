import {BufferAttribute} from 'three'

function remapAttribute(attr,count,remap) {
  const array=attr.array.slice(0,count*attr.itemSize)
  const reduced=new BufferAttribute(array,attr.itemSize,attr.normalized)
  for(let i=0;i<remap.length;i++)if(remap[i]<count)reduced.copyAt(remap[i],attr,i)
  return reduced
}

// Shared by the build and the live preview. The remap also lets the exporter
// copy the original joint weights and UV bytes before GLTFLoader normalizes them.
export function lighterMesh(mesh,optimizer,seen) {
  if(!mesh?.isObject3D || !optimizer?.simplify || !optimizer.compactMesh || !(seen instanceof Set))throw TypeError('Invalid mesh conversion')
  if(!mesh.isMesh || seen.has(mesh.geometry))return
  const fixed=!mesh.isSkinnedMesh
  if(fixed && !['Clay','Timber','Brass.001','Leather','Banner'].includes(mesh.material.name))return
  const g=mesh.geometry
  if(g.morphAttributes.position || g.index.count<9000)return
  seen.add(g)
  const crowd=mesh.material.name==='Spectator'
  const target=3*Math.floor(g.index.count/3*(crowd?.25:.30))
  const error=fixed?.014:crowd?.01:.003
  const flags=fixed?['LockBorder','ErrorAbsolute']:['LockBorder']
  const [indices]=optimizer.simplify(g.index.array,g.attributes.position.array,3,target,error,flags)
  if(indices.length===g.index.count)return
  const [remap,count]=optimizer.compactMesh(indices)
  if(!count || count>g.attributes.position.count)throw Error('Invalid mobile mesh '+mesh.name)
  for(const [key,attr] of Object.entries(g.attributes))g.setAttribute(key,remapAttribute(attr,count,remap))
  g.setIndex(new BufferAttribute(indices,1))
  return remap
}
