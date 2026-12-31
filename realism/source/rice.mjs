import * as THREE from 'three'
import {finishLine} from './heat.mjs'

// Both levels of foliage see the same gust as it moves across the plots.
export function gust() {
  return `float gust(vec2 p,float t){
    return sin(.31*p.x+.52*p.y-1.91*t)+.42*sin(1.32*p.y-2.72*t);
  }`
}

function panicle(p,c,index) {
  // The grain bows away from the stiff, upright centre of the plant.
  const base=p.length/3
  for(let k=0;k<=8;k++) {
    const u=k/8,width=k<3?.005:k%2?.021:.012
    const x=.238*u*u,h=.86*u-.33*u**4
    p.push(x,h,-width,x,h,width)
    const tint=k<3?[.65,.69,.26]:[1.26,.83,.17]
    c.push(...tint,...tint)
    const i=base+k*2
    if(k>0)index.push(i-2,i-1,i,i-1,i+1,i)
  }
}

function stems() {
  const p=[],index=[],c=[]
  for(let i=0;i<8;i++){
    const angle=2.399963*i,w=.016+.005*Math.cos(4*i),h=.39+.042*i
    const x=Math.sin(angle),z=Math.cos(angle),base=p.length/3
    for(let j=0;j<3;j++) {
      const t=j/3,r=.025+.227*t*t,b=w*(1-.36*t)
      p.push(r*x-b*z,h*t,r*z+b*x,r*x+b*z,h*t,r*z-b*x)
      const tint=[.11+.58*t,.18+.71*t,.051+.16*t]
      c.push(...tint,...tint)
      const k=base+2*j
      if(j)index.push(k-2,k-1,k,k-1,k+1,k)
    }
    p.push(.294*x,h*(.93+.1*Math.sin(i)),.294*z)
    c.push(.98,1,.29)
    index.push(base+4,base+5,base+6)
  }
  panicle(p,c,index)
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3))
  g.setAttribute('color',new THREE.Float32BufferAttribute(c,3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function distant(near) {
  // Retain the same tips, seed heads and wind phase on the far side of the field.
  const far=new THREE.BufferGeometry()
  for(const [key,attr] of Object.entries(near.attributes))far.setAttribute(key,attr)
  const index=[]
  for(const i of [1,3,4,6,7]){
    const k=i*7
    index.push(k,k+1,k+4,k+1,k+5,k+4,k+4,k+5,k+6)
  }
  for(let k=56;k<72;k+=4)index.push(k,k+1,k+4,k+1,k+5,k+4)
  far.setIndex(index)
  return far
}

function leaf(breeze,station,compact) {
  const mat=new THREE.MeshLambertMaterial({name:'Rice blades',vertexColors:true,side:THREE.DoubleSide})
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{breeze,station,reach:{value:compact?51:72}})
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      uniform float breeze,station,reach;
      ${gust()}`).replace('#include <begin_vertex>',`#include <begin_vertex>
      vec2 root=instanceMatrix[3].xz;
      float wind=gust(root,breeze);
      float sway=wind*position.y*position.y*.136;
      transformed.xz+=transpose(mat2(instanceMatrix[0].xz,instanceMatrix[2].xz))*vec2(sway,.36*sway);
      transformed.y*=1.-smoothstep(reach-21.,reach,abs(root.y-station));`)
  }
  return mat
}

function plot(seed,r,i) {
  const side=i%2?1:-1
  const row=Math.floor(i/80)
  const j=Math.floor(i/2)%40
  const along=(j+.5)*.35-7+(r()-.5)*.084+.045*(row%2)
  const z=seed.z+(seed.channel||i>=2480?(r()-.5)*14:along)
  if(seed.channel) {
    const x=r()*40-16.8
    const stream=12.8+.79*Math.sin(.418*x)+.345*Math.sin(.877*x)
    const bank=stream+side*(.8+.197*Math.cos(.7*x)-.113*Math.sin(1.441*x))
    return [x,.008,-THREE.MathUtils.lerp(bank,side<0?9.49:16.14,r()),.74]
  }
  if(z< -16.14||z>finishLine+13)return [3.2+side*r()*20.8,-.075,z,1]
  if(z< -9.49)return [3.2+side*(9.3+10.8*r()),-.075,-16.2-r()*4,1]
  if(i>=2480 && z> -8) {
    const bank=Math.floor(r()*3)-1
    const x=3.2+6.4*bank+.57*(r()-.5)
    const tuft=.5+.5*Math.sin(1.79*z+bank*7)*Math.cos(3.35*z)
    return [x,.18,z,(bank?.49:.31)+.34*tuft]
  }
  if(row===17 || row===18 || r()<.056)return null
  const x=9.22+.376*row+.105*Math.sin(.34*z+side)+.084*(r()-.5)
  if(Math.abs(x-11.2-.62*Math.sin(z*.249))<.57+.09*Math.cos(.65*z))return null
  return [3.2+side*x,-.069,z,1]
}

function sow(shape,material,seed,r) {
  const plants=new THREE.InstancedMesh(shape,material,seed.channel?3760:3320)
  const dummy=new THREE.Object3D(),tint=new THREE.Color()
  plants.name=seed.channel?'Channel banks':'Paddy'
  const capacity=plants.count
  plants.count=0
  for(let i=0;i<capacity;i++){
    const hill=plot(seed,r,i)
    if(!hill)continue
    const [x,y,z,h]=hill
    const parcel=Math.sin(.49*x+.137*z)+.68*Math.cos(.297*z-.32*x)
    const age=.05+.77*THREE.MathUtils.smoothstep(parcel,-1.17,1.22)+.18*r()
    const height=h*(.486+.50*r()+.52*age)
    const spread=h*(.627+.316*r())
    dummy.position.set(x,y,z)
    dummy.rotation.y=r()*Math.PI*2
    dummy.scale.set(spread,height,spread)
    dummy.updateMatrix()
    plants.setMatrixAt(plants.count,dummy.matrix)
    const straw=age*age*(h===1?.72:.35)
    tint.setRGB(.081+.682*straw+.053*r(),.346+.234*age+.092*r(),.088+.074*r())
    plants.setColorAt(plants.count++,tint)
  }
  plants.layers.set(1)
  plants.receiveShadow=true
  plants.computeBoundingSphere()
  plants.computeBoundingBox()
  plants.boundingBox.expandByScalar(.29)
  return plants
}

// Keep the exposed water between irregular plots. The lowland mesh rises
// through the last few metres of planted rows at the edge of the 3D crop.
function lowlands(scene,compact) {
  const blocks=[]
  scene.traverse(obj=>{if(obj.material?.name==='FarRice')blocks.push(obj)})
  if(!blocks.length)throw Error('No rice parcels in the field')
  for(const old of blocks)old.visible=false
  const land=compact?new THREE.PlaneGeometry(460,finishLine+354,118,188):
    new THREE.PlaneGeometry(300,finishLine+234,150,267)
  land.rotateX(-Math.PI/2)
  const {position,uv}=land.attributes
  const colors=new THREE.BufferAttribute(new Float32Array(position.count*3),3)
  for(let i=0;i<position.count;i++){
    let x=position.getX(i),z=position.getZ(i)
    // Retain two-metre spacing near the track, expanding towards the horizon.
    if(!compact){
      x+=Math.sign(x)*80*Math.max(0,(Math.abs(x)-46)/104)**2
      z+=Math.sign(z)*60*Math.max(0,(Math.abs(z)-finishLine/2-24)/93)**2
    }
    z+=finishLine/2
    const wave=Math.sin(.193*x+.177*z)+.57*Math.sin(.74*x-.437*z)
    const offset=Math.max(Math.abs(x)+.62*wave-16,-z-16,z-finishLine-11)
    const lift=THREE.MathUtils.smoothstep(offset,-.8,4.02)
    const height=.31+.057*wave+.046*Math.cos(2.47*x+1.83*z)
    position.setXYZ(i,x+3.2,-.231+(height+.231)*lift,z)
    uv.setXY(i,x*.71,z*.74)
    const age=.5+.218*Math.sin(.12*x+.056*z)+.246*Math.cos(.095*z-.227*x)
    colors.setXYZ(i,.055+.19*age,.157+.092*age,.025+.033*age)
  }
  land.setAttribute('color',colors)
  land.computeVertexNormals()
  const field=new THREE.Mesh(land,blocks[0].material)
  field.name='Lowland rice'
  scene.add(field)
}

// Between the detailed rows and distant parcels, six blades share a root.
function middleRice(scene,material,compact,random){
  const blades=new THREE.BufferGeometry(),points=[],colours=[]
  for(let j=0;j<6;j++){
    const a=j*2.4,x=Math.cos(a),z=Math.sin(a)
    points.push(-.084*z,0,.084*x,.084*z,0,-.084*x,.35*x,.61+.041*j,.35*z)
    colours.push(.15,.26,.074,.23,.36,.095,.97,1,.38)
  }
  blades.setAttribute('position',new THREE.Float32BufferAttribute(points,3))
  blades.setAttribute('color',new THREE.Float32BufferAttribute(colours,3))
  blades.computeVertexNormals()
  const group=new THREE.Group()
  group.name='Middle rice'
  const steps=compact?42:53
  const pose=new THREE.Object3D(),tint=new THREE.Color()
  for(let center=0;center<=finishLine;center+=45){
    const banks=[-1,1].map(()=>new THREE.InstancedMesh(blades,material,steps*32))
    for(let j=0;j<steps*64;j++){
      const patch=banks[j%2],index=Math.floor(j/2)
      const row=Math.floor(j/(2*steps)),side=j%2?1:-1
      const z=center+45*((Math.floor(j/2)%steps+random())/steps-.5)
      const radius=18.6+row*.78+.86*Math.sin(z*.165)+.32*random()
      const x=3.2+side*radius
      const fade=1.-THREE.MathUtils.smoothstep(radius,23,44)
      const age=.5+.29*Math.sin(.41*x+.136*z)+.21*Math.sin(.31*z-.14*x)
      const height=(.312+.674*fade)*(.718+.252*age+.39*random())
      pose.position.set(x,-.024,z)
      pose.rotation.y=j*2.4
      pose.scale.set(1,height,1)
      pose.updateMatrix()
      patch.setMatrixAt(index,pose.matrix)
      patch.setColorAt(index,tint.setRGB(.074+.46*age*age,.37+.19*age,.078))
    }
    for(const patch of banks){
      patch.layers.set(1)
      patch.computeBoundingSphere()
      patch.computeBoundingBox()
      patch.boundingBox.expandByScalar(.29)
      group.add(patch)
    }
  }
  scene.add(group)
  return group
}

export function rice(scene,compact=false) {
  if(!scene?.isScene)throw TypeError('Missing paddy field')
  lowlands(scene,compact)
  const crops=new THREE.Group()
  crops.name='Rice'
  const breeze={value:0},station={value:0}
  const shape=stems(),far=distant(shape),material=leaf(breeze,station,compact)
  let seed=277
  const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  crops.add(sow(shape,material,{z:-13,channel:true},random))
  for(let z=-41;z<finishLine+55;z+=14)crops.add(sow(shape,material,{z,channel:false},random))
  scene.add(crops)
  const middle=middleRice(scene,material,compact,random)
  return (time,z)=>{
    if(!Number.isFinite(time+z))throw RangeError('Invalid paddy view')
    station.value=z
    breeze.value=time
    for(const patch of middle.children)patch.visible=Math.abs(patch.boundingSphere.center.z-z)<(compact?75:96)
    for(const strip of crops.children){
      const distance=Math.abs(strip.boundingSphere.center.z-z)
      strip.visible=distance<(compact?59:80)
      const near=compact?strip.name==='Channel banks' && distance<18:distance<34
      strip.geometry=near?shape:far
    }
  }
}
