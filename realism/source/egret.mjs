import * as THREE from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

function tube(coords,radius) {
  const line=new THREE.CatmullRomCurve3(coords.map(p=>new THREE.Vector3(...p)))
  return new THREE.TubeGeometry(line,3*coords.length,radius,6)
}

function part(material,pieces) {
  for(const [shape,colour] of pieces){
    const dye=new THREE.Color(colour)
    const count=shape.attributes.position.count
    const layer=new THREE.BufferAttribute(new Float32Array(count*3),3)
    for(let i=0;i<count;i++)layer.setXYZ(i,dye.r,dye.g,dye.b)
    shape.setAttribute('color',layer)
  }
  const mesh=new THREE.Mesh(mergeGeometries(pieces.map(([shape])=>shape)),material)
  mesh.castShadow=true
  return mesh
}

function head(material) {
  const neck=tube([[0,0,0],[.065,.075,0],[.012,.171,0],[.041,.241,0],[.115,.266,0]],.026)
  const skull=new THREE.SphereGeometry(.049,10,8).scale(1.43,.95,.89).translate(.115,.265,0)
  const bill=new THREE.ConeGeometry(.019,.18,7).rotateZ(-1.61).translate(.248,.259,0)
  const eyes=[-1,1].map(side=>new THREE.SphereGeometry(.008,6,4).translate(.142,.27,.04*side))
  const front=part(material,[[neck,0xeae9df],[skull,0xfffff6],[bill,0xe99418],[eyes[0],0x201a12],[eyes[1],0x201a12]])
  front.name='Egret head'
  front.position.set(.094,.032,0)
  return front
}

function wings(){
  const positions=new THREE.BufferAttribute(new Float32Array(2*11*3*3),3).setUsage(THREE.DynamicDrawUsage)
  const indices=[]
  for(let i=0;i<2;i++){
    for(let j=0;j<10;j++){
      const n=i*33+j*3
      indices.push(n,n+1,n+4,n,n+4,n+3,n+1,n+2,n+5,n+1,n+5,n+4)
    }
  }
  const geo=new THREE.BufferGeometry()
  geo.setAttribute('position',positions)
  geo.setIndex(indices)
  geo.boundingSphere=new THREE.Sphere(new THREE.Vector3(),.86)
  const mesh=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({color:0xf0eee7,side:THREE.DoubleSide}))
  mesh.name='Wings'
  mesh.castShadow=true
  return mesh
}

function flap(geometry,open,phase) {
  const p=geometry.attributes.position
  const stroke=1.01*Math.sin(phase)+.21
  const tip=1.22*Math.sin(phase-1.03)-.12
  for(let j=0;j<=10;j++){
    const t=j/10
    const wrist=.5*(t-.5+Math.sqrt((t-.5)**2+.018))
    const arm=.64*(t-wrist),hand=.61*wrist
    const y=.037+open*(arm*Math.sin(stroke)+hand*Math.sin(tip))
    const span=.077+open*(arm*Math.cos(stroke)+hand*Math.cos(tip)-.055)
    const lead=.133-.36*t*(1-open)-open*(.071*t+.295*t**4)
    const width=(.19+.05*Math.sin(3.14*t)-.155*t**5+.026*(j%2))*open+.088*(1-open)
    for(const i of [0,1]){
      const n=33*i+3*j,sign=i?1:-1
      p.setXYZ(n,lead,y,sign*span)
      p.setXYZ(n+1,lead-width*.42,y+.027,sign*span)
      p.setXYZ(n+2,lead-width,y-.041-(1-open)*.13*(1-t),sign*span)
    }
  }
  p.needsUpdate=true
  geometry.computeVertexNormals()
}

function bird(group,index) {
  const white=new THREE.MeshLambertMaterial({vertexColors:true})
  const body=part(white,[
    [new THREE.SphereGeometry(.102,12,8).scale(1.98,1,.91),0xfffdf7],
    [new THREE.ConeGeometry(.078,.305,8).rotateZ(1.57).translate(-.181,.012,0),0xe4e2dd]
  ])
  const feet=part(white,[-1,1].map(s=>[
    tube([[0,0,.032*s],[-.036,-.124,.037*s],[.008,-.295,.04*s]],.008),0x24190e]))
  feet.position.y=-.062
  const wing=wings(),face=head(white)
  body.add(wing,feet,face)
  body.rotation.y=-1.09-.06*index
  body.scale.setScalar(index?.96:1.09)
  group.add(body)
  let previous=-1
  return z=>{
    // Tie the takeoff to the leading pair's position so that replay and
    // the camera orbit see the exact same pose even when time is scrubbed.
    const t=Math.max(0,(z-44-index*3.38)/11.4)
    if(t===previous)return
    previous=t
    const open=THREE.MathUtils.smoothstep(t,0,.245)
    const beat=(20.5-1.3*index)*t+1.49*index
    const launch=t*(1-Math.exp(-1.63*t))
    const lift=1.26*(1-Math.exp(-3.9*t))+1.37*t-.052*open*Math.sin(beat)
    body.position.set(9.25+3.71*launch,.15+.35*body.scale.x+lift,51.36+3.64*index+6.17*launch)
    face.rotation.z=-.162*open
    face.scale.y=1.-.23*open
    feet.rotation.z=-1.63*THREE.MathUtils.smoothstep(t,.07,.52)
    flap(wing.geometry,open,beat)
  }
}

export function egrets(scene) {
  if(!scene?.isScene)throw TypeError('Missing race field')
  const group=new THREE.Group()
  group.name='Egrets'
  const poses=[bird(group,0),bird(group,1)]
  scene.add(group)
  return z=>{
    if(!Number.isFinite(z))throw RangeError('Missing lead position')
    group.visible=z<150
    if(group.visible)poses.forEach(pose=>pose(z))
  }
}
