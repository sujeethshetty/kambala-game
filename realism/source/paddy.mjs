import * as THREE from 'three'
import {Water} from 'three/addons/objects/Water.js'
import {finishLine} from './heat.mjs'

function waves() {
  const size=512
  const pixels=new Uint8Array(size*size*4)
  for(let i=0;i<size*size;i++){
    const u=i%size*Math.PI*2/size,v=Math.floor(i/size)*Math.PI*2/size
    const a=Math.cos(8*u-7*v+1.9*Math.sin(3*u+v)+.7*Math.sin(7*v))
    const b=Math.sin(19*u+33*v+1.3*Math.cos(4*u-5*v))
    const c=Math.sin(51*u+11*v+1.8*Math.sin(9*v-u))
    const d=Math.cos(21*u-91*v+2.4*Math.sin(7*u+5*v))
    pixels.set([128+34*a+13*b+31*c+6*d,128-27*a+29*b+7*c-23*d,252,255],4*i)
  }
  const map=new THREE.DataTexture(pixels,size,size)
  map.wrapS=map.wrapT=THREE.RepeatWrapping
  map.magFilter=THREE.LinearFilter
  map.minFilter=THREE.LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}

function contacts() {
  return `uniform sampler2D bed;
    uniform vec4 soles[20];
    uniform vec4 pairs[2];
    uniform vec2 churn;

    float wake(vec2 p){
      float amount=0.;
      for(int i=0;i<2;i++){
        vec2 d=p-pairs[i].xy;
        float path=abs(d.x)-.884;
        float stern=smoothstep(-.85,1.6,-d.y)*(1.-smoothstep(2.,26.,-d.y));
        float width=.195+.052*max(0.,-d.y);
        float trough=exp(-path*path/width);
        float centre=1.-smoothstep(1.29,2.32,abs(d.x));
        amount+=churn[i]*centre*stern*(.32+.68*trough);
      }
      return amount;
    }

    // Distances are in world metres, including the fall behind the moving yoke.
    vec3 footprint(vec2 p){
      float shade=1.;
      vec2 slope=vec2(0.);
      for(int j=0;j<2;j++){
        vec4 team=pairs[j];
        vec2 d=p-team.xy;
        if(abs(d.x)>2.86 || abs(d.y)>10.)continue;
        vec2 body=vec2(abs(d.x)-.886,d.y*.51);
        vec2 rider=(p-team.zw)*vec2(1.,.77);
        shade*=1.-.31*exp(-4.2*dot(body,body))-.24*exp(-7.*dot(rider,rider));
        for(int k=0;k<10;k++){
          vec4 foot=soles[j*10+k];
          vec2 r=p-foot.xz;
          float d2=dot(r,r);
          if(d2>.52)continue;
          float reach=sqrt(d2+.0001);
          shade*=1.-foot.w*.57*exp(-38.*d2);
          float crest=sin(36.*reach-time*16.+float(k));
          slope+=foot.w*.128*crest*r/reach*exp(-7.*d2);
        }
      }
      return vec3(slope,shade);
    }`
}

// The wet bed darkens under load. The scuffed edges outlast the depression.
function impressions(){
  return `uniform vec4 stepTrail[4];
    vec2 impression(vec2 v,float age,bool foot,vec2 chop){
      if(age>1.14 || abs(v.x)>.22 || abs(v.y)>.54)return vec2(0.);
      vec2 q=v+.035*chop;
      float fill=1.-smoothstep(.13,1.14,age);
      float load=smoothstep(.005,.056,age)*fill;
      float push=smoothstep(.041,.117,age);
      q.y+=push*.058;
      if(!foot)q.x=abs(q.x)-.052;
      vec2 size=vec2(foot?.081:.064,(foot?.153:.137)+.078*push);
      float radius=length(q/size);
      float printDepth=load*(1.-smoothstep(.44,1.26,radius));
      float lip=load*(1.-smoothstep(.02,.43,abs(radius-1.13)));
      return vec2(printDepth*fill,lip);
    }`
}

// The same hoof hits as the spray sheets, repeated at the measured stride.
// Only the nearest stride on this side of the yoke can reach the fragment.
function wakeRings() {
  return `uniform vec4 hoofTrail[16];
    uniform vec4 landings[16];
    vec4 wakeRings(vec2 p,vec2 chop){
      vec2 tilt=vec2(0.),clay=vec2(0.);
      for(int j=0;j<2;j++){
        vec2 d=p-pairs[j].xy;
        if(churn[j]<.01 || abs(d.x)>2.63 || d.y>1.4 || d.y< -26.)continue;
        if(d.y<1. && d.y> -15.){
          for(int l=0;l<8;l++){
            vec4 drop=landings[j*8+l];
            vec2 r=p-drop.xy;
            float dist=length(r)+.001;
            float front=dist-drop.z;
            tilt+=r/dist*drop.w*front*exp(-2200.*front*front);
          }
        }
        int first=8*j+(d.x<0.?0:4);
        for(int k=0;k<6;k++){
          bool foot=k>=4;
          if(foot && (d.x>0. || d.x< -1.21 || d.y> -2.))break;
          vec4 hit;
          if(foot)hit=stepTrail[2*j+k-4];
          else hit=hoofTrail[first+k];
          if(hit.w<=0.)continue;
          float stride=floor((p.y-hit.y)/4.21+.5);
          float z=hit.y+4.21*stride;
          float age=(hit.z-z)*hit.w;
          if(stride<0. || age<0. || age>2.)continue;
          vec2 v=p-vec2(hit.x,z);
          clay=max(clay,impression(v,age-(foot?.031:.026)*4.21*hit.w,foot,chop));
          float range=length(v);
          float wave=range-.087-.61*age+.039*chop.x;
          float band=exp(-48.*wave*wave)*sin(38.*wave);
          float fade=smoothstep(.0,.13,age)*(1.-smoothstep(.42,2.,age));
          tilt+=v/max(range,.015)*(.127*band*fade*churn[j])*(.75+.61*chop.y);
        }
      }
      return vec4(tilt,clay);
    }`
}

function landing() {
  return `uniform vec3 impact;
    vec3 landingWave(vec2 p,vec2 chop) {
      float age=impact.z;
      if(age<0. || age>=1.54)return vec3(0.);
      vec2 d=p-impact.xy;
      d.y-=clamp(d.y,-.47,.38);
      float dist=length(d)+.001;
      float radius=.21+age*(1.55-.25*age);
      float front=dist-radius+.115*chop.x+.049*sin(12.*d.x+3.9*d.y);
      float fade=(1.-smoothstep(.43,1.54,age))*smoothstep(0.,.047,age);
      float band=exp(-15.*front*front);
      float crest=sin(26.*front)*(1.+.56*chop.y);
      float trail=(1.-smoothstep(-.27,.11,front))*exp(-1.93*age);
      vec2 normal=d/dist*crest*.27*band+chop*(1.48*band+1.73*trail);
      return fade*vec3(normal,.77*band+trail);
    }`
}

function lightOnWater() {
  return `uniform sampler2D bankLamps;
    vec3 lampReflection(vec3 world,vec2 chop,float side){
      float h=max(.145,eye.y-world.y);
      float guess=world.z+1.06*(world.z-eye.z)/h;
      vec4 lamp=texture2D(bankLamps,vec2((guess+16.)/400.,side));
      vec2 direction=eye.xz-lamp.xz;
      float dist=max(.15,length(direction));
      vec2 axis=direction/dist;
      float radius=max(.001,lamp.y-world.y);
      vec2 center=lamp.xz+direction*radius/(h+radius);
      vec2 offset=world.xz-center;
      float across=dot(offset,vec2(-axis.y,axis.x))+.646*chop.x;
      float along=dot(offset,axis)+1.27*chop.y;
      float width=.025+.009*min(14.,dist);
      float shine=exp(-across*across/width-along*along/(.28+.057*dist));
      float ripple=.115+.88*smoothstep(.044,.352,chop.y+chop.x*.32);
      return vec3(.873,.324,.053)*lamp.w*shine*ripple*(1.-smoothstep(18.,83.,dist));
    }`
}

// Compare the area of a ripple with the patch lit by those same rays on the clay.
function caustics() {
  return `float rayArea(vec2 p){
      vec2 u=dFdx(p),v=dFdy(p);
      return abs(u.x*v.y-u.y*v.x);
    }
    float caustic(vec2 p,vec3 n,float churned){
      vec3 ray=refract(-sunDirection,n,.75);
      vec2 clay=p+ray.xz*(.071/max(.1,-ray.y));
      float area=rayArea(p);
      float focus=area/max(rayArea(clay),max(1e-9,.38*area));
      float clear=(1.-smoothstep(.00012,.001,area))*(1.-smoothstep(.04,.62,churned));
      float incident=smoothstep(.0,.065,dot(n,sunDirection));
      return (focus-1.)*clear*incident;
    }`
}

function surfaceWaves() {
  return `vec2 p=worldPosition.xz;
      float footprintSize=length(fwidth(p));
      float detail=1.-smoothstep(.027,.205,footprintSize);
      vec3 touch=footprint(p);
      vec2 gust=texture2D(normalSampler,p/vec2(5.4,6.9)+time*vec2(.04,-.025)).rg-.5;
      vec2 ripple=texture2D(normalSampler,p.yx/vec2(2.6,2.1)+time*vec2(-.029,.064)).gr-.5;
      float turbulence=wake(p);
      vec2 broken=texture2D(normalSampler,p*vec2(.81,.766)+time*vec2(.064,.097)).xy-.5;
      vec3 wave=landingWave(p,broken);
      vec2 slope=gust*.105+ripple*.071+touch.xy+turbulence*(broken*.715+ripple*.39)+wave.xy;
      // Long wind waves still break the reflection when the capillary ripples average out.
      vec2 windRipple=texture2D(normalSampler,p/vec2(67.,106.)+time*vec2(.004,-.003)).rg-.5;
      slope+=windRipple*.153*(1.-detail);
      vec4 trail=wakeRings(p,broken+gust*.5);
      slope+=trail.xy+broken*.29*trail.w;
      turbulence=min(1.2,turbulence+wave.z);
      vec3 n=normalize(vec3(slope.x,1.,slope.y));
      vec3 view=eye-worldPosition.xyz;
      float range=max(1.,length(view));
      view/=range;
      float facing=clamp(dot(n,view),0.,1.);
      float fresnel=.082+.76*pow(1.-facing,3.63);
      fresnel*=(1.-turbulence*.346)*(1.-.77*trail.z);
      vec2 uv=mirrorCoord.xy/mirrorCoord.w+slope*(.022+.29/range)*mix(.55,1.,detail);
      uv.y+=.024*windRipple.y*(1.-detail);
      vec3 reflected=texture2D(mirrorSampler,clamp(uv,.001,.999)).rgb;`
}

function surface() {
  return `void main(){
      #include <logdepthbuf_fragment>
      ${surfaceWaves()}
      // Only the surface waves move. All three strata of silt stay put.
      vec2 clayUV=mat2(.76,-.65,.65,.76)*p;
      float cloud=texture2D(bed,clayUV*vec2(.053,.034)).r;
      float grain=texture2D(bed,p*.38+.213*cloud).r;
      float grit=texture2D(bed,clayUV*vec2(2.41,.73)+.18*grain).r;
      float mud=.29*grain+.51*cloud+.2*grit;
      float siltDepth=smoothstep(.38,.72,mud);
      vec3 scatter=waterColor*mix(.56,1.52,siltDepth);
      scatter*=mix(vec3(.88,.87,.97),vec3(1.1,.93,.78),grain);
      float edgeDistance=min(abs(p.x-3.2),abs(abs(p.x-3.2)-6.12));
      float shore=1.-smoothstep(.27,.49,edgeDistance+.16*(grit-.5));
      scatter*=1.-.35*shore;
      float seam=1.-smoothstep(.006,.036,abs(edgeDistance-.283+.067*(grain-.52)));
      float bubbles=smoothstep(.59,.77,grit+.29*broken.y);
      scatter+=vec3(.145,.119,.086)*bubbles*(seam+1.22*(1.-touch.z));
      scatter*=1.+.69*turbulence;
      float froth=smoothstep(.198,.46,broken.x+gust.y*.296)*turbulence;
      scatter+=vec3(.458,.295,.177)*froth;
      scatter+=vec3(.089,.062,.035)*smoothstep(.013,.051,length(trail.xy))*(.61+broken.y);
      scatter*=1.-.79*trail.z;
      scatter+=vec3(.134,.067,.023)*trail.w*(.58+grain);
      float shadow=getShadowMask();
      scatter+=vec3(.043,.022,.008)*caustic(p,n,turbulence)*shadow;
      vec3 ray=reflect(-sunDirection,n);
      // Broaden unresolved glints and conserve the reflected energy.
      float power=mix(82.,348.,detail);
      float shine=pow(max(dot(view,ray),0.),power)*(power/348.);
      vec3 skyBounce=vec3(.034,.044,.084)*(.69+.31*cloud);
      scatter+=skyBounce*(1.-.74*shadow);
      vec3 lit=mix(scatter*(.42+.56*shadow),reflected,fresnel);
      lit+=sunColor*shine*shadow*2.49*(1.-.88*shore);
      vec2 chop=broken+gust*.52+ripple*.22;
      lit+=lampReflection(worldPosition.xyz,chop,.25)+lampReflection(worldPosition.xyz,chop,.75);
      gl_FragColor=vec4(lit*touch.z,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`
}

export function floodedTrack(soil,width=1280) {
  if(!soil?.isTexture || ![640,896,1280].includes(width))throw Error('Missing clay bed')
  const water=new Water(new THREE.PlaneGeometry(12.24,finishLine+20.7),{
    textureWidth:width,textureHeight:width*9/16,waterNormals:waves(),waterColor:0x775031,
    sunColor:0xffd3a5,sunDirection:new THREE.Vector3(-.233,.081,.965).normalize(),fog:true
  })
  const mat=water.material
  mat.uniforms.bed={value:soil}
  mat.uniforms.churn={value:new THREE.Vector2()}
  mat.uniforms.impact={value:new THREE.Vector3(0,0,-1)}
  mat.uniforms.soles={value:Array.from({length:20},()=>new THREE.Vector4())}
  mat.uniforms.landings={value:Array.from({length:16},()=>new THREE.Vector4(0,0,0,0))}
  mat.uniforms.stepTrail={value:Array.from({length:4},()=>new THREE.Vector4())}
  mat.uniforms.hoofTrail={value:Array.from({length:16},()=>new THREE.Vector4())}
  mat.uniforms.pairs={value:[new THREE.Vector4(),new THREE.Vector4()]}
  const start=mat.fragmentShader.indexOf('void main()')
  if(start<0)throw Error('Unrecognised reflection shader')
  mat.fragmentShader=mat.fragmentShader.slice(0,start)+contacts()+impressions()+wakeRings()+landing()+lightOnWater()+caustics()+surface()
  water.rotation.x=-Math.PI/2
  water.name='Flooded lanes'
  water.position.set(3.2,.071,finishLine/2+2)
  water.receiveShadow=true
  return water
}

export function disturb(water,teams,time,marks) {
  if(!water?.isMesh || teams?.length!==2 || !Number.isFinite(time) ||
    teams.some(team=>marks?.[team.prefix]?.length!==10))throw Error('Invalid water state')
  const uniforms=water.material.uniforms
  uniforms.time.value=time
  const point=new THREE.Vector3()
  const hit=uniforms.impact.value
  const fallen=teams[0].fall>=0?teams[0]:teams[1]
  const fall=fallen.fall
  hit.z=fall-.89
  if(hit.z>=0) {
    // Keep the wake at first contact as the hips slide the last ten centimetres.
    fallen.runner.getObjectByName('Hips').getWorldPosition(point)
    const slide=.94*(Math.max(0,1-(fall-.3)/.88)**2-(1-.59/.88)**2)
    hit.set(point.x,point.z+slide,hit.z)
  }
  teams.forEach((team,lane)=>{
    uniforms.churn.value.setComponent(lane,THREE.MathUtils.smoothstep(team.distance,.21,6.3)*team.strength)
    team.root.userData.mudLoad.value=1-Math.exp(-team.distance/48)
    const center=team.runner.matrixWorld.elements
    uniforms.pairs.value[lane].set(team.x,team.z,center[12],center[14])
    for(let i=0;i<10;i++){
      const [x,y,phase]=marks[team.prefix][i]
      const start=team.z-y+(phase-team.phase)*4.21
      const hoof=i<8
      const mark=hoof?uniforms.hoofTrail.value[lane*8+i]:uniforms.stepTrail.value[lane*2+i-8]
      const stopped=!hoof && team.fall>=0
      mark.set(team.x+x,start,team.z-y+(hoof?.026:.031)*4.21,stopped?0:1/Math.max(1,team.speed))
    }
    team.feet.forEach((foot,i)=>{
      point.set(0,i<8?.15:.069,0).applyMatrix4(foot.matrixWorld)
      const pressure=1-THREE.MathUtils.smoothstep(point.y,.046,.249)
      uniforms.soles.value[lane*10+i].set(point.x,point.y,point.z,pressure)
    })
  })
}
