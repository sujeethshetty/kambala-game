import {Data3DTexture,LinearFilter,RedFormat,RepeatWrapping,ShaderChunk} from 'three'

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
        float stride=max(0.,min(rangeAir,82.)-3.)/float(steps);
        float sum=0.;
        vec3 wind=vec3(-.42,0.,.16)*mistTime;
        for(int i=0;i<steps;i++){
          vec3 p=cameraPosition+dir*(3.+(float(i)+.5)*stride);
          vec3 uvw=(p+wind)*vec3(.0037,.019,.0028);
          float vapor=textureLod(mist,uvw,0.).r;
          float layer=exp(-.46*max(0.,p.y)) * smoothstep(-.12,.12,p.y);
          sum+=layer*smoothstep(.23,.81,vapor);
        }
        return stride*sum*.0058;
      }`)
    .replace('#include <fog_fragment>',`
      float rangeAir=length(hazeRay);
      vec3 sight=hazeRay/max(rangeAir,.001);
      float amber=pow(max(0.,dot(sight,sunAxis)),4.2);
      float above=max(0.,cameraPosition.y+hazeRay.y);
      float lowMist=exp(-above*.232);
      float depthAir=max(0.,rangeAir-8.)*fogDensity;
      float coverAir=1.-exp(-depthAir*depthAir*(.37+.69*lowMist));
      vec3 haze=mix(fogColor,vec3(.709,.302,.136),amber);
      haze*=.704+.274*lowMist;
      vec3 distantColour=mix(gl_FragColor.rgb,haze,coverAir);
      float transmittance=exp(-opticalDepth(sight,rangeAir));
      vec3 scattered=mix(fogColor*.69,vec3(.78,.367,.154),amber);
      gl_FragColor.rgb=mix(scattered,distantColour,transmittance);`)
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

function paddyColour(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec3 plot=hazeRay+cameraPosition;
    vec2 winding=plot.xz+vec2(.86,1.24)*sin(plot.zx*.117)+.17*sin(plot.zx*.771);
    float cropAge=texture2D(map,winding*.062).r;
    vec2 line=abs(fract(winding*vec2(.041,.057))-.5);
    float bund=1.-smoothstep(.002,.014,min(line.x,line.y));
    float rows=(winding.x+winding.y*.235)*6.15+.76*sin(winding.y*.69)+.52*cropAge;
    float riceFurrow=smoothstep(.69,.97,cos(rows))*(1.-smoothstep(.65,3.,fwidth(rows)));
    float tips=texture2D(map,vec2(winding.x*.29,winding.y*.072)).r;
    vec3 straw=mix(vec3(.12,.185,.026),vec3(.32,.272,.059),smoothstep(.36,.74,cropAge));
    diffuseColor.rgb=mix(diffuseColor.rgb,straw,.257)*(.5+.79*tips);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.031,.047,.044),.47*riceFurrow);
    diffuseColor.rgb*=.57+.43*smoothstep(.016,.31,plot.y+tips*.17);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.092,.065,.038),.59*bund);`)
}

function ditches(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 soil=hazeRay+cameraPosition;
    vec2 point=soil.xz;
    float wind=sin(16.*point.x+33.*point.y)+sin(6.*point.x-17.*point.y);
    float gloss=pow(saturate(dot(normalize(hazeRay)*vec3(1.,-1.,1.),normalize(sunAxis+vec3(0.,.084*wind,0.)))),82.);
    float sky=.145+.57*pow(1.-abs(normalize(hazeRay).y),3.);
    vec3 reflectedSky=mix(vec3(.051,.075,.12),vec3(.23,.136,.102),smoothstep(.25,.928,normalize(hazeRay).z));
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
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_pars_begin>',light)
    if(field)air(shader,field)
    if(bank)warmBank(shader,field.bankLamps)
    if(field && material.name==='FarRice')paddyColour(shader)
    if(field && material.name==='Leather')ditches(shader)
  }
  material.customProgramCacheKey=()=>former+' dusk '+material.name+(bank?' bank':field?' field':' stage')
}

export function eveningLight(scene,field=false,compact=false) {
  if(!scene?.isScene)throw TypeError('Expected an outdoor scene or pavilion')
  const water=scene.getObjectByName('Flooded lanes')?.material.uniforms
  if(field && !water?.time)throw Error('Field mist needs the track clock')
  const data=field?{...water,compact,mist:{value:mistVolume()}}:null
  const seen=new Set()
  scene.traverse(node=>{
    const m=node.material
    if(!m?.fog || seen.has(m))return
    seen.add(m)
    const bank=field && node.name.includes('bank') && ['Brass','Timber','Clay','Weave'].includes(m.name)
    finish(m,data,bank)
  })
}
