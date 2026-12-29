import * as THREE from 'three'

// The six cheer loops are baked into shared meshes. Keep the original shoulder,
// spine and head influences so the same loop can react at each seat in turn.
export function reactToRace(batch,actor) {
  const clock=batch?.material?.userData?.passingTeam
  if(!batch?.isInstancedMesh || !actor?.isSkinnedMesh || !clock)throw Error('Missing spectator rig')
  const {skinIndex,skinWeight}=actor.geometry.attributes
  const masks=actor.skeleton.bones.map(({name})=>[
    Number(/^(Upper|Fore|Palm)/.test(name)),Number(!name.startsWith('Base')),Number(name.startsWith('Head'))
  ])
  const weights=new THREE.Uint8BufferAttribute(new Uint8Array(skinIndex.count*3),3,true)
  for(let i=0;i<skinIndex.count;i++){
    let arm=0,body=0,head=0
    for(let j=0;j<4;j++){
      const [a,b,h]=masks[skinIndex.getComponent(i,j)]
      const w=skinWeight.getComponent(i,j)
      arm+=a*w
      body+=b*w
      head+=h*w
    }
    weights.setXYZ(i,arm,body,head)
  }
  batch.geometry.setAttribute('cheer',weights)
  const shadow=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking})
  shadow.onBeforeCompile=shader=>supporters(shader,clock)
  batch.customDepthMaterial=shadow
}

export function supporters(shader,clock) {
  if(!shader?.uniforms || !clock?.value)throw Error('Missing spectator uniforms')
  shader.uniforms.passingTeam=clock
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
    uniform vec2 passingTeam;
    attribute vec3 cheer;
    mat2 incline(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}`)
    .replace('#include <batching_vertex>',`#include <batching_vertex>
    #ifdef USE_INSTANCING
      vec2 stand=instanceMatrix[3].xz;
      float lag=fract(dot(stand,vec2(.618,.851)));
      float response=fract(dot(stand,vec2(.337,.419)));
      float pulse=sin(passingTeam.x*(3.1+response*2.9)+13.7*lag);
      float gap=passingTeam.y-stand.y-3.4*lag;
      float look=sign(stand.x-3.2)*atan(gap,6.)*(.248+.15*lag);
      look+=.064*sin(1.754*passingTeam.x+lag*23.);
      mat2 watchAngle=incline(-look*(.32*cheer.y+.68*cheer.z));
      float lean=smoothstep(-19.,-5.,gap)*(1.-smoothstep(-5.,2.,gap));
      float lift=smoothstep(-5.,1.5,gap)*(1.-smoothstep(3.,14.,gap));
      mat2 bend=incline(cheer.y*((.086+.093*response)*lean-(.048+.037*pulse)*lift));
      mat2 raiseArm=incline(-cheer.x*lift*(.165+.284*lag+.15*response+.115*pulse));
    #endif`)
    .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
    #ifdef USE_INSTANCING
      objectNormal.yz=bend*raiseArm*objectNormal.yz;
      objectNormal.xz=watchAngle*objectNormal.xz;
    #endif`)
    .replace('#include <begin_vertex>',`#include <begin_vertex>
    #ifdef USE_INSTANCING
      vec2 shoulder=vec2(1.36,.042),waist=vec2(.934,0.);
      transformed.yz=shoulder+raiseArm*(transformed.yz-shoulder);
      transformed.yz=waist+bend*(transformed.yz-waist);
      transformed.xz=watchAngle*transformed.xz;
    #endif`)
}

function earth(data,side,z,len) {
  const {position,index,color,uv}=data
  const profile=[[8.096,.173],[8.344,.259],[8.772,.494],[9.182,.486],[9.38,.349],[9.813,-.094]]
  const n=profile.length
  for(let i=0;i<=32;i++){
    const t=(i-16)/16,station=z+t*(len/2+1.52)
    const rise=1-THREE.MathUtils.smoothstep(Math.abs(t),.716,1)
    for(const [j,[radius,h]] of profile.entries()){
      const k=position.length/3
      const x=3.2+side*(radius+.046*Math.sin(station*3+j))
      const y=-.097+rise*(h+.097)+.008*Math.sin(2.8*station+j)
      position.push(x,y,station)
      color.push(.143,.062,.035)
      uv.push(x,station)
      if(i && j)index.push(k-n-1,k-1,k-n,k-n,k-1,k)
    }
  }
}

function berms(scene,data) {
  const geometry=new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(data.position,3))
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(data.color,3))
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(data.uv,2))
  geometry.setIndex(data.index)
  geometry.computeVertexNormals()
  const surface=scene.getObjectByName('Start_bank').children.find(o=>o.material.name==='Clay').material
  const clay=new THREE.MeshStandardMaterial({side:THREE.DoubleSide,vertexColors:true,
    map:surface.map,normalMap:surface.normalMap,roughnessMap:surface.roughnessMap,roughness:.961})
  const bank=new THREE.Mesh(geometry,clay)
  bank.name='Raised banks'
  bank.receiveShadow=true
  scene.add(bank)
}

function fabric(width,side,length) {
  const p=[],c=[],index=[]
  const panels=72
  const strips=[[-1.54,-.316],[-1.54,-.267],[-1.54,-.246],[-1.54,-.078],
    [-1.54,-.042],[-1.54,0],[-.77,.106],[0,.471],[.77,.106],[1.54,0],[1.54,-.221]]
  const n=strips.length
  for(let i=0;i<=panels;i++){
    const t=i/panels,z=(t-.5)*length
    for(const [j,[x,h]] of strips.entries()){
      const gold=j===1||j===2||j===4||i%12===0
      const scallop=j<3?-.127*Math.sin(t*Math.PI*12)**2:0
      const sag=-.178*Math.sin(t*Math.PI)**2+.026*Math.cos(t*24*Math.PI)
      p.push(x*side*width,3.121+h+scallop+sag,z)
      const dye=side<0?[.376,.024,.014]:[.025,.068,.185]
      c.push(...(gold?[.845,.417,.07]:dye))
      const k=i*n+j
      if(i && j)index.push(k-n-1,k-1,k-n,k-n,k-1,k)
    }
  }
  const shape=new THREE.BufferGeometry()
  shape.setAttribute('position',new THREE.Float32BufferAttribute(p,3))
  shape.setAttribute('color',new THREE.Float32BufferAttribute(c,3))
  shape.setIndex(index)
  shape.computeVertexNormals()
  return shape
}

function awning(parent,side,z,len,textile,poles) {
  const shade=new THREE.Group()
  const roof=new THREE.Mesh(fabric(.941,side,len+.8),textile)
  roof.castShadow=roof.receiveShadow=true
  shade.add(roof)
  for(const u of [-1,1]){
    for(const v of [-1,1]){
      const pole=new THREE.Mesh(poles.geometry,poles.material)
      pole.position.set(side*u*1.33,1.51,v*len/2)
      shade.add(pole)
    }
  }
  shade.position.set(3.2+8.49*side,0,z)
  parent.add(shade)
}

function clusters(scene,people,r) {
  const group=new THREE.Group()
  group.name='Festival awnings'
  const cloth=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94,side:THREE.DoubleSide})
  const poles={geometry:new THREE.CylinderGeometry(.035,.051,3.34,10),
    material:new THREE.MeshStandardMaterial({color:0x75441b,roughness:.76})}
  const data={position:[],index:[],color:[],uv:[]}
  const sites=[[-1,8,7],[1,19,9],[1,46,7],[-1,66,6],[-1,102,9],[1,148,8],
    [-1,181,7],[1,204,8],[-1,226,9],[1,245,6],[1,265,9],[-1,287,6],[1,324,8],[-1,352,7],[1,354,6]]
  for(const [i,[side,z,len]] of sites.entries()){
    earth(data,side,z,len)
    if(i%3!==0 || i===0)awning(group,side,z,len,cloth,poles)
    for(let j=0;j<len;j++){
      const x=3.2+side*(8.919+.26*r())
      const station=z+(j+.5-len/2)*.967+.26*(r()-.5)
      people.push([Math.floor(6*r()),x,-station,.477,-side*(1.35+.49*r()),.883+.193*r(),.857+.29*r()])
    }
  }
  berms(scene,data)
  scene.add(group)
}

export function audience(scene,seats) {
  if(!scene?.isScene || seats.length<100)throw Error('Missing spectator positions')
  let seed=216
  const r=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const people=[]
  for(const [model,x,y,height,yaw,size] of seats){
    const side=Math.sign(x-3.2),rear=Math.abs(x-3.2)>8
    if(r()<(rear?.143:.061))continue
    const depth=rear?8.11+.212*r():7.478+.362*r()
    const step=y>0?.036:.433
    const angle=yaw+(r()-.5)*.376
    const stature=size*(.881+.205*r())
    people.push([model,3.2+side*depth,y+(r()-.5)*step,height,angle,stature,.872+.241*r()])
  }
  clusters(scene,people,r)
  return people
}
