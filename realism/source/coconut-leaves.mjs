import * as T from 'three'

// The pitch changes continuously from the sheathed base to the bending tip.
function blade(order,r) {
  const age=order/20
  const azimuth=order*2.39996+.42*(r()-.5)
  const dry=order>18 && r()<.67
  const stems=[0x7a9a3d,0x669234,0x508235,0x427830,0x356c2e,0x446731,0x64722d]
  const hue=dry?0x776036:stems[Math.min(6,Math.floor(age*6.5))]
  return {
    dx:Math.cos(azimuth),dz:Math.sin(azimuth),age,dry,
    tone:new T.Color(hue).multiplyScalar(.7+.47*r()),
    length:(2.46+2.26*Math.sin(Math.PI*age*.84))*(.85+.27*r()),
    pitch:1.52-1.51*age+.41*(r()-.5),
    curl:.61+1.81*Math.sin(age*2.64)+.38*(r()-.5),
    turn:(r()-.5)*.64,
    flutter:8*r()
  }
}

function midrib(b,t) {
  const pitch=b.pitch-b.curl*t
  const scale=b.length/b.curl
  return {
    x:(Math.sin(b.pitch)-Math.sin(pitch))*scale,
    y:(Math.cos(pitch)-Math.cos(b.pitch))*scale+.136-.285*b.age,
    z:b.turn*t*t+.036*Math.sin(7*t)*t,
    dx:Math.cos(pitch),dy:Math.sin(pitch)
  }
}

function vertex(dst,b,x,y,z,tone,flex) {
  dst.xyz.push(b.dx*x-b.dz*z,y,b.dz*x+b.dx*z)
  dst.tint.push(tone.r,tone.g,tone.b)
  dst.wind.push(Math.round(255*Math.min(1,flex)))
}

function stem(dst,b,steps,sides) {
  const tone=new T.Color()
  for(let i=0;i<=steps;i++){
    const t=i/steps,axis=midrib(b,t)
    const width=.008+.085*(1-t)**2.25
    const base=dst.xyz.length/3
    tone.setHex(b.dry?0x664124:0x858633).multiplyScalar(.5+.85*t)
    for(let j=0;j<sides;j++){
      const a=2*Math.PI*j/sides
      const high=width*Math.sin(a)*.76
      vertex(dst,b,axis.x-high*axis.dy,axis.y+high*axis.dx,axis.z+width*Math.cos(a),tone,t*t)
      if(!i)continue
      const k=base+j,h=base+(j+1)%sides
      dst.tri.push(k-sides,h-sides,k,k,h-sides,h)
    }
  }
}

function leaflet(dst,b,t,side,quality,r) {
  const base=dst.xyz.length/3
  const axis=midrib(b,t),age=b.age
  const curl=Math.sin(19.5*t+b.flutter+side)
  const length=(.9+.28*r())*(.24+.69*Math.sin(Math.PI*t)**.68)*(.61+.39*Math.sin(2.72*age))
  const width=quality.width*(.72+.51*r())*(1-.39*t**5)
  const reach=length*(.63+.15*curl+.18*r())
  const sweep=length*(.252+.46*t+.25*(r()-.5))
  const sag=length*(.59+.41*age-.19*curl+.26*r())
  const back=t*t,glow=.67+.28*t+.48*r()
  const tone=b.tone.clone().multiplyScalar(glow)
  const old=b.dry || (age>.61 && r()<.043)
  if(old)tone.setHex(b.dry?0x776036:0x746533).multiplyScalar(glow)
  const sections=quality.folds
  for(let i=0;i<=sections;i++){
    const u=i/sections
    const thick=width*(i===0?.61:i===1?1:.72)
    const x=axis.x+sweep*u*(.63+.37*u)
    const y=axis.y+u*(1-u)*(.23+.488*axis.dy)-sag*u*u
    const z=axis.z+side*reach*(u+.39*u*(1-u))
    const weight=back+.43*u*t
    if(i===sections){
      vertex(dst,b,x,y,z,tone.multiplyScalar(1.21),weight)
      break
    }
    vertex(dst,b,x-axis.dx*thick,y-axis.dy*thick,z,tone,weight)
    vertex(dst,b,x+axis.dx*thick,y+axis.dy*thick+.014,z,tone,weight)
    tone.multiplyScalar(1.09)
    const k=base+i*2
    dst.tri.push(k,k+1,k+2)
    if(i<sections-1)dst.tri.push(k+1,k+3,k+2)
  }
}

function feather(dst,b,quality,r) {
  stem(dst,b,quality.steps,quality.sides)
  const count=Math.floor(quality.count*(.82+.22*r()))
  for(let i=0;i<count*2;i++){
    const t=.094+.895*(i+.44*r())/(2*count)
    if(b.dry && r()<.24)continue
    leaflet(dst,b,t,i%2?1:-1,quality,r)
  }
}

export function crown(compact,near) {
  if(typeof compact!=='boolean'||typeof near!=='boolean')throw TypeError('Missing crown detail level')
  const full={count:54,folds:3,width:.039,steps:16,sides:4}
  const small={count:36,folds:2,width:.056,steps:12,sides:3}
  const far={count:15,folds:2,width:.099,steps:8,sides:3}
  const shape=near?(compact?small:full):far
  const dst={xyz:[],tint:[],tri:[],wind:[]}
  for(let i=0;i<=20;i++){
    let seed=6713+i*811
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
    feather(dst,blade(i,random),shape,random)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(dst.xyz,3))
  g.setAttribute('color',new T.Float32BufferAttribute(dst.tint,3))
  g.setAttribute('flex',new T.Uint8BufferAttribute(dst.wind,1,true))
  g.setIndex(dst.tri)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  g.boundingSphere.radius+=.32
  return g
}
