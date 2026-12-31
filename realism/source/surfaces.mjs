import * as THREE from 'three'
import {EXRLoader} from 'three/addons/loaders/EXRLoader.js'
import {supporters} from './stands.mjs'

function tile(data,n,format) {
  const texture=new THREE.DataTexture(data,n,n,format)
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping
  texture.minFilter=THREE.LinearMipmapLinearFilter
  texture.magFilter=THREE.LinearFilter
  texture.anisotropy=4
  texture.generateMipmaps=true
  texture.needsUpdate=true
  return texture
}

function normalTile(source,compact) {
  const size=compact?1024:2048,mask=size-1
  const height=compact?new Uint8Array(size*size):source
  if(compact)for(let i=0;i<height.length;i++){
    const offset=4*i-2*(i&mask)
    height[i]=(source[offset]+source[offset+1]+source[offset+2048]+source[offset+2049]+2)>>2
  }
  const xy=new Uint8Array(size*size*2)
  const step=compact?.006:.012
  for(let i=0;i<height.length;i++) {
    const x=i&mask,row=i-x
    const u=(height[row+((x-1)&mask)]-height[row+((x+1)&mask)])*step
    const v=(height[(i-size)&(height.length-1)]-height[(i+size)&(height.length-1)])*step
    const scale=127.5/Math.sqrt(1+u*u+v*v)
    xy[2*i]=Math.round(127.5+u*scale)
    xy[2*i+1]=Math.round(127.5+v*scale)
  }
  return tile(xy,size,THREE.RGFormat)
}

function maps(bytes,compact) {
  const n=1024,raw=new Uint8Array(bytes)
  if(raw.length!==6*n*n+4||String.fromCharCode(...raw.subarray(0,4))!=='KPB1')throw Error('Invalid surface fields')
  const normalMap=normalTile(raw.subarray(4,4+4*n*n),compact)
  const shading=raw.subarray(4+4*n*n)
  const albedo=new Uint8Array(n*n)
  const mask=new Uint8Array(2*n*n)
  for(let i=0;i<mask.length;i+=2) {
    const tint=shading[i]
    albedo[i/2]=tint
    mask[i]=Math.min(255,166+tint*.45)
    mask[i+1]=shading[i+1]
  }
  const map=tile(albedo,n,THREE.RedFormat)
  map.colorSpace=THREE.LinearSRGBColorSpace
  const roughnessMap=tile(mask,n,THREE.RGFormat)
  return {map,roughnessMap,aoMap:roughnessMap,normalMap}
}

function atlas(bytes,channels) {
  const size=new DataView(bytes).getUint32(0,true)
  if(![1024,2048].includes(size) || bytes.byteLength!==4+channels*size*size)throw Error('Invalid fitted colour map')
  const color=new Uint8Array(bytes,4)
  const rgba=new Uint8Array(size*size*4)
  for(let i=0;i<size*size;i++){
    const k=channels*i
    rgba[i*4]=color[k]
    rgba[i*4+1]=color[k+1]
    rgba[i*4+2]=color[k+2]
    rgba[i*4+3]=channels===4?color[k+3]:255
  }
  const tex=tile(rgba,size,THREE.RGBAFormat)
  tex.colorSpace=THREE.SRGBColorSpace
  tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping
  tex.channel=1
  return tex
}

function sunset(raw) {
  const t=new EXRLoader().parse(raw)
  if(!t?.data || t.width!==2*t.height)throw Error('Invalid sunset environment')
  const env=new THREE.DataTexture(t.data,t.width,t.height,t.format,t.type)
  env.name='Venice Sunset · Greg Zaal'
  env.mapping=THREE.EquirectangularReflectionMapping
  env.minFilter=env.magFilter=THREE.LinearFilter
  env.colorSpace=THREE.LinearSRGBColorSpace
  env.needsUpdate=true
  return env
}

// Each patch catches a drop at a different point in the run. Keep its position
// in rest space so it travels with the limb, including on a replay.
function spatters() {
  return `
    vec2 streak=vec2(p.x+.38*p.y,p.y-.16*p.x);
    float flecks=texture2D(earth,streak*vec2(1.71,.97)).r;
    float edge=.71*flecks+.19*broken+.1*band;
    float width=max(.032,.44*fwidth(edge));
    float drop=smoothstep(.774-width,.774+width,edge);
    float arrival=.75*smoothstep(.37,.82,soil)+.19*smoothstep(.28,1.48,heights.x);
    float build=mudLoad*(.67+.33*smoothstep(4.,31.,runTime));
    float splatter=drop*smoothstep(arrival,arrival+.043,build);
    splatter*=1.-smoothstep(.47+.73*band,1.46,heights.x);
    deposit=max(deposit,.71*splatter);`
}

function silt(shader,soil,mudLoad) {
  shader.uniforms.earth={value:soil}
  shader.uniforms.mudLoad=mudLoad
  shader.uniforms.runTime=mudLoad.runTime||{value:0}
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 heights; varying vec3 restPoint;')
    .replace('#include <project_vertex>',`#include <project_vertex>
    restPoint=position;
    heights=vec2(position.y,(modelMatrix*vec4(transformed,1.)).y);`)
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
    varying vec2 heights;
    varying vec3 restPoint;
    uniform sampler2D earth;
    uniform float runTime;
    uniform float mudLoad;`)
    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    vec2 p=vec2(restPoint.x+.729*restPoint.z,restPoint.y+.163*restPoint.z);
    float soil=texture2D(earth,p*.914).r;
    float fine=texture2D(earth,p*4.23+.223).r;
    float band=texture2D(earth,p*vec2(2.63,.792)+vec2(.2,.4)).r;
    float broken=texture2D(earth,p*vec2(7.92,5.31)).r;
    float wet=1.-smoothstep(.065,.32,heights.y+.219*(fine-.595));
    float coverage=1.-smoothstep(.13,.44,heights.x+.89*(soil-.6)+.372*(band-.61));
    float islands=smoothstep(.626,.731,.41*band+.41*soil+.18*fine);
    float fringe=smoothstep(.54,.782,broken*.49+fine*.51);
    float lobes=smoothstep(.541,.726,.59*islands+.33*fringe+.08*broken);
    float lift=1.-smoothstep(.261,1.183,heights.x);
    float deposit=min(.94,.102*wet+mudLoad*(.93*coverage+lift*(.745*lobes+.23*islands)));
    ${mudLoad.runTime?spatters():''}
    vec3 clay=mix(vec3(.035,.016,.008),vec3(.119,.064,.033),smoothstep(.35,.783,fine));
    diffuseColor.rgb=mix(diffuseColor.rgb,clay,deposit);
    float glaze=smoothstep(.609,.787,band)*mudLoad;
    roughnessFactor=mix(roughnessFactor,.274,clamp(.48*wet+.52*deposit+.258*glaze,0.,1.));`)
    .replace('#include <clearcoat_normal_fragment_maps>',`#include <clearcoat_normal_fragment_maps>
    #ifdef USE_CLEARCOAT
      clearcoatNormal=normalize(mix(clearcoatNormal,normal,.48));
    #endif`)
}

// Integrate diffuse light over a curved patch of skin. Distances are in metres.
function diffusionSample(angle,spread) {
  let light=0,weight=0
  for(let j=-12;j<=12;j++){
    const offset=j/4
    const w=Math.exp(-.5*offset*offset)
    light+=w*Math.max(0,Math.cos(angle+offset*spread))
    weight+=w
  }
  return Math.round(255*light/weight)
}

function skinProfile() {
  const width=129,height=64
  const data=new Uint8Array(width*height*4)
  for(let i=0;i<width*height;i++){
    const angle=Math.acos(2*(i%width)/(width-1)-1)
    const curvature=160*Math.floor(i/width)/(height-1)
    data[4*i]=diffusionSample(angle,.0054*curvature)
    data[4*i+1]=diffusionSample(angle,.0024*curvature)
    data[4*i+2]=diffusionSample(angle,.0013*curvature)
    data[4*i+3]=255
  }
  const table=new THREE.DataTexture(data,width,height)
  table.minFilter=table.magFilter=THREE.LinearFilter
  table.needsUpdate=true
  return table
}

function surfaceLight(shader,profile=null,coverage='') {
  const anchor='reflectedLight.directDiffuse += irradiance * diffuseBRDF'
  let light=THREE.ShaderChunk.lights_physical_pars_fragment
  if(!light.includes(anchor))throw Error('Unknown direct diffuse shader')
  if(profile){
    shader.uniforms.diffusion={value:profile}
    light=light.replace('struct PhysicalMaterial {',`uniform sampler2D diffusion;
      struct PhysicalMaterial { vec3 tissueNormal; float curvature; float bare;`)
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
      material.tissueNormal=nonPerturbedNormal;
      float span=max(length(fwidth(vViewPosition)),.00001);
      material.curvature=clamp(length(fwidth(nonPerturbedNormal))/(160.*span),0.,1.);
      material.bare=${coverage};`)
  }
  const scatter=profile?`
    float incidence=dot(material.tissueNormal,directLight.direction);
    vec2 texel=vec2(64.*incidence+64.5,63.*material.curvature+.5)/vec2(129.,64.);
    vec3 diffuseSkin=textureLod(diffusion,texel,0.).rgb;
    irradiance=mix(irradiance,directLight.color*diffuseSkin,.67*material.bare);`:''
  light=light.replace(anchor,`
    float grazing=1.-saturate(dot(geometryNormal,geometryViewDir));
    float fresnelRim=grazing*grazing*grazing*grazing;
    float backLight=smoothstep(-.15,.73,-dot(geometryViewDir,directLight.direction));
    reflectedLight.directSpecular+=irradiance*fresnelRim*backLight*${profile?'.047*material.bare':'.072'};
    ${scatter}
    ${anchor}`)
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_pars_fragment>',light)
}

function hideLight(shader) {
  surfaceLight(shader)
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
    // Let the hair lie along the flank and curve round the shoulder in bind space.
    float wetLegs=1.-smoothstep(.42,1.38,heights.x+.19*(fine-.5));
    vec2 lay=vec2(restPoint.z+.38*restPoint.x,heights.x+.13*sin(3.1*restPoint.z)+.14*restPoint.x);
    vec2 coatGrain=texture2D(normalMap,lay*vec2(1.91,8.31)).rg*2.-1.;
    float fur=smoothstep(.14,.88,heights.x)*(1.-deposit);
    normal=normalize(normal+tbn*vec3(coatGrain*vec2(.21,.46)*fur,0.));
    float folds=texture2D(roughnessMap,lay*vec2(3.67,.79)).g;
    // Damp hair darkens in clumps. Keep its grain in the reflected light.
    float wetCoat=mudLoad*(1.-deposit)*smoothstep(.68,.84,.62*folds+.38*band);
    diffuseColor.rgb*=(.84+.39*folds)*(1.-.19*wetCoat);
    float hideRoughness=roughnessFactor+.105-.263*wetLegs+.124*(folds-.5);
    roughnessFactor=mix(clamp(hideRoughness,.35,.81),.385,wetCoat);`)
    .replace('#include <opaque_fragment>',`
    vec3 upWorld=transformDirectionByInverseViewMatrix(normal,viewMatrix);
    float slope=smoothstep(-.24,.96,upWorld.y);
    float grazing=1.-saturate(dot(normal,normalize(vViewPosition)));
    float hideEdge=grazing*grazing*grazing;
    vec3 skylight=vec3(.018,.023,.031)*(1.+.48*wetCoat)*slope*hideEdge;
    outgoingLight+=skylight*(1.-.74*deposit);
    #include <opaque_fragment>`)
}

function complexion(shader,surfaces,mudLoad) {
  silt(shader,surfaces.Earth.map,mudLoad||{value:.71})
  if(mudLoad)surfaceLight(shader)
  else surfaceLight(shader,surfaces.profile,'1.-deposit')
  shader.fragmentShader=shader.fragmentShader.replace('#include <metalnessmap_fragment>',`
      vec2 uv=vRoughnessMapUv;
      float oil=1.-vColor.a;
      float moisture=texture2D(roughnessMap,uv*.67).g;
      float tone=texture2D(earth,uv*2.17).r;
      float dust=texture2D(earth,uv*4.53+.351).r;
      vec2 runnels=p*vec2(6.76,.473);
      runnels.x+=.053*(soil-.48)+.042*sin(17.*heights.x);
      runnels.y+=runTime*.016;
      float flow=texture2D(earth,runnels).r;
      float trail=smoothstep(.667,.867,flow)*smoothstep(.27,.65,fine);
      float film=smoothstep(.854,1.14,heights.x)*smoothstep(0.,6.,runTime);
      float trickle=film*smoothstep(.67,.83,flow)*(1.-deposit);
      float beads=1.-smoothstep(.555,.792,moisture);
      float mottling=.59*tone+.41*dust-.52;
      diffuseColor.rgb*=vec3(1.021,.931,.864)+vec3(.87,.741,.622)*mottling;
      diffuseColor.rgb*=1.-.186*trail-.072*trickle;
      roughnessFactor=clamp(roughnessFactor-.134*oil-.047*beads-.168*trail-.112*trickle,.18,.86);
      #include <metalnessmap_fragment>`)
}

function lens(name) {
  if(name==='Tear film')return new THREE.MeshPhysicalMaterial({
    name,color:0x000000,ior:1.376,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    roughness:.095,clearcoat:.44,clearcoatRoughness:.091,envMapIntensity:1.86
  })
  const sweat=new THREE.MeshPhysicalMaterial({name,color:0x4f2e20,ior:1.333,transparent:true,
    opacity:.112,depthWrite:false,roughness:.143,clearcoat:.185,clearcoatRoughness:.126,envMapIntensity:.836})
  sweat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float edge=1.-saturate(dot(normal,normalize(vViewPosition)));
      float gleam=smoothstep(.117,.79,max(outgoingLight.r,outgoingLight.g));
      diffuseColor.a=.047+.127*edge*edge+.223*gleam;
      outgoingLight=min(outgoingLight,vec3(.92,.761,.571));
      #include <opaque_fragment>`)
  }
  return sweat
}

function spectator(normalMap) {
  const m=new THREE.MeshStandardMaterial({name:'Spectator',roughness:.855,vertexColors:true,
    normalMap,normalScale:new THREE.Vector2(.19,.19)})
  m.userData.passingTeam={value:new THREE.Vector2()}
  m.onBeforeCompile=shader=>{
    supporters(shader,m.userData.passingTeam)
    shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`
      #include <color_vertex>
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb=color.rgb;
        if(uv.x>2.) {
          float clothLight=max(max(color.r,color.g),color.b);
          float trim=smoothstep(.74,1.18,position.y);
          vec3 dye=mix(instanceColor.rgb,instanceColor.brg,trim);
          vec3 cloth=mix(color.rgb,clothLight*dye,.58);
          vColor.rgb=mix(cloth,vec3(dot(cloth,vec3(.21,.72,.07))),.28)*.88;
        }
      #endif`)
  }
  return m
}

function eye(map) {
  const iris=new THREE.MeshPhysicalMaterial({name:'Cornea',map,alphaTest:.32,vertexColors:true,
    ior:1.375,specularIntensity:.177,roughness:.51})
  iris.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      float pigment=smoothstep(.059,.239,diffuseColor.g);
      diffuseColor.rgb*=mix(vec3(.28,.3,.268),vec3(.78,.771,.695),pigment);`)
  }
  return iris
}

function racingCloth() {
  return `
    float redDye=smoothstep(.074,.15,vColor.r-2.12*vColor.g);
    float blueDye=smoothstep(.086,.17,vColor.b-vColor.r);
    float dyed=max(redDye,blueDye)*(1.-deposit);
    float weaveHeight=restPoint.y+.012*sin(restPoint.x*16.);
    float border=abs(weaveHeight-.832);
    float stripe=min(border,abs(weaveHeight-1.676));
    float thread=1.-smoothstep(.012,.018+fwidth(weaveHeight),abs(stripe-.032));
    thread*=1.-smoothstep(.02,.08,fwidth(weaveHeight));
    vec3 clothHue=mix(vec3(.44,.012,.008),vec3(.021,.134,.59),blueDye);
    diffuseColor.rgb+=clothHue*(.33+.28*yarn)*dyed;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85,.735,.424),.82*blueDye*thread*(1.-deposit));
    roughnessFactor=mix(.72+.11*yarn,roughnessFactor,dyed);`
}

function cotton(m,earth,mudLoad) {
  m.roughness=.976
  m.ior=1.366
  m.specularIntensity=.253
  m.sheen=.063
  m.sheenColor.setHex(0xaf8f67)
  m.sheenRoughness=.914
  m.onBeforeCompile=shader=>{
    if(mudLoad)silt(shader,earth,mudLoad)
    shader.uniforms.stainMap={value:earth}
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      uniform sampler2D stainMap;`).replace('#include <metalnessmap_fragment>',`
      vec2 loom=vMapUv;
      float yarn=texture2D(map,loom*2.413).r;
      float damp=texture2D(stainMap,loom*.348).r;
      float grain=texture2D(stainMap,loom*2.18).r;
      float water=smoothstep(.402,.769,damp+.28*(grain-.55));
      diffuseColor.rgb*=mix(.964,.66,water)*(.474+.73*yarn);
      roughnessFactor=max(roughnessFactor,.881-.15*water);
      ${mudLoad?racingCloth():''}
      #include <metalnessmap_fragment>`)
  }
  m.customProgramCacheKey=()=>mudLoad?'track cotton':'dry cotton'
}

function stageSkin(surfaces) {
  const m=new THREE.MeshPhysicalMaterial({name:'Stage skin',...surfaces.Skin,map:surfaces.athlete,
    vertexColors:true,roughness:.846,ior:1.386,specularIntensity:.371,normalScale:new THREE.Vector2(.53,.53)})
  m.onBeforeCompile=shader=>{
    surfaceLight(shader,surfaces.profile,'1.-powder')
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      vec3 skin=diffuseColor.rgb*vec3(.796,.704,.645);
      float skinTone=dot(skin,vec3(.32,.54,.14));
      float grain=texture2D(roughnessMap,vRoughnessMapUv*1.86).g;
      float powder=clamp(vColor.a+.08*(grain-.55),0.,1.);
      float value=clamp(.309+4.05*skinTone+.487*grain,.405,1.26);
      vec3 paste=vColor.rgb*value;
      diffuseColor.rgb=mix(skin,paste,powder);
      diffuseColor.a=1.;`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+.11*powder,.45,.94);`)
  }
  return m
}

function costume(m,onStage) {
  m.sheen=m.name==='Wool'?.507:onStage?.12:.39
  m.sheenColor.setHex(m.name==='Wool'?0x946850:0xb78e77)
  m.sheenRoughness=onStage?.89:.51
  m.side=THREE.DoubleSide
  if(!onStage)return
  m.roughness=.934
  m.specularIntensity=.31
  m.ior=1.376
  m.normalScale.multiplyScalar(m.name==='Wool'?.938:1.36)
}

function dress(source,surfaces,mudLoad,onStage) {
  const name=source.name.split('.')[0]
  if(name==='Canopy')return new THREE.MeshLambertMaterial({name,vertexColors:true})
  if(name==='Spectator')return spectator(surfaces.Cotton.normalMap)
  if(name==='Stage skin')return stageSkin(surfaces)
  if(name==='Jewel'||name==='Mirror'||name==='Pearl'){
    const pearl=name==='Pearl',gem=name==='Jewel'
    return new THREE.MeshPhysicalMaterial({name,vertexColors:true,metalness:source.metalness,
      roughness:pearl?.539:gem?.384:source.roughness,clearcoat:gem?.216:.071,clearcoatRoughness:pearl?.47:.303,
      ior:gem?1.564:1.446,envMapIntensity:gem?.954:1.047})
  }
  if(name==='Tear film'||name==='Sweat')return lens(name)
  if(name==='Cornea')return eye(surfaces.iris)
  const properties={
    FarRice:['Earth',1.6,1.46,0,0], Banner:['Cotton',.54,1.29,0,0],
    Athlete:['Skin',.356,.752,0,0], Silk:['Cotton',.408,1.21,0,0], Wool:['Cotton',1.23,1.18,0,0],
    Buffalo:['Hide',.948,1.386,0,0], Muzzle:['Skin',1.39,1.073,.21,.325],
    Skin:['Skin',.32,1.31,0,0], Horn:['Wood',.34,1.04,.11,.294],
    'Hoof wall':['Wood',.697,1.07,.059,.31],
    Clay:['Earth',1.26,1.32,.11,.32], Timber:['Wood',.82,1.35,.12,.33],
    Brass:['Wood',.16,1.41,.23,.18], Weave:['Cotton',.886,1.242,0,0],
    Palm:['Wood',.48,1.74,0,0]
  }
  if(!properties[name]){
    if(name==='Groom'||name==='Fibres'||name==='Lash')source.side=THREE.DoubleSide
    if(name==='Eyes')source.roughness=.126
    return source
  }
  const [pattern,strength,gain,clearcoat,gloss]=properties[name]
  const m=new THREE.MeshPhysicalMaterial({
    name,vertexColors:true,...surfaces[pattern],color:new THREE.Color(gain,gain,gain),
    roughness:source.roughness,metalness:source.metalness,clearcoat,clearcoatRoughness:gloss,
    normalScale:new THREE.Vector2(strength,strength),side:name==='Palm'?THREE.DoubleSide:source.side
  })
  if(mudLoad && name==='Timber')Object.assign(m,{roughness:.81,clearcoat:.048})
  if(mudLoad && name==='Brass')Object.assign(m,{roughness:.399,metalness:.87})
  if(name==='Weave')cotton(m,surfaces.Earth.map,mudLoad)
  if(name==='Buffalo'){
    m.sheen=.176
    m.sheenColor.setHex(0x887862)
    m.sheenRoughness=.804
  }
  if(name==='Athlete')Object.assign(m,{map:surfaces.athlete,ior:1.399,specularIntensity:.701,roughness:.536,clearcoat:.032,clearcoatRoughness:.314})
  if(name==='Banner')m.side=THREE.DoubleSide
  if(name==='Silk'||name==='Wool')costume(m,onStage)
  if(onStage && name==='Brass')Object.assign(m,{roughness:.613,clearcoat:.04,envMapIntensity:.85})
  if(name==='Horn')Object.assign(m,{roughness:.467,ior:1.469,specularIntensity:.688})
  if(name==='Skin')Object.assign(m,{roughness:.691,ior:1.415,specularIntensity:.726})
  if(name==='Muzzle')Object.assign(m,{roughness:.428,ior:1.374,specularIntensity:.586})
  if(name==='Buffalo')Object.assign(m,{roughness:.762,ior:1.41,specularIntensity:.651})
  if(mudLoad && ['Buffalo','Skin','Horn'].includes(name)){
    m.onBeforeCompile=shader=>{
      silt(shader,surfaces.Earth.map,mudLoad)
      if(name==='Buffalo')hideLight(shader)
    }
  }
  if(name==='Athlete'){
    m.onBeforeCompile=shader=>complexion(shader,surfaces,mudLoad)
    m.customProgramCacheKey=()=>mudLoad?'runner':'trophy'
  }
  return m
}

export async function finishSurfaces(assets,load,compact=false) {
  if(!assets?.Landscape||typeof load!=='function')throw TypeError('Missing subjects or textures')
  const surfaces={athlete:atlas(await load('Athlete.tex'),3),iris:atlas(await load('Iris.tex'),4),profile:skinProfile()}
  for(const [name,metres] of Object.entries({Hide:.965,Skin:.417,Cotton:.44,Wood:1.41,Earth:2.86})) {
    const set=maps(await load(name+'.pbr'),compact)
    for(const tex of Object.values(set))tex.repeat.setScalar(1/metres)
    surfaces[name]=set
  }
  const environment=sunset(await load('Venice.exr'))
  const apply=subjects=>dressSubjects(subjects,surfaces)
  apply(assets)
  return {environment,soil:surfaces.Earth.map,apply}
}

function dressSubjects(assets,surfaces) {
  const cache=new Map()
  for(const [name,asset] of Object.entries(assets)){
    if(!asset.scene)continue
    if(name==='Red'||name==='Indigo')asset.scene.userData.mudLoad={value:0,runTime:{value:0}}
    asset.scene.traverse(o=>{
      if(!o.isMesh)return
      const original=o.material
      if(!cache.has(original))cache.set(original,dress(original,surfaces,asset.scene.userData.mudLoad,name.endsWith('Dance')))
      o.material=cache.get(original)
      o.receiveShadow=true
      if(name==='Landscape' || name==='Pavilion')o.castShadow=['Timber','Palm','Weave','Silk','Brass','Canopy'].includes(o.material.name)
    })
  }
}
