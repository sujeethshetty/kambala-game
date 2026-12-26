import * as THREE from 'three'
import {finishLine} from './heat.mjs'
import {pavilionLamps,bankLamps} from './deepa.mjs'
import {flowersAtLine} from './garlands.mjs'

// Recover the stands from the exported wick rings, including the mirrored
// banks. A bowl spans at most 50 cm and adjacent lamp centres are >85 cm apart.
function stands(root) {
  const points=[]
  root.updateMatrixWorld(true)
  root.traverse(obj=>{
    if(obj.material?.name!=='Wicks')return
    obj.visible=false
    const vertices=obj.geometry.attributes.position
    const p=new THREE.Vector3()
    for(let i=0;i<vertices.count;i++){
      p.fromBufferAttribute(vertices,i).applyMatrix4(obj.matrixWorld)
      addToRing(points,p)
    }
  })
  return points.map(({box})=>{
    const center=box.getCenter(new THREE.Vector3())
    const scale=(box.max.y-box.min.y)/.427
    if(scale<.38 || scale>1.1)throw Error('Unexpected lamp height '+scale)
    center.y=box.min.y-scale*1.055
    return {center,scale}
  })
}

function addToRing(groups,p) {
  const found=groups.find(item=>item.first.distanceToSquared(p)<.59**2)
  if(found)found.box.expandByPoint(p)
  else groups.push({first:p.clone(),box:new THREE.Box3().expandByPoint(p)})
}

function fireMaterial(outdoor) {
  const sway=outdoor?`
        float breeze=sin(.91*instanceMatrix[3].x+.52*instanceMatrix[3].z-1.91*flameTime);
        p.x+=h*h*(.023+.068*side+.021*breeze);`:'p.x+=h*h*(.007+.056*side);'
  return new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{flameTime:{value:0}},
    vertexShader:`uniform float flameTime;
      attribute float variation,radiance;
      varying vec3 fire;
      float gust(float n){
        vec2 p=vec2(floor(n),floor(n)+1.)+variation*217.;
        vec2 a=fract(p*.1031);
        a*=a+33.33;
        a=fract((a+a)*a);
        return mix(a.x,a.y,smoothstep(0.,1.,fract(n)))-.5;
      }
      void main(){
        float h=position.y;
        float t=flameTime*(6.1+3.*fract(variation*77.))+variation*19.;
        float side=gust(.411*t)+.45*gust(.947*t);
        float fuel=gust(t)+.47*gust(2.13*t+8.);
        vec3 p=position;
        p.xz*=1.03+.26*fuel;
        ${sway}
        p.z+=h*h*.024*gust(.85*t);
        p.y*=.865+.258*fract(variation*27.)+.385*fuel;
        vec4 view=modelViewMatrix*instanceMatrix*vec4(p,1.);
        float facing=abs(dot(normalize(normalMatrix*normal),normalize(-view.xyz)));
        fire=vec3(h,facing,radiance*(1.+.643*fuel));
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`varying vec3 fire;
      void main(){
        float h=fire.x;
        float core=smoothstep(.36,1.,fire.y)*(1.-smoothstep(.298,.78,h));
        vec3 firelight=mix(vec3(1.98,.193,.008),vec3(4.88,1.724,.122),core);
        firelight=mix(vec3(.057,.134,.376),firelight,smoothstep(.075,.285,h));
        float alpha=(.088+.819*fire.y)*smoothstep(.0,.075,h)*(1.-smoothstep(.565,1.,h));
        gl_FragColor=vec4(firelight*fire.z,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}

function placeFlames(mesh,anchors) {
  const place=new THREE.Object3D()
  for(let i=0;i<mesh.count;i++){
    const {center,scale}=anchors[Math.floor(i/16)]
    const lower=i%16<8
    const a=(i%8)*Math.PI/4
    const r=scale*(lower?.282:.204)
    const base=lower?1.065+.024:1.382+.024*.723
    place.position.set(center.x+r*Math.cos(a),center.y+scale*base,center.z+r*Math.sin(a))
    const size=scale*(.772+.413*mesh.geometry.attributes.variation.getX(i))*(lower?.81:.67)
    const width=size*.768
    place.scale.set(width,size*.123,width)
    place.updateMatrix()
    mesh.setMatrixAt(i,place.matrix)
  }
  mesh.instanceMatrix.needsUpdate=true
}

export function oilFlames(anchors,compact=false,outdoor=false) {
  if(!anchors?.length || anchors.length>80)throw RangeError('Missing lamp placement')
  const profile=[[.002,0],[.011,.078],[.018,.217],[.017,.382],[.013,.545],
    [.008,.694],[.004,.829],[.001,.945],[0,1]]
  const curve=compact?profile.filter((_,i)=>i!==3 && i!==7):profile
  const shape=new THREE.LatheGeometry(curve.map(row=>new THREE.Vector2(...row)),compact?6:10)
  const mesh=new THREE.InstancedMesh(shape,fireMaterial(outdoor),anchors.length*16)
  const seed=new Float32Array(mesh.count)
  for(let i=0;i<mesh.count;i++)seed[i]=((i+1)*.61803398875)%1
  shape.setAttribute('variation',new THREE.InstancedBufferAttribute(seed,1))
  placeFlames(mesh,anchors)
  const power=new THREE.InstancedBufferAttribute(new Float32Array(mesh.count).fill(1),1)
  shape.setAttribute('radiance',power.setUsage(THREE.DynamicDrawUsage))
  mesh.name='Oil flames'
  mesh.frustumCulled=false
  return mesh
}

function noise(n) {
  const hash=k=>{
    const f=Math.sin(k*51.77+2.19)*8312.34
    return f-Math.floor(f)
  }
  const k=Math.floor(n)
  return THREE.MathUtils.lerp(hash(k),hash(k+1),THREE.MathUtils.smoothstep(n-k,0,1))-.5
}

function pulse(time,p) {
  const seed=p.x*7.23+p.z*.813
  return 1+.397*noise(time*6.81+seed)+.172*noise(time*13.31+seed*1.697)+.148*noise(time*2.13-seed)
}

export function flicker(wicks,stands,time) {
  if(!wicks?.geometry || !stands?.length || !Number.isFinite(time))throw TypeError('Invalid lamp animation')
  wicks.material.uniforms.flameTime.value=time
  const values=wicks.geometry.attributes.radiance
  stands.forEach(({center},i)=>values.array.fill(pulse(time,center),16*i,16*(i+1)))
  values.needsUpdate=true
  return values
}

function illuminate(light,stand,time) {
  const {center:p,scale}=stand
  const hanging=scale<.5
  light.position.copy(p)
  light.position.y+=scale*1.225
  if(hanging)light.position.z+=.233
  const power=hanging?1.19:6.14*scale
  light.distance=hanging?3.35:5.76
  light.intensity=power*pulse(time,p)
}

function beacon() {
  const point=new THREE.PointLight(0xff9a3f,0,5.76,2)
  point.name='Oil light'
  return point
}

function bankMap(rows) {
  // At each half metre of each bank, store only the closest lamp. Both the
  // earth shader and the water reflection can look it up in constant time.
  const pixels=new Float32Array(800*2*4)
  for(let i=0;i<1600;i++){
    const z=(i%800+.5)*.5-16
    const bank=rows[Math.floor(i/800)]
    const lamp=bank.reduce((a,b)=>Math.abs(a.center.z-z)<Math.abs(b.center.z-z)?a:b)
    const {center:p,scale}=lamp
    pixels.set([p.x,p.y+1.225*scale,p.z,scale],i*4)
  }
  const texture=new THREE.DataTexture(pixels,800,2,THREE.RGBAFormat,THREE.FloatType)
  texture.needsUpdate=true
  texture.name='Bank lamps'
  return texture
}

function nearest(bank,lights,z,time) {
  const sorted=bank.slice().sort((a,b)=>Math.abs(a.center.z-z)-Math.abs(b.center.z-z))
  for(const [i,light] of lights.entries()){
    illuminate(light,sorted[i],time)
    const distance=Math.abs(sorted[i].center.z-z)
    const crossfade=Math.abs(sorted[2].center.z-z)-distance
    light.intensity*=THREE.MathUtils.smoothstep(crossfade,0,1.3)*(1-THREE.MathUtils.smoothstep(distance,7.4,14))
  }
}

function insideLamp(p,{center,scale}){
  const height=p.y-center.y
  const dx=p.x-center.x,dz=p.z-center.z
  if(scale<.5 && dx*dx+dz*dz<.0004 && p.y>=1.245 && p.y<=2.94)return true
  return height>-.01 && height<1.56*scale && dx*dx+dz*dz<(.28*scale)**2
}

// The three central sections reuse a single indexed mesh under different
// transforms. Filter it once. Keep non-lamp brass, including the stage trim.
function removeCastings(model,anchors){
  const seen=new Set(),p=new THREE.Vector3()
  model.traverse(object=>{
    if(!object.isMesh||object.material?.name?.split('.')[0]!=='Brass')return
    const g=object.geometry
    if(seen.has(g))return
    if(!g.index)throw Error('Expected indexed brass around oil lamps')
    seen.add(g)
    const old=new Uint8Array(g.attributes.position.count)
    for(let i=0;i<old.length;i++){
      p.fromBufferAttribute(g.attributes.position,i).applyMatrix4(object.matrixWorld)
      if(anchors.some(a=>insideLamp(p,a)))old[i]=1
    }
    const keep=[],indices=g.index.array
    const end=Math.min(indices.length,g.drawRange.start+g.drawRange.count)
    for(let j=g.drawRange.start;j<end;j+=3){
      const a=indices[j],b=indices[j+1],c=indices[j+2]
      if(!old[a]&&!old[b]&&!old[c])keep.push(a,b,c)
    }
    g.setIndex(keep)
    g.setDrawRange(0,Infinity)
  })
}

function lampAir(stands,flameTime){
  const material=new THREE.ShaderMaterial({
    uniforms:{flameTime},transparent:true,depthWrite:false,
    vertexShader:`uniform float flameTime;
      varying vec4 gleam;
      void main(){
        float h=uv.y;
        float id=float(gl_InstanceID),t=flameTime+id*3.73;
        vec3 p=position;
        if(mod(id,5.)<.5){
          float curl=h*6.1-t*1.94;
          p.xz*=.007+.041*h;
          p+=vec3(-.204+h*(.049+.059*sin(curl)),1.486+.386*h-position.y,.03*h*cos(curl));
          float alpha=.069*sin(h*3.14159)*(.52+.45*sin(curl));
          gleam=vec4(.61,.442,.278,alpha);
        }else{
          p*=vec3(.0035,.005,.0035)*(sin(h*3.14159)+.1);
          p+=vec3(cos(t*1.57)*.38,1.34+.279*sin(2.24*t),.32*sin(1.14*t));
          float blink=smoothstep(.12,.92,sin(3.32*t)+.28*cos(t*5.94));
          gleam=vec4(1.948,1.115,.36,.79*blink);
        }
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader:`varying vec4 gleam;
      void main(){
        gl_FragColor=gleam;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const air=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,5,5,true),material,5*stands.length)
  const matrix=new THREE.Matrix4()
  for(let i=0;i<air.count;i++){
    const {center,scale}=stands[Math.floor(i/5)]
    air.setMatrixAt(i,matrix.makeScale(scale,scale,scale).setPosition(center))
  }
  air.geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.34,0),.85)
  air.name='Wick smoke and fireflies'
  air.layers.set(1)
  return air
}

function festivalLamps(scene,anchors,compact,wicks) {
  const focus=bankLamps(scene,anchors,compact)
  const ends=[0,finishLine].map(line=>{
    const name=line?'Finish':'Start'
    const fixtures=anchors.filter(a=>Math.abs(a.center.z-line)<1.5)
    if(fixtures.length!==4)throw Error('Missing '+name+' line lamps')
    const group=new THREE.Group()
    group.name=name+' lamps'
    group.add(lampAir(fixtures,wicks.material.uniforms.flameTime))
    flowersAtLine(group,fixtures,line,compact)
    scene.add(group)
    return {group,line}
  })
  return z=>{
    focus(z)
    for(const {group,line} of ends)group.visible=Math.abs(z-line)<(compact?30:46)
  }
}

export function lampLight(scene,model,water,compact=false) {
  if(!scene?.isScene||!model?.isObject3D)throw TypeError('Missing lamp scene')
  const anchors=stands(model)
  if(anchors.length!==(water?66:8))throw Error('Check lamp layout '+anchors.length)
  removeCastings(model,anchors)
  const wicks=oilFlames(anchors,compact,Boolean(water))
  const landmarks=water?festivalLamps(scene,anchors,compact,wicks):null
  if(!water)pavilionLamps(scene,anchors,compact)
  const lights=Array.from({length:water?4:anchors.length},beacon)
  scene.add(wicks,...lights)
  const banks=[anchors.filter(s=>s.center.x<0),anchors.filter(s=>s.center.x>0)]
  if(water)water.material.uniforms.bankLamps={value:bankMap(banks)}
  const left=lights.slice(0,2),right=lights.slice(2)
  return (time,z=0)=>{
    landmarks?.(z)
    flicker(wicks,anchors,time)
    if(!water){
      lights.forEach((light,i)=>illuminate(light,anchors[i],time))
      return
    }
    nearest(banks[0],left,z+1.34,time)
    nearest(banks[1],right,z+1.34,time)
  }
}
