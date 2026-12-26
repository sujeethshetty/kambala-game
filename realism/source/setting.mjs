import * as THREE from 'three'
import {oilFlames,flicker} from './lamps.mjs'
import {turnedLamps} from './deepa.mjs'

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

export function setting(scene) {
  const sky=scene?.getObjectByName('Sky')
  const water=scene?.getObjectByName('Flooded lanes')
  if(!sky||!water||!scene.fog)throw Error('Missing paddy field')
  const props=new THREE.Group()
  props.name='Festival entrance'
  const bases=[],braziers=[]
  for(const side of [-1,1]) {
    const center=new THREE.Vector3(3.2+side*6.54,.225,-5.92)
    const glow=new THREE.PointLight(0xff9b37,5.84,4.41)
    glow.position.copy(center)
    glow.position.y+=1.52*1.3
    bases.push({center,scale:1.52,ornate:true})
    braziers.push(glow)
    props.add(glow)
  }
  const compact=water.material.uniforms.mirrorSampler.value.image.width<1000
  const wicks=oilFlames(bases,compact,true)
  props.add(turnedLamps(bases,compact),wicks)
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
