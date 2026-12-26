import * as THREE from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Each row is height, radius and finish. Keep the rolled edges and the oil
// level in the same cross-section, so both tiers share one draw call.
function stem(){
  return [
    [0,0,0],[0,.249,0],[.024,.255,1],[.034,.253,1],[.045,.239,0],[.058,.225,1],
    [.067,.226,1],[.078,.192,0],[.092,.176,2],[.126,.146,2],[.153,.108,2],
    [.169,.095,1],[.178,.109,1],[.196,.083,0],[.219,.079,1],[.236,.086,2],
    [.25,.091,2],[.275,.073,2],[.284,.067,0],[.29,.078,1],[.298,.076,1],
    [.307,.057,0],[.664,.05,0],[.689,.067,1],[.699,.073,1],[.706,.057,0],
    [.732,.072,2],[.761,.082,2],[.804,.079,2],[.821,.057,2],[.832,.082,1],
    [.847,.079,1],[.859,.061,0],[.878,.077,1],[.89,.064,0],[.931,.047,0]
  ]
}

function tiers(){
  return [
    [1.032,.046,0],[1.081,.048,0],[1.097,.065,1],[1.11,.063,1],[1.135,.037,0],
    [1.147,.044,1],[1.157,.034,0],[1.211,.032,0],[1.226,.049,1],[1.233,.041,0],
    [1.246,.058,1],[1.278,.047,0],[1.365,.042,0],[1.391,.052,1],[1.404,.027,0],
    [1.418,.059,2],[1.427,.066,1],[1.441,.04,1],[1.473,.059,2],[1.503,.05,2],
    [1.54,.026,2],[1.557,.018,1],[1.568,.022,1],[1.578,.014,1],[1.636,0,1]
  ]
}

function basin(h,s){
  const profile=[
    [-.175,.048,0],[-.148,.067,0],[-.119,.127,2],[-.094,.176,2],[-.089,.185,1],
    [-.076,.201,2],[-.056,.24,2],[-.046,.258,1],[-.04,.256,1],[-.034,.255,0],
    [-.018,.266,0],[-.009,.274,1],[.002,.277,1],[.003,.262,1],[-.009,.257,0],
    [-.009,.257,3],[-.009,.017,3]
  ]
  return profile.map(([y,r,c])=>[h+y*s,r*s,c])
}

function coat(geometry,finishes,palette){
  const {position,uv}=geometry.attributes
  const colors=new THREE.BufferAttribute(new Float32Array(position.count*3),3)
  for(let i=0;i<position.count;i++){
    const {color,roughness,metalness}=palette[finishes[i%finishes.length]]
    colors.setXYZ(i,color.r,color.g,color.b)
    uv.setXY(i,roughness,metalness)
  }
  geometry.setAttribute('color',colors)
  return geometry
}

function turn(profile,palette,segments){
  const points=profile.map(([y,r])=>new THREE.Vector2(r,y))
  const geometry=new THREE.LatheGeometry(points,segments)
  const attr=geometry.attributes.position
  for(let i=0;i<attr.count;i++){
    if(profile[i%profile.length][2]!==2)continue
    const angle=Math.PI*2*Math.floor(i/profile.length)/segments
    const bulge=1.035+.05*Math.cos(angle*Math.min(10,segments/2))
    attr.setXYZ(i,attr.getX(i)*bulge,attr.getY(i),attr.getZ(i)*bulge)
  }
  geometry.computeVertexNormals()
  return coat(geometry,profile.map(row=>row[2]),palette)
}

function wicks(parts,palette,detail,y,r,s){
  const wick=new THREE.CatmullRomCurve3([
    new THREE.Vector3(r-.073*s,y-.015*s,0),new THREE.Vector3(r-.035*s,y-.002*s,0),
    new THREE.Vector3(r-.012*s,y+.016*s,0),new THREE.Vector3(r,y+.024*s,0)
  ])
  const thread=new THREE.TubeGeometry(wick,detail.steps,.0085*s,detail.sides)
  const tip=new THREE.SphereGeometry(.009*s,detail.sides,detail.rings).translate(r,y+.024*s,0)
  const lip=new THREE.SphereGeometry(.042*s,detail.sides+2,detail.rings)
    .scale(1,.34,.6).translate(r-.01*s,y-.006*s,0)
  for(const [g,finish] of [[thread,4],[tip,5],[lip,1]]){
    coat(g,[finish],palette)
    for(let i=0;i<8;i++)parts.push(g.clone().rotateY(i*Math.PI/4))
    g.dispose()
  }
}

function pendant(){
  return [[0,0,1],[.035,.009,1],[.068,.047,1],[.1,.079,2],[.152,.092,2],[.201,.052,2],
    [.21,.096,1],[.23,.099,1],[.238,.051,0],...stem().slice(16)]
}

// Keep radii where the profile turns, decorative ridges, the foot and oil surface.
function silhouette([y,r,finish],i,profile){
  if(i===0||y===0||i>=profile.length-3)return true
  const [below,inner,previous]=profile[i-1],[above,outer,next]=profile[i+1]
  const ridge=finish!==previous && (finish===2 || finish!==next)
  return ridge || Math.max(y-below,above-y)>.05 || (r-inner)*(r-outer)>=0
}

function casting(compact,style){
  const palette=[
    [0x955023,.395,.859],[0xf9ba55,.245,.8],[0xc78732,.328,.762],
    [0x241204,.196,.912],[0x854015,.76,0],[0x140909,.89,0]
  ].map(([t,r,m])=>({color:new THREE.Color(t),roughness:r,metalness:m}))
  const profiles=[style==='hanging'?pendant():stem(),tiers(),basin(1.065,1),basin(1.382,.723)]
  const distant=style==='distant'
  const segments=distant?(compact?8:12):(compact?20:40)
  const parts=profiles.map(rows=>turn(distant?rows.filter(silhouette):rows,palette,segments))
  const detail=distant?{steps:2,sides:3,rings:2}:compact?{steps:3,sides:4,rings:3}:{steps:5,sides:6,rings:4}
  wicks(parts,palette,detail,1.065,.282,1)
  wicks(parts,palette,detail,1.382,.204,.723)
  const result=mergeGeometries(parts)
  parts.forEach(g=>g.dispose())
  if(!result)throw Error('Invalid oil lamp geometry')
  return result
}

function polishedBrass(){
  const mat=new THREE.MeshStandardMaterial({name:'Oil lamp',vertexColors:true,side:THREE.DoubleSide})
  mat.onBeforeCompile=shader=>{
    const fields='varying vec3 lampLocal; varying vec2 finish;\n'
    shader.vertexShader=fields+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n lampLocal=position;finish=uv;')
    shader.fragmentShader=fields+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`
        vec3 q=lampLocal;
        float fleck=fract(sin(dot(floor(q*345.),vec3(114.6,76.5,103.5)))*7744.236);
        float tarnish=sin(40.*q.x+21.*q.y)*sin(36.*q.z+13.*q.y)+.52*sin(127.*q.x-114.*q.z+50.*q.y);
        float roughnessFactor=clamp(finish.x+.065*tarnish+.12*(fleck-.5),.18,.94);
        diffuseColor.rgb*=.93+.18*tarnish+.25*(fleck-.5);`)
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=finish.y;')
      .replace('#include <opaque_fragment>',`
        float band=1.-smoothstep(.20,.32,finish.x);
        float rim=1.-smoothstep(.002,.006,abs(q.y-1.037));
        float dots=cos(40.*atan(q.z,q.x+.000001));
        float rivets=rim*smoothstep(.39,.88,dots)*smoothstep(.19,.25,length(q.xz));
        outgoingLight+=vec3(1.,.509,.136)*(.039*band+.73*rivets);
        outgoingLight/=1.+.205*max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
        #include <opaque_fragment>`)
  }
  return mat
}

export function turnedLamps(anchors,compact=false,style='standing'){
  if(!anchors?.length || anchors.length>66 || !['standing','distant','hanging'].includes(style))throw RangeError('Missing festival stands')
  const mesh=new THREE.InstancedMesh(casting(compact,style),polishedBrass(),anchors.length)
  mesh.name=style==='distant'?'Distant brass lamps':style==='hanging'?'Hanging brass lamps':'Turned brass lamps'
  mesh.castShadow=style!=='distant'
  mesh.receiveShadow=true
  const matrix=new THREE.Matrix4()
  for(const [i,{center,scale}] of anchors.entries()){
    if(!center?.isVector3||!(scale>0))throw Error('Invalid festival lamp')
    mesh.setMatrixAt(i,matrix.makeScale(scale,scale,scale).setPosition(center))
  }
  return mesh
}

function partition(mesh,matrices,start,end){
  mesh.count=end-start
  mesh.visible=mesh.count>0
  if(!mesh.visible)return
  mesh.instanceMatrix.array.set(matrices.subarray(start*16,end*16))
  mesh.instanceMatrix.needsUpdate=true
  mesh.computeBoundingSphere()
}

// Frustum-cull the two distant banks independently when the camera reverses.
// Upload a new partition only when a fixture enters or leaves the close view.
export function bankLamps(scene,stands,compact){
  if(!scene?.isScene||stands?.length!==66)throw Error('Missing field fixtures')
  const sorted=stands.slice().sort((a,b)=>a.center.z-b.center.z)
  const near=turnedLamps(sorted,compact)
  const front=turnedLamps(sorted,compact,'distant')
  const back=front.clone()
  const transforms=front.instanceMatrix.array.slice()
  const radius=compact?11:14
  let left=-1,right=-1
  scene.add(near,front,back)
  function focus(z){
    if(!Number.isFinite(z))throw Error('Invalid lamp focus')
    let lo=0,hi=0
    for(const {center} of sorted){
      if(center.z<z-radius)lo++
      if(center.z<=z+radius)hi++
    }
    if(lo===left&&hi===right)return
    left=lo;right=hi
    partition(back,transforms,0,left)
    partition(near,transforms,left,right)
    partition(front,transforms,right,stands.length)
  }
  focus(0)
  return focus
}

function suspension(compact){
  const pieces=[]
  for(let i=0;i<18;i++){
    const link=new THREE.TorusGeometry(.018,.0043,compact?3:5,compact?8:12)
    pieces.push(link.scale(1,1.82,1).rotateY(Math.PI*(.19+i*.5)).translate(0,.025+i*.053,0))
  }
  // A bell-shaped rosette at the beam and a turned bead above the lamp.
  const cap=[[.012,.932],[.033,.954],[.065,.959],[.074,.975],[.034,.987],[.008,.99]]
  pieces.push(new THREE.LatheGeometry(cap.map(([r,y])=>new THREE.Vector2(r,y)),compact?12:24))
  for(const y of [.077,.557]){
    pieces.push(new THREE.SphereGeometry(.031,compact?8:16,compact?5:9).scale(1,1.21,1).translate(0,y,0))
    pieces.push(new THREE.TorusGeometry(.031,.005,4,12).rotateX(Math.PI/2).translate(0,y,0))
  }
  const geometry=mergeGeometries(pieces)
  pieces.forEach(g=>g.dispose())
  if(!geometry)throw Error('Missing suspension links')
  return geometry
}

export function pavilionLamps(scene,stands,compact){
  if(!scene?.isScene||stands?.length!==8)throw Error('Missing pavilion fixtures')
  const hanging=stands.filter(s=>s.scale<.5)
  const standing=stands.filter(s=>s.scale>=.5)
  if(hanging.length!==4||standing.length!==4)throw Error('Check pavilion lamps')
  const brass=new THREE.MeshStandardMaterial({color:0xe0a455,roughness:.37,metalness:.8})
  const links=new THREE.InstancedMesh(suspension(compact),brass,hanging.length)
  const matrix=new THREE.Matrix4()
  links.name='Pendant links'
  links.receiveShadow=true
  for(const [i,{center}] of hanging.entries()){
    links.setMatrixAt(i,matrix.makeTranslation(center.x,1.94,center.z))
  }
  scene.add(turnedLamps(standing,compact),turnedLamps(hanging,compact,'hanging'),links)
}
