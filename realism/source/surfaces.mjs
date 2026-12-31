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

function faces(){
  return `
    vec2 face=features.xy/max(features.z,.001);
    float pixel=max(.0007,fwidth(face.y)*.52);
    if(features.z>.85 && pixel<.026){
      float side=abs(face.x);
      vec2 socket=vec2(side-.032,face.y-.194);
      float lid=.0041*(1.-features.w)*max(0.,1.-pow(abs(socket.x)/.014,2.));
      float eye=1.-smoothstep(lid-pixel,lid+pixel,abs(socket.y-.067*socket.x));
      eye*=1.-smoothstep(.013,.016+pixel,abs(socket.x));
      float iris=smoothstep(.0045-pixel,.0065+pixel,length(socket));
      vec3 pigment=mix(vec3(.014,.007,.005),vec3(.185,.128,.095),iris);
      diffuseColor.rgb=mix(diffuseColor.rgb,pigment,eye*(1.-features.w));
      float brow=socket.y-.013+.19*abs(socket.x);
      float line=1.-smoothstep(.001,.004+pixel,abs(brow));
      diffuseColor.rgb*=1.-.74*line*(1.-smoothstep(.014,.023,abs(socket.x)));
      float lip=face.y-.12-.006*smoothstep(0.,.024,side);
      float mouth=1.-smoothstep(.002,.006+pixel,abs(lip));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.059,.012,.009),mouth*(1.-smoothstep(.016,.026,side)));
    }`
}

function spectator(normalMap) {
  const m=new THREE.MeshStandardMaterial({name:'Spectator',roughness:.855,vertexColors:true,
    normalMap,normalScale:new THREE.Vector2(.19,.19)})
  m.userData.passingTeam={value:new THREE.Vector2()}
  m.onBeforeCompile=shader=>{
    supporters(shader,m.userData.passingTeam)
    const varyings='varying vec2 threads; varying vec4 features;\n'
    shader.vertexShader=varyings+'attribute vec2 portrait;\n'+shader.vertexShader.replace('#include <color_vertex>',`
      #include <color_vertex>
      threads=vec2(uv.x,1.-uv.y);
      features=vec4(portrait,step(.03,portrait.y),0.);
      #ifdef USE_INSTANCING_COLOR
        float complexion=fract(dot(instanceMatrix[3].xz,vec2(.443,.821)));
        float blink=fract(passingTeam.x*(.174+.162*complexion)+complexion*8.73);
        features.w=1.-smoothstep(.004,.024,abs(blink-.5));
        vColor.rgb=color.rgb*mix(vec3(.74,.79,.82),vec3(1.33,1.22,1.16),complexion);
        if(uv.x>2.) {
          float clothLight=max(max(color.r,color.g),color.b);
          float trim=smoothstep(.91,.99,threads.y);
          vec3 dye=mix(instanceColor.rgb,instanceColor.brg,trim);
          vColor.rgb=mix(color.rgb,(.15+.78*clothLight)*dye,.74);
        }
      #endif`)
    shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float fabric=step(2.,threads.x);
      float seam=threads.x*91.+2.8*sin(5.*threads.y+threads.x*13.);
      float fold=.71+.29*smoothstep(-.93,.64,cos(seam));
      float drape=1.-smoothstep(.84,1.,threads.y);
      diffuseColor.rgb*=mix(1.,fold,fabric*drape*(1.-smoothstep(.75,3.,fwidth(seam))));
      float hem=min(abs(threads.y-.225),abs(threads.y-.271)*2.);
      float width=max(.002,fwidth(threads.y)*.55);
      float gold=1.-smoothstep(.014-width,.014+width,hem);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.762,.441,.115),gold*fabric*.82);
      ${faces()}`)
  }
  return m
}

// Catch a small piece of the bright sky on the eye surface. The existing
// eyelids and the alpha mask control how much of it can be seen.
function eyeLight(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 eyeRay=reflect(-normalize(vViewPosition),normal);
    vec3 skyRay=transformDirectionByInverseViewMatrix(eyeRay,viewMatrix);
    float sky=smoothstep(.035,.41,skyRay.y);
    float catchlight=pow(saturate(dot(skyRay,normalize(vec3(-.54,.68,.49)))),28.);
    outgoingLight+=vec3(.012,.014,.017)*sky+vec3(.47,.362,.218)*catchlight;
    #include <opaque_fragment>`)
}

function muzzle(shader){
  shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    float muzzleGrain=texture2D(roughnessMap,vRoughnessMapUv*1.84).g;
    float pores=smoothstep(.44,.81,muzzleGrain);
    diffuseColor.rgb*=.79+.51*pores;
    roughnessFactor=clamp(roughnessFactor+.19*(pores-.36),.29,.61);`)
    .replace('#include <clearcoat_normal_fragment_maps>',`#include <clearcoat_normal_fragment_maps>
    clearcoatNormal=normalize(mix(clearcoatNormal,normal,.76));`)
}

function eye(map) {
  const iris=new THREE.MeshPhysicalMaterial({name:'Cornea',map,alphaTest:.32,vertexColors:true,
    ior:1.375,specularIntensity:.177,roughness:.51})
  iris.onBeforeCompile=shader=>{
    eyeLight(shader)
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
    float dampTie=smoothstep(1.12,1.54,restPoint.y)*dyed;
    diffuseColor.rgb+=clothHue*(.33+.28*yarn)*dyed*(1.-.58*dampTie);
    diffuseColor.rgb*=1.-dampTie*(.16+.24*water);
    float twist=dot(restPoint,vec3(1230.,1680.,890.))+2.1*grain;
    float fibre=sin(twist)*(1.-smoothstep(.65,3.14,fwidth(twist)));
    diffuseColor.rgb*=1.+(.21*fibre+.38*(grain-.6))*(1.-dyed);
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

function fineDetails(source,name) {
  if(name==='Groom'||name==='Fibres'||name==='Lash')source.side=THREE.DoubleSide
  if(name==='Eyes')Object.assign(source,{roughness:.2,onBeforeCompile:eyeLight})
  return source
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
  if(!properties[name])return fineDetails(source,name)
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
  if(name==='Muzzle')Object.assign(m,{roughness:.463,ior:1.374,specularIntensity:.586,onBeforeCompile:muzzle})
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

// Compress only the band of curls covered by the headcloth in the bind pose.
function tuckCurls(mesh) {
  const {bones,boneInverses}=mesh.skeleton
  const head=bones.findIndex(b=>b.name.startsWith('Head'))
  if(head<0)throw Error('Missing head joint for the hair')
  const local=boneInverses[head].clone().multiply(mesh.bindMatrix)
  const back=local.clone().invert(),point=new THREE.Vector3()
  const p=mesh.geometry.attributes.position
  for(let i=0;i<p.count;i++){
    point.fromBufferAttribute(p,i).applyMatrix4(local)
    const {x,y,z}=point
    if(y<.184 || y>.264)continue
    const radius=Math.hypot(x,(z-.011)*.793)
    if(radius<=.082)continue
    const grip=THREE.MathUtils.smoothstep(y,.184,.2)*(1-THREE.MathUtils.smoothstep(y,.235,.264))
    const scale=1-grip*(1-.082/radius)
    point.set(x*scale,y,.011+(z-.011)*scale).applyMatrix4(back)
    p.setXYZ(i,point.x,point.y,point.z)
  }
}

// Measure the inward bend along neighbouring edges once, so the folds
// between fingers and under the nose stay shaded as the runner moves.
function skinCreases(mesh){
  const {position,normal,color,skinIndex}=mesh.geometry.attributes
  const detail=mesh.skeleton.bones.map(b=>/^(Palm[LR]|Head|Jaw)/.test(b.name))
  const edge=new THREE.Vector3(),axis=new THREE.Vector3(),start=new THREE.Vector3()
  const amount=new Float32Array(position.count),samples=new Uint16Array(position.count)
  const index=mesh.geometry.index.array
  for(let i=0;i<index.length;i++){
    const v=index[i]
    if(!detail[skinIndex.getX(v)])continue
    const next=index[i%3===2?i-2:i+1]
    edge.fromBufferAttribute(position,next).sub(start.fromBufferAttribute(position,v)).normalize()
    amount[v]+=Math.max(0,edge.dot(axis.fromBufferAttribute(normal,v)))
    samples[v]++
  }
  for(let v=0;v<position.count;v++){
    if(!samples[v])continue
    const shade=THREE.MathUtils.smoothstep(amount[v]/samples[v],.018,.265)
    color.setXYZ(v,color.getX(v)*(1-.45*shade),color.getY(v)*(1-.56*shade),color.getZ(v)*(1-.59*shade))
  }
}

function dressSubjects(assets,surfaces) {
  const cache=new Map()
  for(const [name,asset] of Object.entries(assets)){
    if(!asset.scene)continue
    if(name==='Red'||name==='Indigo')asset.scene.userData.mudLoad={value:0,runTime:{value:0}}
    asset.scene.traverse(o=>{
      if(!o.isMesh)return
      const original=o.material
      if(o.isSkinnedMesh && original.name==='Groom' && (name==='Red'||name==='Champion'))tuckCurls(o)
      if(o.isSkinnedMesh && original.name==='Athlete')skinCreases(o)
      if(!cache.has(original))cache.set(original,dress(original,surfaces,asset.scene.userData.mudLoad,name.endsWith('Dance')))
      o.material=cache.get(original)
      o.receiveShadow=true
      if(name==='Landscape' || name==='Pavilion')o.castShadow=['Timber','Palm','Weave','Silk','Brass','Canopy'].includes(o.material.name)
    })
  }
}
