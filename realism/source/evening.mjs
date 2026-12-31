import {BufferAttribute,Data3DTexture,LinearFilter,MeshDepthMaterial,RGBADepthPacking,RedFormat,RepeatWrapping,ShaderChunk} from 'three'
import {gust} from './rice.mjs'

// The wick ring is an area source. A finite radius keeps the bowl from
// reflecting a point of nearly infinite brightness through its own centre.
function lamplight(brass) {
  const chunk=ShaderChunk.lights_pars_begin
  const source='light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );'
  if(!chunk.includes(source))throw Error('Unknown point light shader')
  return chunk.replace(source,`
    float softDistance=sqrt(lightDistance*lightDistance+${brass?'1.29':'.464'});
    light.color*=getDistanceAttenuation(softDistance,pointLight.distance,pointLight.decay);`)
}

function mistVolume() {
  const size=32
  const density=new Uint8Array(size**3)
  let seed=71
  for(let i=0;i<density.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    density[i]=seed>>>24
  }
  const mist=new Data3DTexture(density,size,size,size)
  mist.format=RedFormat
  mist.wrapS=mist.wrapT=mist.wrapR=RepeatWrapping
  mist.magFilter=mist.minFilter=LinearFilter
  mist.needsUpdate=true
  return mist
}

function air(shader,field) {
  shader.uniforms.sunAxis=field.sunDirection
  shader.uniforms.mist=field.mist
  shader.uniforms.mistTime=field.time
  shader.vertexShader=shader.vertexShader
    .replace('#include <fog_pars_vertex>','varying vec3 hazeRay;')
    .replace('#include <fog_vertex>','hazeRay=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;')
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <fog_pars_fragment>',`#include <fog_pars_fragment>
      varying vec3 hazeRay;
      uniform vec3 sunAxis;
      uniform highp sampler3D mist;
      uniform float mistTime;

      // Integrate the low bank of mist along the visible ray, including in the mirror.
      float opticalDepth(vec3 dir,float rangeAir){
        const int steps=${field.compact?4:7};
        float stride=max(0.,min(rangeAir,104.)-10.)/float(steps);
        float sum=0.;
        vec3 wind=vec3(-.42,0.,.16)*mistTime;
        for(int i=0;i<steps;i++){
          vec3 p=cameraPosition+dir*(10.+(float(i)+.5)*stride);
          vec3 uvw=(p+wind)*vec3(.0037,.019,.0028);
          float vapor=textureLod(mist,uvw,0.).r;
          float layer=exp(-.46*max(0.,p.y)) * smoothstep(-.12,.12,p.y);
          sum+=layer*smoothstep(.23,.81,vapor);
        }
        return stride*sum*.0067;
      }`)
    .replace('#include <fog_fragment>',`
      float rangeAir=length(hazeRay);
      vec3 sight=hazeRay/max(rangeAir,.001);
      float amber=pow(max(0.,dot(sight,sunAxis)),9.);
      float above=max(0.,cameraPosition.y+hazeRay.y);
      float lowMist=exp(-above*.232);
      float depthAir=max(0.,rangeAir-11.)*fogDensity;
      float coverAir=1.-exp(-depthAir*depthAir*(.37+.69*lowMist));
      vec3 horizon=mix(fogColor,vec3(.237,.263,.465),.54);
      vec3 haze=mix(horizon,vec3(.653,.329,.169),amber);
      haze*=(1.-.16*smoothstep(2.,19.,above));
      haze*=.704+.274*lowMist;
      vec3 distantColour=mix(gl_FragColor.rgb,haze,coverAir);
      float transmittance=exp(-opticalDepth(sight,rangeAir));
      vec3 scattered=mix(horizon*.83,vec3(.651,.326,.187),amber);
      float bankAir=.14*smoothstep(12.,43.,rangeAir)*lowMist;
      transmittance*=1.-bankAir;
      gl_FragColor.rgb=mix(scattered,distantColour,transmittance);`)
}

// The export marks the two ranges with separate vertex colours. Fog should
// fill the valleys without flattening the sunlit slopes into one silhouette.
function ridges(shader){
  shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
    vec3 land=cameraPosition+hazeRay;
    float low=step(.14,vColor.g);
    float farRange=step(.064,vColor.r);
    vec3 q=land*vec3(.0029,.002,.0029);
    float gully=texture(mist,q).r;
    float forest=texture(mist,q*4.1+.093*gully).r;
    float brush=texture(mist,q*17.7+.022*forest).r;
    vec3 slopeNormal=transformDirectionByInverseViewMatrix(normal,viewMatrix);
    float slope=dot(slopeNormal,sunAxis)*mix(1.,.36,low)+.93*(gully-.5)+.45*(forest-.5);
    float light=smoothstep(-.15,.55,slope);
    float sunward=pow(max(0.,dot(normalize(hazeRay),sunAxis)),7.);
    vec3 airColour=mix(vec3(.238,.267,.441),vec3(.714,.369,.205),sunward);
    vec3 wood=mix(vec3(.022,.05,.082),vec3(.026,.082,.057),low);
    wood+=vec3(.157,.103,.052)*light*(.52+.54*sunward);
    wood*=.21+.48*gully+.46*forest+.64*brush;
    wood*=mix(1.,.32+2.*vColor.g,low);
    float valleyMist=1.-smoothstep(.0,4.8+3.*farRange,land.y+3.6*(gully-.5)+1.33*(forest-.5));
    float distanceHaze=smoothstep(76.,378.,length(hazeRay));
    float veil=.213+.17*farRange-.11*low+.21*distanceHaze;
    veil+=valleyMist*(.72-veil);
    gl_FragColor.rgb=mix(wood,airColour,veil);`)
}

function warmBank(shader,atlas) {
  shader.uniforms.bankLamps=atlas
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nuniform sampler2D bankLamps;')
    .replace('#include <opaque_fragment>',`
      vec3 terrain=cameraPosition+hazeRay;
      vec4 lamp=texture2D(bankLamps,vec2((terrain.z+16.)/400.,terrain.x<3.2?.25:.75));
      vec3 gap=terrain-lamp.xyz;
      float radius=dot(gap,gap);
      float lampWash=lamp.w*(1.-smoothstep(.18,8.65,radius))/(.96+radius);
      float distant=smoothstep(5.1,17.,length(hazeRay));
      outgoingLight+=vec3(1.,.363,.079)*lampWash*(.161+1.89*distant)*(.135+diffuseColor.rgb);
      #include <opaque_fragment>`)
}

function trampledBank(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    vec3 bundPos=cameraPosition+hazeRay;
    float acrossBank=abs(bundPos.x-3.2);
    float closeBank=1.-smoothstep(2.,10.,length(hazeRay));
    diffuseColor.rgb*=1.-.44*closeBank;
    float bankFade=1.-smoothstep(9.,24.,length(hazeRay));
    if(bankFade>0. && acrossBank<8.4 && bundPos.y>.047){
      float z=bundPos.z+step(3.2,bundPos.x)*2.78;
      float silt=texture2D(map,bundPos.xz*.63).r;
      float stepNo=floor(z*1.78);
      float shift=sin(4.17*stepNo);
      float path=acrossBank-6.78-.126*sin(.91*z)-.098*(mod(stepNo,2.)*2.-1.);
      vec2 foot=vec2(path+.036*shift,(fract(z*1.78)-.5)*.56+.053*shift);
      foot.x+=foot.y*.174*shift;
      float heel=length((foot+vec2(.006,.071))/vec2(.043,.061));
      float pad=length((foot-vec2(.003,.045))/vec2(.065,.094));
      float footprint=(1.-smoothstep(.64,1.17,min(heel,pad)+.41*(silt-.57)))*smoothstep(-.95,-.16,shift);
      float cut=min(acrossBank,abs(acrossBank-6.12));
      float strand=sin(48.*z+7.6*sin(3.1*z)+24.*cut*sin(9.61*z)+.61*sin(11.*z+30.*cut)+1.3*silt);
      float rootlet=smoothstep(.916,.996,strand)*smoothstep(.089,.19,bundPos.y);
      rootlet*=(1.-smoothstep(.218,.26,bundPos.y))*(1.-smoothstep(.23,.39,cut));
      rootlet*=smoothstep(.39,.69,silt+.218*sin(z*6.16));
      float wetMud=1.-smoothstep(.073,.20,bundPos.y+.051*(silt-.56));
      float mark=bankFade*max(footprint,wetMud);
      diffuseColor.rgb*=1.-mark*.667;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.267,.145,.049),rootlet*bankFade*.74);
      roughnessFactor=mix(roughnessFactor,.492,mark*.78);
    }`)
    .replace('#include <opaque_fragment>',`
      float bankSpecular=max(max(outgoingLight.r,outgoingLight.g),outgoingLight.b);
      float waterline=1.-smoothstep(.074,.244,bundPos.y);
      outgoingLight/=1.+(.67+1.66*waterline)*max(0.,bankSpecular-.122);
      #include <opaque_fragment>`)
}

// Crown meshes carry their flexibility. Pin the trunks and fruit to the bank.
function flexibility(geometry) {
  if(geometry.hasAttribute('flex'))return
  const bend=new Uint8Array(geometry.attributes.position.count)
  geometry.setAttribute('flex',new BufferAttribute(bend,1,true))
}

function windBend(shader,clock) {
  shader.uniforms.breeze=clock
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
    attribute float flex;
    uniform float breeze;
    ${gust()}`).replace('#include <begin_vertex>',`#include <begin_vertex>
    mat4 placement=modelMatrix;
    #ifdef USE_INSTANCING
      placement*=instanceMatrix;
    #endif
    vec3 frond=(placement*vec4(position,1.)).xyz;
    float push=gust(frond.xz,breeze);
    float rustle=sin(5.4*breeze+frond.x*3.3+frond.z*2.9);
    vec3 bend=vec3(.155*push,.062*sin(2.8*breeze+frond.y+.82*frond.x)+.027*rustle,.056*push);
    transformed+=flex*transpose(mat3(placement))*bend;`)
}

function bark(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    #if defined(USE_MAP) && defined(USE_COLOR)
      vec2 fibreUV=vMapUv*vec2(2.7,.247);
      float barkFibre=texture2D(map,fibreUV).r;
      float patchy=texture2D(map,vMapUv*vec2(.592,.67)).r;
      float worn=smoothstep(.38,.74,.66*barkFibre+.34*patchy);
      float scar=1.-smoothstep(.36,.475,patchy+.06*barkFibre);
      float barkMask=1.-smoothstep(.95,1.18,vColor.g/max(vColor.r,.01));
      vec3 fibre=mix(vec3(.57,.53,.47),vec3(1.39,1.47,1.42),worn)*(1.-.51*scar);
      diffuseColor.rgb*=mix(vec3(1.),fibre,barkMask);
      roughnessFactor=mix(roughnessFactor,.73+.17*worn,barkMask);
    #endif`)
}

function paddyColour(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec3 plot=hazeRay+cameraPosition;
    float fieldDistance=length(hazeRay);
    float detail=1.-smoothstep(22.,94.,fieldDistance);
    vec2 winding=plot.xz+vec2(.86,1.24)*sin(plot.zx*.117)+.17*sin(plot.zx*.771);
    vec2 tile=winding*vec2(.077,.056);
    vec2 parcel=floor(tile);
    float harvest=fract(dot(parcel,vec2(.618,.373)));
    vec2 line=abs(fract(tile)-.5);
    float rim=.5-max(line.x,line.y);
    float bund=1.-smoothstep(.003,.014+fwidth(rim),rim);
    float channel=1.-smoothstep(.004,.016+fwidth(rim),abs(rim-.029));
    float cropAge=texture2D(map,winding*.062).r;
    float rows=(winding.y+(.16+.27*harvest)*winding.x)*9.2+.34*sin(winding.x*.73)+1.31*cropAge;
    float riceFurrow=smoothstep(.47,.96,cos(rows))*(1.-smoothstep(.64,2.94,fwidth(rows)));
    float tips=texture2D(map,winding*vec2(.21,.85)).r;
    float grain=texture2D(map,plot.xz*1.46).r;
    float age=smoothstep(.24,.79,harvest*.68+.32*cropAge);
    vec3 shoots=mix(vec3(.073,.286,.045),vec3(.424,.372,.071),age);
    shoots*=.65+.61*tips+.49*(grain-.5)*detail;
    float waterFill=max(channel*.78,riceFurrow*.56)*detail;
    vec3 crop=mix(shoots,vec3(.041,.094,.093),waterFill);
    crop=mix(crop,vec3(.138,.088,.046),bund*detail);
    // Shade the ground under the live stems. Reveal parcel boundaries as the blades taper out.
    float planted=(1.-smoothstep(23.,44.,abs(plot.x-3.2)))*(1.-smoothstep(46.,72.,fieldDistance));
    crop=mix(crop,vec3(.098,.198,.041)*(.57+.89*tips+.32*(grain-.5)),planted);
    diffuseColor.rgb=mix(diffuseColor.rgb,crop,.31+.69*detail);
    diffuseColor.rgb*=.54+.46*smoothstep(.016,.31,plot.y+tips*.17);`)
    .replace('#include <opaque_fragment>',`
      // Light caught by the seed heads, fading under the existing ground mist.
      outgoingLight+=diffuseColor.rgb*vec3(.58,.52,.24)*detail*(1.-waterFill)*(1.-bund)*(1.-planted);
      #include <opaque_fragment>`)
}

function ditches(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 soil=hazeRay+cameraPosition;
    vec2 point=soil.xz;
    float detail=1.-smoothstep(.024,.176,length(fwidth(point)));
    float undulate=sin(3.21*point.x-2.17*point.y-.69*mistTime);
    float wind=sin(16.*point.x+33.*point.y-3.7*mistTime+2.3*undulate)
      +sin(6.*point.x-17.*point.y+1.9*mistTime+.97*undulate);
    wind=mix(.29*undulate,wind,detail);
    float gloss=pow(saturate(dot(normalize(hazeRay)*vec3(1.,-1.,1.),normalize(sunAxis+vec3(0.,.084*wind,0.)))),82.);
    float sky=.145+.57*pow(1.-abs(normalize(hazeRay).y),3.);
    vec3 reflectedSky=mix(vec3(.086,.123,.189),vec3(.325,.188,.128),smoothstep(.25,.928,normalize(hazeRay).z));
    vec3 pool=mix(vec3(.048,.034,.022),reflectedSky,sky)*(1.+.149*wind);
    pool+=vec3(.686,.28,.078)*gloss;
    outgoingLight=mix(outgoingLight,pool,1.-smoothstep(-.045,.001,soil.y));
    #include <opaque_fragment>`)
}

function finish(material,field,bank) {
  const previous=material.onBeforeCompile
  const former=material.customProgramCacheKey()
  const light=lamplight(material.name==='Brass')
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer)
    if(material.map?.format===RedFormat){
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',
        'diffuseColor.rgb*=texture2D(map,vMapUv).rrr;')
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_pars_begin>',light)
    if(field && material.name==='Canopy')ridges(shader)
    if(field)air(shader,field)
    if(bank)warmBank(shader,field.bankLamps)
    if(bank && material.name==='Clay')trampledBank(shader)
    if(field && sways(material))windBend(shader,field.time)
    if(field && (material.name==='Coconut leaves'||material.name==='Rice blades')){
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float leafLight=smoothstep(.04,.88,dot(normalize(hazeRay),sunAxis));
        float veins=smoothstep(.09,.38,diffuseColor.g);
        outgoingLight+=vec3(.38,.29,.062)*leafLight*veins*diffuseColor.rgb;
        #include <opaque_fragment>`)
    }
    if(field && material.name==='Palm')bark(shader)
    if(field && material.name==='FarRice')paddyColour(shader)
    if(field && material.name==='Leather')ditches(shader)
  }
  material.customProgramCacheKey=()=>former+' dusk '+material.name+(bank?' bank':field?' field':' stage')
}

function sways(material){
  return ['Palm','Coconut leaves','Awning'].includes(material?.name)
}

export function eveningLight(scene,field=false,compact=false) {
  if(!scene?.isScene)throw TypeError('Expected an outdoor scene or pavilion')
  const water=scene.getObjectByName('Flooded lanes')?.material.uniforms
  if(field && !water?.time)throw Error('Field mist needs the track clock')
  const data=field?{...water,compact,mist:{value:mistVolume()}}:null
  const depth=field?new MeshDepthMaterial({depthPacking:RGBADepthPacking}):null
  if(depth)depth.onBeforeCompile=shader=>windBend(shader,water.time)
  const seen=new Set()
  scene.traverse(node=>{
    const m=node.material
    if(depth && sways(m)){
      flexibility(node.geometry)
      node.customDepthMaterial=depth
    }
    if(!m?.fog || seen.has(m))return
    seen.add(m)
    const bank=field && node.name.includes('bank') && ['Brass','Timber','Clay','Weave'].includes(m.name)
    finish(m,node.isSkinnedMesh?null:data,bank)
  })
}
