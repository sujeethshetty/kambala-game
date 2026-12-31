import * as THREE from 'three'
import {ImprovedNoise} from 'three/addons/math/ImprovedNoise.js'
import {floodedTrack,disturb} from './paddy.mjs'
import {beadLight,sprayMesh} from './spray.mjs'
import {rice} from './rice.mjs'
import {railFlowers} from './garlands.mjs'
import {egrets} from './egret.mjs'
import {lampLight} from './lamps.mjs'
import {coconutPalms} from './coconut.mjs'
import {dressPavilion} from './pavilion.mjs'
import {finishLine} from './heat.mjs'

function vapour() {
  return `uniform float evening;
    float hash(vec2 p){
      vec3 q=fract(p.xyx*vec3(.1121,.1031,.0953));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 p){
      vec2 id=floor(p),f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(id),hash(id+vec2(1,0)),f.x),
                 mix(hash(id+vec2(0,1)),hash(id+1.),f.x),f.y);
    }
    float clouds(vec2 p){
      float vapor=0.,weight=.481;
      float span=length(fwidth(p));
      for(int i=0;i<6;i++){
        vapor+=weight*mix(noise(p),.5,smoothstep(.28,1.,span));
        p=mat2(1.66,-1.212,1.212,1.66)*p+vec2(4.4,17.);
        span*=2.055;
        weight*=.53;
      }
      return vapor;
    }`
}

function sky(scene,center=0,sunAxis={value:new THREE.Vector3(-.233,.021,.965).normalize()}) {
  const material=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms:{evening:{value:0},sunAxis},
    vertexShader:`varying vec3 ray;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        ray=world.xyz-cameraPosition;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`varying vec3 ray;
      uniform vec3 sunAxis;
      ${vapour()}
      void main(){
        vec3 v=normalize(ray);
        float h=max(0.,v.y);
        float d=distance(v,sunAxis);
        vec2 p=v.xz*vec2(2.43,3.31)/(h+.079)+vec2(.006,.002)*evening;
        float cloud=clouds(p+noise(p*.77)*.58);
        float edge=smoothstep(.34,.47,cloud)*(1.-smoothstep(.49,.66,cloud));
        float low=1.-smoothstep(.03,.26,h);
        vec3 c=mix(vec3(.935,.371,.164),vec3(.167,.172,.272),smoothstep(0.,.17,h));
        c=mix(c,vec3(.018,.058,.139),smoothstep(.027,.314,h));
        c=mix(c,vec3(.009,.018,.049),smoothstep(.268,.82,h));
        vec3 shade=mix(vec3(.031,.041,.092),vec3(.328,.145,.089),low);
        shade+=vec3(.751,.276,.087)*edge*(low+.51/(.58+3.*d));
        c=mix(c,shade,.865*smoothstep(.38,.654,cloud));
        c=mix(c,vec3(.88,.38,.216),.48*(1.-smoothstep(.018,.168,h)));
        c+=vec3(1.,.525,.163)*(.011/(.014+d*d))*(1.2-.64*cloud);
        c+=vec3(8.3,3.49,1.317)*(1.-smoothstep(.015,.0179,d));
        c=mix(vec3(.062,.039,.051),c,smoothstep(-.063,.013,v.y));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const dome=new THREE.Mesh(new THREE.SphereGeometry(431,48,24),material)
  dome.name='Sky'
  dome.position.z=center
  dome.renderOrder=-2
  scene.add(dome)
  return t=>{material.uniforms.evening.value=t}
}

function light(scene,stage,resolution) {
  const hemi=new THREE.HemisphereLight(stage?0xe1eeff:0xc4d9ff,stage?0xb98f67:0xa68173,stage?.58:.74)
  const main=new THREE.DirectionalLight(stage?0xffdfbc:0xffcf99,stage?2.52:3.24)
  const fill=new THREE.DirectionalLight(0xadcdff,stage?.458:.47)
  const rim=new THREE.DirectionalLight(0xff9853,stage?1.31:0)
  rim.position.set(2.47,2.7,stage?-4.2:-5.7)
  fill.position.set(4.46,5.9,.76)
  main.castShadow=true
  main.shadow.mapSize.set(resolution,resolution)
  main.shadow.normalBias=stage?.014:.008
  main.shadow.bias=stage?-.000057:-.000034
  main.shadow.radius=stage?4.8:2.68
  main.shadow.intensity=stage?.93:.86
  const radius=stage?5.6:9.6
  Object.assign(main.shadow.camera,{left:-radius,right:radius,top:stage?radius:4.8,bottom:stage?-radius:-4.8,near:.25,far:stage?42:78})
  main.shadow.camera.updateProjectionMatrix()
  scene.add(hemi,main,main.target,rim,fill)
  const right=new THREE.Vector3(),up=new THREE.Vector3()
  return (z,sun=null)=>{
    if(!stage){
      hemi.intensity=sun?.74:.427
      hemi.color.setHex(sun?0xc4d9ff:0xe1eeff)
      hemi.groundColor.setHex(sun?0xa68173:0xb98f67)
      main.color.setHex(sun?0xffcf99:0xffddbe)
    }
    if(sun){
      // Stabilise the two light-space coordinates to whole shadow texels.
      right.set(sun.z,0,-sun.x).normalize()
      up.crossVectors(sun,right)
      const at=main.target.position.set(3.2,1.13,z)
      const snap=(axis,step)=>at.addScaledVector(axis,Math.round(axis.dot(at)/step)*step-axis.dot(at))
      snap(right,2*radius/resolution)
      snap(up,radius/resolution)
      main.position.copy(at).addScaledVector(sun,49)
      return
    }
    const x=stage?0:1.64
    main.position.set(x-(stage?5.1:6.38),stage?4.58:5.82,z+(stage?6.13:12.08))
    main.target.position.set(x,.5,z)
  }
}

function splashSeeds(count) {
  const f=n=>n-Math.floor(n)
  return Array.from({length:count},(_,i)=>{
    const a=2.399963*i,mud=i%6===0
    const speed=.55+2.72*f(.3943*i)
    const lift=1.08+(mud?1.62:3.03)*f(.7673*i)
    const x=Math.cos(a),z=Math.sin(a)
    return {x,z,speed,lift,depth:f(.813*i)-.5,birth:.112*f(.3827*i),
      size:(mud?.019:.0098)*(.39+.87*f(.3165*i)),mud}
  })
}

function impactWater(scene,sun) {
  const seed=splashSeeds(1340)
  const spray=new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2),beadLight(sun),seed.length)
  spray.name='Fall spray'
  spray.setColorAt(0,new THREE.Color())
  spray.instanceColor.setUsage(THREE.DynamicDrawUsage)
  spray.frustumCulled=false
  const pose=new THREE.Matrix4()
  scene.add(spray)
  const tint=new THREE.Color()
  return ({x,y,z:t})=>{
    spray.visible=t>0 && t<1
    if(!spray.visible)return
    spray.position.set(x,.071,y)
    spray.count=0
    for(const drop of seed) {
      const u=t-drop.birth,h=u*(drop.lift-4.905*u)
      if(h<=0)continue
      const drag=drop.mud?.63:1.54
      const r=.15+drop.speed*(-Math.expm1(-drag*u))/drag
      const size=drop.size*Math.min(1,h*47)
      const speed=drop.speed*Math.exp(-drag*u)
      pose.makeScale(size,.29*size*(drop.lift-9.81*u),size)
      pose.elements[4]=.29*size*drop.x*speed
      pose.elements[6]=.29*size*(drop.z*speed+.44)
      pose.setPosition(drop.x*r,h,drop.z*r+drop.depth*.86+u*.44)
      spray.setMatrixAt(spray.count,pose)
      const color=drop.mud?0x452a1b:drop.depth>0?0xffebc9:0xdbab7a
      spray.setColorAt(spray.count++,tint.setHex(color).multiplyScalar(.78+drop.depth*.69))
    }
    spray.instanceMatrix.needsUpdate=true
    if(spray.instanceColor)spray.instanceColor.needsUpdate=true
  }
}

// The exported blue cloth shares a batch with the rail ties. The shafts
// and finials likewise share timber and brass with the fence and oil lamps.
function clearStandards(bank,station) {
  if(!bank?.isObject3D)throw Error('Missing course endpoint')
  const banner=bank.children.find(o=>o.material.name==='Banner')
  if(banner)bank.remove(banner)
  const z=station-bank.position.z
  for(const mesh of bank.children){
    const kind=mesh.material.name
    if(!['Timber','Brass','Weave'].includes(kind))continue
    const g=mesh.geometry,p=g.attributes.position,index=g.index.array,kept=[]
    for(let j=0;j<index.length;j+=3){
      const i=index[j],x=p.getX(i)
      const pole=Math.abs(p.getZ(i)-z)<.12 && (Math.abs(x+4.95)<.12 || Math.abs(x-10.82)<.12)
      if(kind==='Weave'?p.getY(i)>3:pole)continue
      kept.push(i,index[j+1],index[j+2])
    }
    g.setIndex(kept)
  }
}

// An unbroken, lower forest ridge gives the two exported ranges foreground
// parallax. Join the last section to the first so both ends of the course work.
function foothills(landscape,compact){
  const material=landscape.getObjectByName('Start_bank').children.find(m=>m.material.name==='Canopy')?.material
  if(!material)throw Error('Missing distant ridges')
  const steps=compact?1408:2816,points=[],colour=[],faces=[]
  const {sin,cos}=Math
  const terrain=new ImprovedNoise()
  for(let i=0;i<steps;i++){
    const a=i*2*Math.PI/steps
    const dx=sin(a),dz=cos(a)
    const spur=18*terrain.noise(5*dx,5*dz,.43)
    const height=3.48+2.9*terrain.noise(4*dx,4*dz,5.8)+1.63*terrain.noise(13*dx,13*dz,.31)
    for(let j=0;j<4;j++){
      const u=j/3,r=117+27*u+spur+9*cos(7*a)
      const x=r*dx,z=(finishLine/2+r)*dz
      const trees=terrain.noise(x*.56,z*.56,1.42)
      const slope=terrain.noise(x*.072,z*.072,.72)
      points.push(3.2+x,-1+u*(1+height+1.74*slope+.74*trees),finishLine/2+z)
      colour.push(.025,.34+.15*trees+.06*slope,.058)
      const k=4*i+j,next=4*((i+1)%steps)+j
      if(j)faces.push(k-1,k,next-1,next-1,k,next)
    }
  }
  const shape=new THREE.BufferGeometry()
  shape.setAttribute('position',new THREE.Float32BufferAttribute(points,3))
  shape.setAttribute('color',new THREE.Float32BufferAttribute(colour,3))
  shape.setIndex(faces)
  shape.computeVertexNormals()
  const ridge=new THREE.Mesh(shape,material)
  ridge.name='Wooded foothills'
  ridge.castShadow=true
  return ridge
}

export function raceField(scene,landscape,spray,soil,quality) {
  if(!scene?.isScene || !landscape.scene || !spray || !quality?.shadow)throw Error('Missing field elements')
  scene.fog=new THREE.FogExp2(0x8391b6,.00647)
  const water=floodedTrack(soil,quality.water)
  const sun=water.material.uniforms.sunDirection
  const evening=sky(scene,finishLine/2,sun)
  const track=light(scene,false,quality.shadow)
  clearStandards(landscape.scene.getObjectByName('Start_bank'),0)
  clearStandards(landscape.scene.getObjectByName('Finish_bank'),finishLine)
  const lamps=lampLight(scene,landscape.scene,water,quality.compact)
  const landing=impactWater(scene,sun)
  const splashes=[0,1].map(()=>sprayMesh(spray,water.material.uniforms.normalSampler.value,water.material.uniforms,quality.tier==='low'))
  splashes.forEach(({mesh},i)=>{mesh.name='Spray '+i;scene.add(mesh)})
  const palms=coconutPalms(landscape.scene,quality.compact)
  landscape.scene.traverse(obj=>{if(obj.isMesh)obj.receiveShadow=true})
  scene.add(landscape.scene,water,foothills(landscape.scene,quality.compact))
  railFlowers(scene)
  const breeze=rice(scene,quality.compact)
  const flight=egrets(scene)
  return (t,teams,z=teams[0].z,title=false)=>{
    track(z,title?null:sun.value)
    lamps(t,z)
    evening(t)
    breeze(t,z)
    palms(z)
    flight(Math.max(teams[0].z,teams[1].z))
    disturb(water,teams,t,spray)
    landing(water.material.uniforms.impact.value)
    splashes.forEach(({draw,mesh},i)=>{
      mesh.position.set(teams[i].x,0,teams[i].z)
      draw(t,teams[i])
    })
  }
}

function petals() {
  const blade=new THREE.SphereGeometry(.013,7,5)
  const p=blade.attributes.position
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    p.setXYZ(i,x*(.85+32*y),y*2.12,z*.28+x*x*41+y*y*22)
  }
  blade.computeVertexNormals()
  const flowers=new THREE.InstancedMesh(blade,new THREE.MeshStandardMaterial({
    roughness:.72,color:0xffe69c,side:THREE.DoubleSide}),150)
  const colors=[0xffc32b,0xff9b1d,0xf5dc86,0xffb623,0xcf242c].map(c=>new THREE.Color(c))
  for(let i=0;i<flowers.count;i++)flowers.setColorAt(i,colors[i%5])
  return flowers
}

function courtyard(hall) {
  const clay=hall.scene.getObjectsByProperty('isMesh',true).find(mesh=>mesh.material.name==='Clay')?.material
  if(!clay)throw Error('No laterite material for the courtyard')
  const ground=new THREE.PlaneGeometry(64,64)
  const uv=ground.attributes.uv
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*64,uv.getY(i)*64)
  const floor=new THREE.Mesh(ground,new THREE.MeshStandardMaterial({
    color:0x84533f,roughness:.853,map:clay.map,normalMap:clay.normalMap,
    normalScale:new THREE.Vector2(.56,.56),roughnessMap:clay.roughnessMap
  }))
  floor.name='Courtyard'
  floor.rotation.x=-Math.PI/2
  floor.position.y=-.734
  floor.receiveShadow=true
  return floor
}

export function awardField(scene,hall,resolution) {
  if(!scene?.isScene||!hall.scene)throw Error('Missing pavilion')
  const evening=sky(scene)
  const glow=lampLight(scene,hall.scene,null,resolution<2048)
  dressPavilion(scene,hall.scene,resolution<2048)
  light(scene,true,resolution)(0)
  hall.scene.traverse(o=>{if(o.isMesh)o.receiveShadow=true})
  scene.add(hall.scene,courtyard(hall))
  const flowers=petals()
  const dummy=new THREE.Object3D()
  const fract=x=>x-Math.floor(x)
  flowers.frustumCulled=false
  scene.add(flowers)
  return time=>{
    evening(time)
    glow(time)
    for(let j=0;j<flowers.count;j++){
      const t=Math.min(time,(1.52+6.65*fract(j*.618))/(.713+.34*fract(j*.167)))
      dummy.position.set(6.43*fract(j*.373)-3.131+.27*Math.sin(t*3+j),
        1.533+6.65*fract(j*.618)-(.713+.34*fract(j*.167))*t,1.12-3*fract(j*.857)+.19*Math.cos(t*2+j))
      dummy.rotation.set(t*4+j,t*3.8+j,j+t)
      dummy.scale.set(1.24,1.07,.93)
      dummy.updateMatrix()
      flowers.setMatrixAt(j,dummy.matrix)
    }
    flowers.instanceMatrix.needsUpdate=true
  }
}
