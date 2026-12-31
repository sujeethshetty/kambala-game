import * as THREE from 'three'

// The exported palm vertices sit inward of the wrist. Centre the bind pose
// across the hand, leaving its length and the bracelet on the forearm intact.
function alignPalm(actor,palm){
  const {position,skinIndex,skinWeight}=actor.geometry.attributes
  const slot=actor.skeleton.bones.indexOf(palm)
  const inverse=actor.skeleton.boneInverses[slot]
  const centre=new THREE.Vector3(),p=new THREE.Vector3()
  let count=0
  for(let i=0;i<position.count;i++){
    if(skinIndex.getX(i)!==slot || skinWeight.getX(i)<.9)continue
    centre.add(p.fromBufferAttribute(position,i).applyMatrix4(actor.bindMatrix).applyMatrix4(inverse))
    count++
  }
  if(!count)throw Error('Missing palm weights')
  inverse.elements[12]-=centre.x/count
  inverse.elements[14]-=centre.z/count
}

function target(index,side,phase){
  const beat=phase*6+index
  const pulse=Math.sin(beat)
  const wave=index%3===1
  if(index%3===0){
    const apart=Math.abs(Math.sin(phase*4+(index?Math.PI/2:0)))
    const reach=.022+apart*(.155+.037*Math.sin(phase*2))
    const hand=new THREE.Vector3(side*reach,1.31+.067*pulse,.46-.078*apart)
    return {hand,open:0,swing:0,clap:true}
  }
  const resting=wave && side===(index===1?1:-1)
  const burst=THREE.MathUtils.smoothstep(Math.sin(2*phase+index),-.85,.16)
  const motion=wave?.88+.08*pulse:.715+.285*Math.sin(beat+.77*side)
  const open=resting?.058+.035*pulse:burst*motion
  const swing=wave?.139*Math.sin(beat-.72):side*.046*Math.sin(phase*3)
  const x=side*(.254+.096*open)+open*swing
  const y=.964+.819*open+.024*pulse
  const z=.243+.115*Math.sin(Math.PI*open)-.061*open
  return {hand:new THREE.Vector3(x,y,z),open,swing,clap:false}
}

// Solve the elbow in chest space. The upper arm leads the lift and the palm
// follows the forearm with just enough rotation to open towards the track.
function poseArm(arm,goal){
  const {upper,fore,palm,side}=arm
  const delta=goal.hand.sub(upper.position).sub(upper.parent.position)
  const distance=delta.length(),a=fore.position.length(),b=palm.position.length()
  if(distance>=a+b || distance<=Math.abs(a-b))throw Error('Unreachable cheer')
  const along=delta.clone().normalize()
  const pole=new THREE.Vector3(.72*side,-1,-.44)
  pole.addScaledVector(along,-pole.dot(along)).normalize()
  const reach=(a*a-b*b+distance*distance)/(2*distance)
  const elbow=along.multiplyScalar(reach).addScaledVector(pole,Math.sqrt(a*a-reach*reach))
  const lower=delta.sub(elbow).normalize()
  const down=new THREE.Vector3(0,-1,0)
  upper.quaternion.setFromUnitVectors(down,elbow.normalize()).multiply(arm.rest)
  const lowerPose=new THREE.Quaternion().setFromUnitVectors(elbow,lower).multiply(upper.quaternion)
  fore.quaternion.copy(upper.quaternion).invert().multiply(lowerPose)
  const fingers=goal.clap?new THREE.Vector3(0,.75,.66):
    lower.clone().lerp(new THREE.Vector3(goal.swing*1.73,1,.052),.51*goal.open)
  fingers.normalize()
  const across=new THREE.Vector3(1-.77*goal.open,0,-side*goal.open)
  const back=across.clone().cross(fingers).normalize()
  across.crossVectors(fingers,back)
  const orientation=new THREE.Matrix4().makeBasis(across,fingers,back)
  palm.quaternion.setFromRotationMatrix(orientation).premultiply(lowerPose.invert())
}

export function cheerPose(actor,index){
  if(!actor?.isSkinnedMesh || !Number.isInteger(index) || index<0 || index>=6)throw TypeError('Invalid spectator')
  const arms=['L','R'].map((name,i)=>{
    const joint=part=>actor.skeleton.bones.find(b=>b.name.startsWith(part+name))
    const upper=joint('Upper'),fore=joint('Fore'),palm=joint('Palm')
    if(!upper || !fore || !palm)throw Error('Missing cheer joints')
    alignPalm(actor,palm)
    return {upper,fore,palm,side:i?1:-1,rest:upper.quaternion.clone()}
  })
  return seconds=>{
    if(!Number.isFinite(seconds))throw RangeError('Missing cheer time')
    for(const arm of arms)poseArm(arm,target(index,arm.side,seconds*Math.PI/3))
  }
}

function skinTone(color,uv){
  const tint=new THREE.Color()
  for(let i=0;i<color.count;i++){
    if(uv.getX(i)>2 || uv.getY(i)>-.53)continue
    tint.fromBufferAttribute(color,i)
    if(tint.r>.056 && tint.r>3*tint.g && tint.g>1.8*tint.b)return tint
  }
  throw Error('Missing spectator complexion')
}

// The head inverse puts all six exported faces in the same coordinates.
// Bake the socket, mouth and cheek shading before any cheer deforms them.
function fitCostume(geometry,actor){
  const {position,color,uv,cheer}=geometry.attributes
  const slot=actor.skeleton.bones.findIndex(b=>b.name.startsWith('Head'))
  if(slot<0)throw Error('Missing spectator head')
  const inverse=actor.skeleton.boneInverses[slot]
  const portrait=new THREE.Int16BufferAttribute(new Int16Array(position.count*2),2,true)
  const skin=skinTone(color,uv)
  const point=new THREE.Vector3(),tint=new THREE.Color()
  const patch=(x,y)=>Math.exp(-x*x-y*y)
  for(let i=0;i<position.count;i++){
    // The cloth UV offset marks a few forearm triangles below the cuff.
    if(cheer.getX(i)>.75 && position.getY(i)<1.196 && uv.getX(i)>2){
      uv.setX(i,uv.getX(i)-4.4)
      color.setXYZ(i,skin.r,skin.g,skin.b)
    }
    if(position.getY(i)<1.51 || uv.getX(i)>2)continue
    point.fromBufferAttribute(position,i).applyMatrix4(actor.bindMatrix).applyMatrix4(inverse)
    const x=Math.abs(point.x),y=point.y
    if(point.z<.07 || y>.254 || x>.079)continue
    tint.fromBufferAttribute(color,i)
    // The small ivory and brow meshes collapse unevenly in the compact model.
    // Give the entire socket one continuous surface for the moving eyelids.
    if(y>.18 && y<.217 && x<.055 && point.z>.091 && (tint.r<.045 || tint.g>.39*tint.r))tint.copy(skin)
    if(tint.r<.042 || tint.g>.38*tint.r)continue
    portrait.setXY(i,point.x,y)
    const socket=patch((x-.032)/.023,(y-.191)/.013)
    const lip=patch(x/.029,(y-.118)/.008)
    const cheek=patch((x-.044)/.024,(y-.159)/.02)
    tint.multiplyScalar(1-.59*socket-.43*lip+.36*cheek)
    tint.g*=1-.46*lip
    color.setXYZ(i,tint.r,tint.g,tint.b)
  }
  geometry.setAttribute('portrait',portrait)
}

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
  fitCostume(batch.geometry,actor)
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
      mat2 raiseArm=incline(-cheer.x*lift*(.054+.068*lag+.041*response+.039*pulse));
      float nod=cheer.z*(.061*pulse+.119*lean-.074*lift);
      mat2 pitch=incline(nod);
    #endif`)
    .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
    #ifdef USE_INSTANCING
      objectNormal.yz=bend*raiseArm*pitch*objectNormal.yz;
      objectNormal.xz=watchAngle*objectNormal.xz;
    #endif`)
    .replace('#include <begin_vertex>',`#include <begin_vertex>
    #ifdef USE_INSTANCING
      vec2 shoulder=vec2(1.36,.042),waist=vec2(.934,0.);
      vec2 neck=vec2(1.463,0.);
      transformed.yz=neck+pitch*(transformed.yz-neck);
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
  const p=[],c=[],index=[],flex=[]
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
      flex.push(Math.max(0,-h-scallop)*1.36)
      const dye=side<0?[.376,.024,.014]:[.025,.068,.185]
      c.push(...(gold?[.845,.417,.07]:dye))
      const k=i*n+j
      if(i && j)index.push(k-n-1,k-1,k-n,k-n,k-1,k)
    }
  }
  const shape=new THREE.BufferGeometry()
  shape.setAttribute('position',new THREE.Float32BufferAttribute(p,3))
  shape.setAttribute('color',new THREE.Float32BufferAttribute(c,3))
  shape.setAttribute('flex',new THREE.Float32BufferAttribute(flex,1))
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
  const cloth=new THREE.MeshStandardMaterial({name:'Awning',vertexColors:true,roughness:.94,side:THREE.DoubleSide})
  const poles={geometry:new THREE.CylinderGeometry(.035,.051,3.34,10),
    material:new THREE.MeshStandardMaterial({color:0x75441b,roughness:.76})}
  const data={position:[],index:[],color:[],uv:[]}
  const sites=[[-1,8,7],[1,19,9],[1,46,7],[-1,66,6],[1,84,7],[-1,102,9],[1,122,6],
    [1,148,8],[-1,164,7],[1,186,8],[-1,201,6],[1,220,7],[-1,236,7],[1,254,8],
    [-1,273,7],[-1,292,7],[1,294,6]]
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

function separateNeighbours(people,side){
  const row=people.filter(p=>Math.sign(p[1]-3.2)===side).sort((a,b)=>a[2]-b[2])
  const last=Array(6).fill([0,-Infinity])
  for(const person of row){
    const distances=last.map(([x,z])=>Math.hypot(x-person[1],z-person[2]))
    if(distances[person[0]]<2.4)person[0]=distances.indexOf(Math.max(...distances))
    last[person[0]]=[person[1],person[2]]
  }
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
  for(const side of [-1,1])separateNeighbours(people,side)
  return people
}
