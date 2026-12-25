import * as THREE from 'three'

function geometry(draw) {
  const model={p:[],c:[],faces:[]}
  draw(model)
  const shape=new THREE.BufferGeometry()
  shape.setAttribute('position',new THREE.Float32BufferAttribute(model.p,3))
  shape.setAttribute('color',new THREE.Float32BufferAttribute(model.c,3))
  shape.setIndex(model.faces)
  shape.computeVertexNormals()
  return shape
}

function stem(model,sections) {
  const {p,c,faces}=model
  for(const [i,[x,y,z,r,tint]] of sections.entries()){
    const base=p.length/3
    for(let j=0;j<8;j++){
      const a=j*Math.PI/4,k=base+j,l=base+(j+1)%8
      p.push(x+r*Math.cos(a),y,z+r*Math.sin(a))
      c.push(...tint)
      if(i)faces.push(k-8,k,l,l,l-8,k-8)
    }
  }
}

function bananaLeaf(m,base,angle,span,rise,random) {
  const [x,y,z]=base,dx=Math.cos(angle),dz=Math.sin(angle)
  const {p,c,faces}=m
  const tip=.56+random()*.55
  for(let i=0;i<=12;i++){
    const u=i/12
    const a=x+span*dx*u,b=z+span*dz*u,h=y+span*u*(rise-u*u*.923)
    const k=p.length/3,r=.265*span*Math.sin(Math.PI*u)**.63
    p.push(a,h,b)
    c.push(.278,.381,.061)
    for(const sign of [-1,1]){
      const width=r*(.66+.26*random())*(random()<.092?.23:1)
      p.push(a-dz*width*sign+.077*dx*u,h-.147*width+.041*Math.sin(9*u+sign),b+dx*width*sign+.077*dz*u)
      const tint=tip*(sign<0?.787:1)
      c.push(.066*tint,.216*tint,.034*tint)
      const edge=k+(sign<0?1:2)
      if(i>0 && sign>0)faces.push(k-3,edge-3,k,k,edge-3,edge)
      if(i>0 && sign<0)faces.push(k,edge-3,k-3,edge,edge-3,k)
    }
  }
}

function banana(m,random) {
  for(let i=0;i<3;i++){
    const x=.46*Math.sin(i*2.4),z=.44*Math.cos(i*2.4),height=1.27+1.14*random()
    stem(m,[[x,-.118,z,.167,[.124,.087,.021]],[x,.46,z,.126,[.18,.191,.03]],
      [x*1.21,height*.58,z*1.21,.11,[.098,.167,.019]],
      [x*1.41,height,z*1.41,.077,[.159,.243,.062]]])
    for(let j=0;j<10;j++){
      const len=j<8?1.36+.927*random():.629
      bananaLeaf(m,[x*1.41,height,z*1.41],j*2.4+i,len,.33+.136*j+.11*random(),random)
    }
  }
}

function foliage(grain) {
  const leaves=new THREE.MeshLambertMaterial({side:THREE.DoubleSide,vertexColors:true})
  leaves.onBeforeCompile=shader=>{
    shader.uniforms.canopyGrain={value:grain}
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      varying vec3 shrub;`).replace('#include <begin_vertex>',`#include <begin_vertex>
      vec2 root=instanceMatrix[3].xz;
      shrub=position+instanceMatrix[3].xyz;
      float bend=sin(root.x+.54*root.y+.57*position.z);
      transformed.x+=.146*bend*smoothstep(2.,10.,position.y);`)
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      uniform sampler2D canopyGrain;
      varying vec3 shrub;`).replace('#include <color_fragment>',`#include <color_fragment>
      vec2 uvLeaf=shrub.xy+vec2(.535,-.665)*shrub.z;
      float detail=texture2D(canopyGrain,uvLeaf*.976).r;
      float mottling=texture2D(canopyGrain,uvLeaf*.352+detail*.066).r;
      float greenery=smoothstep(.86,1.39,diffuseColor.g/max(.001,diffuseColor.r));
      float speckle=clamp(.6*detail+.4*mottling,.1,.94);
      vec3 fleck=mix(vec3(.375,.493,.42),vec3(1.99,1.57,1.02),smoothstep(.407,.796,speckle));
      diffuseColor.rgb*=mix(vec3(.74+.43*detail),fleck,greenery);`)
  }
  return leaves
}

// A wide phone can see past the back curtains on both sides of the stage.
export function pavilionPlants(stage,grain) {
  if(!stage?.isScene || !grain?.isTexture)throw Error('Missing pavilion planting')
  let seed=2368595730
  const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  const leaves=foliage(grain)
  leaves.color.setHex(0x65715b)
  const plants=new THREE.InstancedMesh(geometry(m=>banana(m,random)),leaves,6)
  plants.name='Pavilion plants'
  const place=new THREE.Object3D()
  const row=[[6.62,-5.4,.86],[8.32,-8.03,1.34],[11.63,-13.85,1.22]]
  for(let i=0;i<plants.count;i++){
    const [x,z,height]=row[i%3]
    place.position.set(i<3?-x:x,-.712,z)
    place.scale.setScalar(height)
    place.rotation.y=.423+i*1.766
    place.updateMatrix()
    plants.setMatrixAt(i,place.matrix)
  }
  stage.add(plants)
}
