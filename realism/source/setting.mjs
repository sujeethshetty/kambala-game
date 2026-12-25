import * as THREE from 'three'
import {oilFlames,flicker} from './lamps.mjs'

function sundown(source) {
  const material=source.clone()
  const start=material.fragmentShader.indexOf('float d=distance(v,')
  const end=material.fragmentShader.indexOf('gl_FragColor=vec4(c,1.)')
  if(start<0 || end<start)throw Error('Missing the field sky')
  material.uniforms=source.uniforms
  material.fragmentShader=material.fragmentShader.slice(0,start)+`
    float d=distance(v,normalize(vec3(-.057,.139,-1.)));
    vec2 p=v.xz*vec2(2.1,3.7)/(h+.126)+vec2(.004,.002)*evening;
    float mist=clouds(.65*p+noise(p*.53)*.51);
    float gap=smoothstep(.37,.65,mist);
    vec3 c=mix(vec3(3.4,.846,.14),vec3(.896,.202,.12),smoothstep(.013,.254,h));
    c=mix(c,vec3(.048,.067,.166),smoothstep(.061,.323,h));
    vec3 dusk=mix(vec3(.664,.164,.064),vec3(.075,.034,.063),smoothstep(.02,.34,h));
    c=mix(c,dusk,gap*.903);
    float lining=1.-smoothstep(.0,.134,abs(mist-.513));
    c+=vec3(1.,.341,.069)*lining*(.156+.079/(.21+3.*d));
    c+=vec3(1.,.439,.116)*(.018/(.007+d*d))*(1.04-.573*gap);
    c+=vec3(8.5,4.37,1.05)*(1.-smoothstep(.0218,.0229,d));
    `+material.fragmentShader.slice(end)
  return material
}

function standard(side) {
  const group=new THREE.Group()
  const brass=new THREE.MeshStandardMaterial({color:0xda9a3f,metalness:.63,roughness:.35})
  const pole=new THREE.Mesh(new THREE.CylinderGeometry(.028,.055,4.37,16),brass)
  pole.position.y=2.165
  const tip=new THREE.Mesh(new THREE.SphereGeometry(.091,16,10),brass)
  tip.scale.y=1.78
  tip.position.y=4.38
  const cloth=new THREE.ShaderMaterial({
    uniforms:{time:{value:0},side:{value:side},dye:{value:new THREE.Color(side<0?0xbf2217:0x0c4394)}},
    vertexShader:`uniform float time,side; varying vec2 weave; varying float shine;
    void main(){
      weave=uv;
      float u=uv.x;
      float wave=9.*u+uv.y*.79-2.*time+side*.85;
      float billow=sin(wave)+.27*cos(1.79*wave+2.*uv.y);
      vec3 p=vec3(-side*u*1.45,3.43+uv.y*.855-.286*u+.091*billow*u,.221*u*billow);
      shine=.72+.327*cos(wave)+.126*sin(1.79*wave);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
    fragmentShader:`uniform vec3 dye; varying vec2 weave; varying float shine;
    void main(){
      vec2 p=(weave-vec2(.265,.513))*vec2(1.64,1.);
      float r=length(p);
      float rim=.212+.045*cos(atan(p.y,p.x)*16.);
      float sun=max(1.-smoothstep(.132,.143,r),step(r,rim)*step(.166,r));
      float border=step(.481,abs(weave.y-.5))+step(.461,abs(weave.y-.5))*step(abs(weave.y-.5),.466);
      vec3 color=mix(dye,vec3(1.68,.81,.165),min(1.,sun+border));
      gl_FragColor=vec4(color*shine,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,side:THREE.DoubleSide
  })
  const flag=new THREE.Mesh(new THREE.PlaneGeometry(1,1,44,12),cloth)
  flag.frustumCulled=false
  group.add(pole,flag,tip)
  group.position.set(3.2+side*5.19,.2,-6.93)
  return {group,time:cloth.uniforms.time}
}

function lamp() {
  const group=new THREE.Group()
  const profile=[[.246,0],[.263,.055],[.226,.105],[.135,.163],[.056,.26],[.039,.83],
    [.062,.89],[.19,.927],[.276,1.04],[.27,1.069],[.043,1.057],[.034,1.241],
    [.141,1.288],[.203,1.35],[.204,1.369],[.036,1.36],[.01,1.533]]
  const form=new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),48)
  const stem=new THREE.Mesh(form,new THREE.MeshStandardMaterial({color:0xd09a45,roughness:.29,metalness:.788}))
  const glow=new THREE.PointLight(0xff9b37,5.84,4.41)
  glow.position.set(0,1.3,0)
  group.add(stem,glow)
  return group
}

export function setting(scene) {
  const sky=scene?.getObjectByName('Sky')
  const water=scene?.getObjectByName('Flooded lanes')
  if(!sky||!water||!scene.fog)throw Error('Missing paddy field')
  const props=new THREE.Group()
  props.name='Festival entrance'
  const standards=[standard(-1),standard(1)]
  const deepa=lamp(),bases=[],braziers=[]
  for(const [i,side] of [-1,1].entries()) {
    const stand=i?deepa.clone():deepa
    stand.position.set(3.2+side*6.54,.225,-5.92)
    stand.scale.setScalar(1.52)
    bases.push({center:stand.position,scale:1.52})
    braziers.push(stand.children.find(o=>o.isPointLight))
    props.add(stand,standards[i].group)
  }
  const wicks=oilFlames(bases)
  props.add(wicks)
  const earlier=sky.material
  const sunset=sundown(earlier)
  const lights=scene.children.filter(o=>o.isDirectionalLight)
  const intensity=lights.map(o=>o.intensity)
  const fog=scene.fog.color.clone()
  const sun=water.material.uniforms.sunDirection.value
  const original=sun.clone()
  const ambient=scene.environmentIntensity
  return {
    enter(){
      sky.material=sunset
      lights.forEach((lamp,i)=>{lamp.intensity=[3.16,4.26,.56][i]})
      scene.fog.color.setHex(0xda965b)
      scene.environmentIntensity=.28
      sun.set(-.057,.139,-1).normalize()
      scene.add(props)
    },
    wave(time){
      for(const flag of standards)flag.time.value=time
      const energy=flicker(wicks,bases,time)
      braziers.forEach((light,i)=>{light.intensity=6.5*energy.getX(16*i)})
    },
    leave(){
      sky.material=earlier
      lights.forEach((lamp,i)=>{lamp.intensity=intensity[i]})
      scene.fog.color.copy(fog)
      scene.environmentIntensity=ambient
      sun.copy(original)
      scene.remove(props)
    },
    dispose(){
      sunset.dispose()
      props.traverse(obj=>{
        if(obj.isMesh){obj.geometry.dispose();obj.material.dispose()}
        if(obj.isInstancedMesh)obj.dispose()
      })
    }
  }
}
