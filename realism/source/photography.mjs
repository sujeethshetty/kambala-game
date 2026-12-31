import {ACESFilmicToneMapping,PCFShadowMap,Vector2,Matrix4} from 'three'
import {finishLine} from './heat.mjs'
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'

function contactShadows(samples) {
  // Work in camera-space metres so a close-up and a wide shot shade the same folds.
  return `uniform vec2 viewSpan;
    vec3 viewPoint(vec2 uv){
      float depth=texture2D(zBuffer,uv).x;
      float d=near*far/(far-depth*(far-near));
      return vec3((uv-.5)*viewSpan,-1.)*d;
    }
    float ambient(vec3 p){
      vec3 n=normalize(cross(dFdx(p),dFdy(p)));
      if(-p.z>29.)return 1.;
      float radius=min(.34,-.098*p.z);
      vec2 stepUV=radius/(-p.z*viewSpan);
      float sum=0.;
      for(int j=0;j<${samples};j++){
        float a=float(j)*2.39996;
        float q=(float(j)+2.)/${samples+2}.;
        vec2 uv=coord+vec2(cos(a),sin(a))*stepUV*q*q;
        vec3 delta=viewPoint(uv)-p;
        float d=length(delta);
        float face=max(0.,(dot(n,delta)-.0021)/(d+.0001)-.095);
        sum+=face*(1.-smoothstep(.022,radius,d));
      }
      return 1.-min(.43,sum*${1.2/samples})*(1.-smoothstep(13.,29.,-p.z));
    }`
}

function lensMotion(){
  return `uniform float motion,raceClock;
    uniform mat4 toWorld;
    vec3 moveEdges(vec3 p,vec3 color){
      vec3 world=(toWorld*vec4(p,1.)).xyz;
      float lateral=abs(world.x-3.2);
      bool track=lateral<6.12 && world.z> -8. && world.z<${finishLine+13}.;
      if(track && (lateral>.27 || world.y>.63))return color;
      vec2 pixel=1./vec2(textureSize(tDiffuse,0));
      vec2 off=coord-.5;
      // Project a short length of the course onto the image at this depth.
      // A side pan crosses the frame while a chase expands from the horizon.
      vec3 trackAxis=vec3(toWorld[0].z,toWorld[1].z,toWorld[2].z);
      vec2 travel=(trackAxis.xy/viewSpan+off*trackAxis.z)/max(.5,-p.z);
      vec2 a=clamp(travel*.056,-8.*pixel,8.*pixel)*motion;
      if(dot(a/pixel,a/pixel)<.0225)return color;
      vec2 b=a*.46;
      vec3 soft=texture2D(tDiffuse,coord-a).rgb+texture2D(tDiffuse,coord+a).rgb;
      soft+=texture2D(tDiffuse,coord-b).rgb+texture2D(tDiffuse,coord+b).rgb;
      color=mix(color,.25*soft,.79);
      float nearBank=(1.-smoothstep(4.,12.,-p.z))*smoothstep(.314,.489,abs(off.x));
      if(nearBank<.21 || off.y>0.)return color;
      // Fleeting drops along the near edge refract the bank behind them.
      vec2 cell=(coord+vec2(-sign(off.x)*.17,.086)*raceClock)/(pixel*79.);
      float age=fract(raceClock*2.8+dot(floor(cell),vec2(.73,.31)));
      vec2 r=fract(cell)-.5;
      float bead=(1.-smoothstep(.018,.069,length(r)))*sin(3.14159*age);
      vec3 glass=texture2D(tDiffuse,coord-r*pixel*69.).rgb;
      return mix(color,glass+vec3(.33,.21,.094),bead*nearBank*motion);
    }`
}

// Resolve thin fronds and rails in the existing grade on non-MSAA displays.
function compactEdges() {
  return `vec3 smoothEdges(vec3 color){
      vec2 px=1./vec2(textureSize(tDiffuse,0));
      vec3 left=texture2D(tDiffuse,coord-vec2(px.x,0.)).rgb;
      vec3 right=texture2D(tDiffuse,coord+vec2(px.x,0.)).rgb;
      vec3 up=texture2D(tDiffuse,coord+vec2(0.,px.y)).rgb;
      vec3 down=texture2D(tDiffuse,coord-vec2(0.,px.y)).rgb;
      vec3 mean=(left+right+up+down)*.25;
      vec3 luma=vec3(.213,.715,.072);
      float contrast=abs(dot(mean-color,luma))/(.049+dot(mean+color,luma));
      float thin=.47*smoothstep(.075,.48,contrast);
      return mix(color,min(mean,vec3(1.)+color),thin);
    }`
}

function printPass(low,compact) {
  const grade=new ShaderPass({
    name:'Coastal dusk',
    uniforms:{motion:{value:0},raceClock:{value:0},toWorld:{value:new Matrix4()},
      tDiffuse:{value:null},zBuffer:{value:null},focus:{value:8},viewSpan:{value:new Vector2()},near:{value:.1},far:{value:668}},
    vertexShader:`varying vec2 coord;
      void main(){ coord=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:`
      uniform sampler2D tDiffuse;
      uniform highp sampler2D zBuffer;
      uniform float near,far,focus;
      varying vec2 coord;
      ${contactShadows(low?6:12)}
      ${low?'':lensMotion()}
      ${compact?compactEdges():''}
      void main(){
        vec3 p=viewPoint(coord);
        vec3 color=texture2D(tDiffuse,coord).rgb;
        float occlusion=ambient(p);
        ${compact?'color=smoothEdges(color);':''}
        ${low?'':'if(motion>0.)color=moveEdges(p,color);'}
        color*=occlusion;
        float luma=dot(color,vec3(.2126,.7152,.0722));
        // Hold detail in the dark hide at hoof height without lifting the water glints.
        float closeup=1.-smoothstep(2.54,3.21,focus);
        float shadows=1.-smoothstep(.014,.142,luma);
        color*=1.+(.31+.58*closeup)*shadows;
        vec3 balance=mix(vec3(.91,.973,1.087),vec3(1.045,1.012,.975),smoothstep(.03,.67,luma));
        color=max(vec3(0.),mix(vec3(luma),color,.967)*balance);
        vec2 lens=coord-.5;
        color*=1.-.235*smoothstep(.095,.51,dot(lens,lens));
        color+=.0049*shadows;
        float skyDither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
        color*=1.+.067*(1.-smoothstep(.04,.51,luma));
        color+=skyDither*.004*smoothstep(224.,360.,-p.z)*clamp(luma,.078,.91);
        gl_FragColor=vec4(max(vec3(0.),color),1.);
      }`
  })
  grade.needsDepthTexture=true
  grade.setDepthTexture=depth=>{grade.uniforms.zBuffer.value=depth}
  return grade
}

function highlights() {
  const bloom=new UnrealBloomPass(new Vector2(512,288),.078,.31,2.15)
  // One nonfinite sample in the first downsample can spread across all five bloom levels.
  const filter=bloom.materialHighPassFilter
  filter.fragmentShader=filter.fragmentShader.replace('float v = luminance',`
    if(any(isnan(texel)) || any(isinf(texel))){gl_FragColor=vec4(0.);return;}
    float v = luminance`)
  return bloom
}

export function photography(renderer,quality={tier:'high'}) {
  if(!renderer?.setEffects || !renderer.shadowMap)throw TypeError('Missing HDR renderer')
  const low=quality.tier==='low'
  const grade=printPass(low,quality.tier!=='high')
  const bloom=low?null:highlights()
  renderer.toneMapping=ACESFilmicToneMapping
  renderer.toneMappingExposure=.96
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=PCFShadowMap
  renderer.setEffects(bloom?[bloom,grade]:[grade])
  return {
    focus(camera){
      if(!camera?.isPerspectiveCamera || !(camera.userData.focus>0))throw Error('Missing camera focus')
      grade.uniforms.motion.value=low||camera.userData.reduceMotion?0:camera.userData.rush??0
      grade.uniforms.raceClock.value=camera.userData.clock??0
      grade.uniforms.toWorld.value.copy(camera.matrixWorld)
      const projection=camera.projectionMatrix.elements
      grade.uniforms.viewSpan.value.set(2/projection[0],2/projection[5])
      grade.uniforms.near.value=camera.near
      grade.uniforms.far.value=camera.far
      grade.uniforms.focus.value=camera.userData.focus
    },
    dispose(){
      renderer.setEffects([])
      grade.dispose()
      // Three r187 leaves this shader out of UnrealBloomPass.dispose().
      bloom?.materialHighPassFilter.dispose()
      bloom?.dispose()
    }
  }
}
