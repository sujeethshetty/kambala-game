import * as THREE from 'three'
import {finishLine} from './heat.mjs'

function seed(n){
  const a=Math.sin(n*582.521+402.31)*13945.7
  return a-Math.floor(a)
}

function instances(name,shape,spots){
  const mat=new THREE.MeshStandardMaterial({name,roughness:.86,side:THREE.DoubleSide})
  const mesh=new THREE.InstancedMesh(shape,mat,spots.length)
  const pose=new THREE.Object3D()
  mesh.name=name
  mesh.receiveShadow=true
  for(const [i,{position,rotation,scale,tint}] of spots.entries()){
    pose.position.copy(position)
    pose.rotation.set(rotation[0],rotation[1],rotation[2])
    pose.scale.copy(scale)
    pose.updateMatrix()
    mesh.setMatrixAt(i,pose.matrix)
    mesh.setColorAt(i,new THREE.Color(tint).multiplyScalar(.72+.49*seed(2*i+7)))
  }
  return mesh
}

function marigolds(flowers,compact){
  const shape=new THREE.IcosahedronGeometry(1,compact?0:1)
  const p=shape.attributes.position
  for(let i=0;i<p.count;i++){
    const v=new THREE.Vector3().fromBufferAttribute(p,i)
    v.multiplyScalar(.925+.22*seed(Math.round(v.x*541)+Math.round(v.z*893)+Math.round(v.y*442)))
    p.setXYZ(i,v.x,v.y,v.z)
  }
  const mesh=instances('Flower chains',shape,flowers)
  mesh.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 bloom;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n bloom=position;')
    shader.fragmentShader='varying vec3 bloom;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec3 v=normalize(bloom);
      vec3 fold=sin(v.xyz*13.+1.93*sin(v.zxy*12.));
      float lace=dot(sin(v.yzx*27.+fold*2.),vec3(.333));
      float bud=smoothstep(.4,.97,dot(fold,fold)*.51+.4*lace);
      float fine=sin(44.*v.z+fold.z+sin(v.y*41.))*.14;
      diffuseColor.rgb*=vec3(.623+.417*bud+.16*lace+fine,.433+.619*bud+.29*lace+fine,.361+.709*bud+.21*lace+fine);`)
      .replace('#include <opaque_fragment>',`outgoingLight/=1.+.21*max(outgoingLight.r,outgoingLight.g);
      #include <opaque_fragment>`)
  }
  return mesh
}

function flower(points,x,y,z,r,tint,k){
  points.push({position:new THREE.Vector3(x,y,z),scale:new THREE.Vector3(r,r*1.05,r*.967),rotation:[k*42,k*2,k*47],tint})
}

// The original rail has 63 intervals between posts over 152.45 m.
function strand(flowers,leaves,side,z0,n){
  const sag=.178+.102*seed(n+3)
  const yellow=[0xfc6a09,0xff9902,0xffaf03,0xe94c08,0xf58a03]
  for(let i=0;i<68;i++){
    const t=i/68,x=3.2+side*(6.969-.04*Math.sin(t*Math.PI))
    const y=1.111-sag*4*t*(1-t)
    const z=z0+t*152.45/63
    const f=seed(i+63*n),phase=i%17
    const hue=phase<3?0xffffed:phase===3||phase===16?0x981310:yellow[Math.floor(5*f)]
    flower(flowers,x,y+(f-.5)*.014,z,.03+f*.005,hue,i)
    if(phase===1)leaves.push({position:new THREE.Vector3(x,y,z),rotation:[(f-.5)*.8,-.71+f*1.3,-side*.13],
      tint:0x687817,scale:new THREE.Vector3(.006,.061+f*.023,.025)})
  }
}

function knot(flowers,leaves,side,z){
  const x=3.2+side*6.969
  for(let j=-2;j<=2;j++){
    leaves.push({position:new THREE.Vector3(x,1.136,z+.009*j),rotation:[.49*j,-.18*j,-side*.136],
      scale:new THREE.Vector3(.007,.104,.033),tint:j%2?0x376010:0x769720})
  }
  for(let i=0;i<5;i++){
    const a=2*Math.PI*i/5
    flower(flowers,x-side*.033,1.129+.042*Math.cos(a),z+.042*Math.sin(a),.034,0xff8602,i)
  }
  flower(flowers,x-side*.067,1.132,z,.036,0xb71806,3)
  for(let j=0;j<7;j++)flower(flowers,x-side*.059,1.067-.031*j,z+.011*Math.sin(j*.89),j===6?.028:.018,j<5?0xfff5d7:0xfe7400,j)
}

function fallen(stands,compact){
  const spots=[],colors=[0xd7260c,0xff7c06,0xff9c08,0xfff5cf,0xff9b06,0xffb21b]
  for(const [n,{center,scale}] of stands.entries()){
    for(let i=0;i<(compact?12:25);i++){
      const j=i+219*n,r=.253*scale+.35*seed(j)**2
      const a=seed(4*j+.7)*Math.PI*2
      const position=center.clone().add(new THREE.Vector3(Math.sin(a)*r,.044,Math.cos(a)*r))
      spots.push({position,rotation:[.3*(seed(j)-.5),a,.36*(seed(j+53)-.5)],
        scale:new THREE.Vector3(.011,.006,.017),tint:colors[Math.floor(seed(7*j+20.115)*6)]})
    }
  }
  return instances('Fallen petals',new THREE.SphereGeometry(1,5,3),spots)
}

export function flowersAtLine(group,stands,line,compact){
  if(!group?.isGroup||!stands?.length||!Number.isFinite(line))throw Error('Missing decorated bank')
  const flowers=[],leaves=[]
  for(const side of [-1,1]){
    for(let n=-2;n<=2;n++){
      const z=line+(line===0?.81:1.16)+n*152.45/63
      knot(flowers,leaves,side,z)
      if(n<2)strand(flowers,leaves,side,z,n)
    }
  }
  const leaf=new THREE.SphereGeometry(1,6,4).translate(0,-1,0)
  group.add(marigolds(flowers,compact),instances('Tied leaves',leaf,leaves),fallen(stands,compact))
}

// Fold the hanging leaves along their midribs so the two halves catch different light.
function hangingLeaf(){
  const shape=new THREE.BufferGeometry()
  const points=[],faces=[]
  for(let i=0;i<=6;i++){
    const t=i/6,w=.29*Math.pow(Math.sin(Math.PI*t),.736)
    const z=.186*Math.sin(t*3.92)+.055*t
    points.push(-w,-2*t,z,0,-2*t,z+.37*w,w,-2*t,z)
    const k=3*i
    if(i)faces.push(k-3,k,k+1,k-3,k+1,k-2,k-2,k+1,k+2,k-2,k+2,k-1)
  }
  shape.setAttribute('position',new THREE.Float32BufferAttribute(points,3))
  shape.setIndex(faces)
  shape.computeVertexNormals()
  return shape
}

function festoon(flowers,leaves,center,front){
  const width=front?7.322:2.325,steps=front?155:51
  const z=front?1.791:-2.104
  for(let i=0;i<=steps;i++){
    const t=i/steps,x=center+width*(t-.5)
    const y=3.042-(front?.357:.455)*Math.sin(t*Math.PI)**.82
    const f=seed(4*i+center)
    const phase=i%17
    const hue=phase<3?0xfff6d4:phase===3||phase===16?0xab140a:f>.66?0xffb205:0xff7406
    flower(flowers,x,y+.01*(f-.5),z,.032+.009*f,hue,i)
    if(i%6!==0 || (front && Math.abs(x)<.58))continue
    for(const side of [-1,1]){
      const yaw=.35*(f-.5)
      leaves.push({position:new THREE.Vector3(x,y-.012,z-.012),
        scale:new THREE.Vector3(.076,.058+f*.032,.074),
        rotation:[yaw,side*(.47+yaw),side*(.242+.108*f)],tint:side<0?0x38621a:0x647623})
    }
  }
}

export function pavilionFlowers(scene,compact){
  if(!scene?.isScene || typeof compact!=='boolean')throw TypeError('Missing flower canopy')
  const flowers=[],leaves=[]
  festoon(flowers,leaves,0,true)
  for(const center of [-2.32,0,2.32])festoon(flowers,leaves,center,false)
  scene.add(marigolds(flowers,compact),instances('Leaf festoons',hangingLeaf(),leaves))
}

// Tie a short garland to a pair of bamboo uprights outside the running water.
export function railFlowers(scene){
  if(!scene?.isScene)throw TypeError('Missing race banks')
  const posts=[],flowers=[],leaves=[]
  const spacing=152.45/63
  for(let n=0;n<12;n++){
    const side=n%2?1:-1
    const start=13.6+spacing*(12*n+Math.round(3*seed(n)))
    if(start+spacing>finishLine-6)break
    strand(flowers,leaves,side,start,n)
    for(const z of [start,start+spacing]){
      const position=new THREE.Vector3(3.2+side*6.969,.704,z)
      posts.push({position,rotation:[0,z,0],scale:new THREE.Vector3(1,1,1),tint:0xae7632})
      knot(flowers,leaves,side,z)
    }
  }
  const bamboo=new THREE.CylinderGeometry(.038,.054,1.132,8)
  const post=instances('Bamboo ties',bamboo,posts)
  const petals=marigolds(flowers,true)
  const leaf=instances('Tied rice leaves',new THREE.SphereGeometry(1,5,3).translate(0,-1,0),leaves)
  petals.layers.set(1)
  leaf.layers.set(1)
  scene.add(post,petals,leaf)
}
