import {ACESFilmicToneMapping,PCFShadowMap,Vector2} from 'three'
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'

function contactShadows() {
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
      for(int j=0;j<12;j++){
        float a=float(j)*2.39996;
        float q=(float(j)+2.)/14.;
        vec2 uv=coord+vec2(cos(a),sin(a))*stepUV*q*q;
        vec3 delta=viewPoint(uv)-p;
        float d=length(delta);
        float face=max(0.,(dot(n,delta)-.0021)/(d+.0001)-.095);
        sum+=face*(1.-smoothstep(.022,radius,d));
      }
      return 1.-min(.43,sum*.10)*(1.-smoothstep(13.,29.,-p.z));
    }`
}

function printPass() {
  const grade=new ShaderPass({
    name:'Coastal dusk',
    uniforms:{tDiffuse:{value:null},zBuffer:{value:null},focus:{value:8},viewSpan:{value:new Vector2()},near:{value:.1},far:{value:668}},
    vertexShader:`varying vec2 coord;
      void main(){ coord=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:`
      uniform sampler2D tDiffuse;
      uniform highp sampler2D zBuffer;
      uniform float near,far,focus;
      varying vec2 coord;
      ${contactShadows()}
      void main(){
        vec3 p=viewPoint(coord);
        vec3 color=texture2D(tDiffuse,coord).rgb;
        float occlusion=ambient(p);
        float distanceToLens=-p.z;
        float blur=smoothstep(1.14,2.12,distanceToLens/focus);
        if(blur>.005){
          vec2 pixel=vec2(1.,1.)/vec2(textureSize(tDiffuse,0));
          vec3 sum=color*1.55;
          for(int i=0;i<8;i++) {
            float theta=float(i)*2.39996;
            vec2 point=coord+vec2(cos(theta),sin(theta))*pixel*(1.78*blur*sqrt(float(i+1)/8.));
            sum+=texture2D(tDiffuse,point).rgb;
          }
          color=sum/9.55;
        }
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
        gl_FragColor=vec4(color,1.);
      }`
  })
  grade.needsDepthTexture=true
  grade.setDepthTexture=depth=>{grade.uniforms.zBuffer.value=depth}
  return grade
}

export function photography(renderer) {
  if(!renderer?.setEffects || !renderer.shadowMap)throw TypeError('Missing HDR renderer')
  const bloom=new UnrealBloomPass(new Vector2(512,288),.092,.35,1.67)
  // One nonfinite sample in the first downsample can spread across all five bloom levels.
  const filter=bloom.materialHighPassFilter
  filter.fragmentShader=filter.fragmentShader.replace('float v = luminance',`
    if(any(isnan(texel)) || any(isinf(texel))){gl_FragColor=vec4(0.);return;}
    float v = luminance`)
  const grade=printPass()
  renderer.toneMapping=ACESFilmicToneMapping
  renderer.toneMappingExposure=.96
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=PCFShadowMap
  renderer.setEffects([bloom,grade])
  return {
    focus(camera){
      if(!camera?.isPerspectiveCamera || !(camera.userData.focus>0))throw Error('Missing camera focus')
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
      bloom.materialHighPassFilter.dispose()
      bloom.dispose()
    }
  }
}
