import * as THREE from 'three'

function breakup() {
  const pixels=new Uint8Array(64*64*64)
  let seed=1651
  for(let i=0;i<pixels.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    pixels[i]=seed>>>24
  }
  const noise=new THREE.Data3DTexture(pixels,64,64,64)
  noise.format=THREE.RedFormat
  noise.wrapS=noise.wrapT=noise.wrapR=THREE.RepeatWrapping
  noise.magFilter=THREE.LinearFilter
  noise.minFilter=THREE.LinearMipmapLinearFilter
  noise.generateMipmaps=true
  noise.needsUpdate=true
  return noise
}

function filmVertex() {
  return `varying vec2 sheet; varying vec3 eye,surface;
      uniform float filmStrength[40],releaseStrength[40];
      varying float density,release;
      void main(){
        sheet=uv;
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=-p.xyz;
        surface=normalMatrix*normal;
        float near=projectionMatrix[3][2]/(projectionMatrix[2][2]-1.);
        float reach=smoothstep(0.,.67,-p.z-near);
        int slot=gl_VertexID/588;
        release=step(294.,float(gl_VertexID%588));
        float opacity=mix(filmStrength[slot],releaseStrength[slot],release);
        density=reach*opacity*smoothstep(.047,.112,position.y);
        gl_Position=projectionMatrix*p;
      }`
}

function film(normals,noise,water) {
  // The two fans at each contact stretch in their own coordinates as the hoof lifts.
  return new THREE.ShaderMaterial({
    side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,
    uniforms:{sunAxis:water?.sunDirection??{value:new THREE.Vector3(-.23,.08,.97)},
      clayTint:water?.waterColor??{value:new THREE.Color(0x775031)},ripples:{value:normals},fine:{value:noise},filmStrength:{value:new Float32Array(40)},
      releaseStrength:{value:new Float32Array(40)}},
    vertexShader:filmVertex(),
    fragmentShader:`varying vec2 sheet; varying vec3 eye,surface;
      uniform sampler2D ripples;
      uniform vec3 sunAxis,clayTint;
      uniform highp sampler3D fine;
      varying float density,release;
      void main(){
        vec3 patchUV=vec3(sheet,density);
        float grain=texture(fine,patchUV*vec3(2.83,1.63,.15)).r;
        float tear=texture(fine,patchUV*vec3(.282,.105,.037)).r;
        float vein=texture(fine,patchUV*vec3(.42,.39,.08)).r;
        vec2 chop=texture2D(ripples,sheet*vec2(.81,.34)).xy-.5;
        chop+=.324*(vec2(grain,tear)-.5);
        float height=sheet.y+.17*chop.x;
        float across=abs(2.*sheet.x-1.);
        float thin=smoothstep(.32,1.,height);
        float trim=smoothstep(-.093,.223,sheet.y)*(1.-smoothstep(.65,1.,across));
        float depth=.807+.443*(tear-.5)+.249*(vein-.5)-height;
        float edge=smoothstep(-.07,.053,depth);
        float rim=1.-smoothstep(.002,.061,abs(depth));
        vec3 n=dot(surface,surface)>.0001?normalize(surface):vec3(0.,1.,0.);
        n=normalize(n*sign(dot(n,eye)+.0001)+vec3(chop*.96,.017));
        float grazing=pow(max(0.,1.-abs(dot(normalize(eye),n))),2.);
        float foam=smoothstep(.143,.434,chop.y+.141*thin+.2*rim);
        vec3 sun=normalize(mat3(viewMatrix)*sunAxis);
        float back=smoothstep(.12,.96,dot(-normalize(eye),sun));
        float glint=pow(max(0.,dot(reflect(-sun,n),normalize(eye))),38.);
        vec3 tint=clayTint*(.65+.66*thin+.54*foam);
        tint+=vec3(.116,.099,.098)*grazing+vec3(1.,.52,.21)*(.89*glint+back*(.085*thin+.26*rim));
        float tearOut=1.-smoothstep(.16,.68,thin*(.42*grain+.32*vein+.49*tear));
        // Sediment stays thick at the base and breaks into bright flecks at the lip.
        tint=mix(tint,clayTint*vec3(.46,.37,.31),release*(1.-thin)*.72);
        tint+=vec3(.89,.59,.34)*(.38+.62*thin)*(.18+foam+.81*rim+.72*back);
        float alpha=density*trim*edge*(.66+.21*grazing+.12*rim+.19*release)*tearOut;
        gl_FragColor=vec4(tint,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}

function mist(noise,sun) {
  // Each small moving volume represents the subpixel droplets around a spray jet.
  const mat=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{chop:{value:noise},sunAxis:sun},
    vertexShader:`varying vec3 at,eye,outward;
      varying float age;
      void main(){
        vec4 p=instanceMatrix*vec4(position,1.);
        vec4 view=modelViewMatrix*p;
        at=position+instanceColor.gbb;
        outward=normalMatrix*position;
        age=instanceColor.r;
        eye=-view.xyz;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`varying vec3 at,eye,outward;
      varying float age;
      uniform vec3 sunAxis;
      uniform highp sampler3D chop;
      void main(){
        vec3 n=normalize(outward);
        float a=texture(chop,at*.047+vec3(.063*age,0.,0.)).r;
        float b=texture(chop,at*.156+vec3(.017*a,.103*age,0.)).r;
        float c=texture(chop,at*.493-.18*age).r;
        float noise=smoothstep(.28,.77,a*.49+b*.32+c*.19);
        float density=max(0.,dot(n,normalize(eye)));
        float alpha=density*density*noise*(1.-smoothstep(.24,.86,age));
        vec3 sun=mat3(viewMatrix)*sunAxis;
        float back=smoothstep(-.4,.96,dot(-normalize(eye),sun));
        vec3 tint=mix(vec3(.41,.173,.067),vec3(.83,.683,.514),smoothstep(.04,.42,age));
        float light=.59+.35*dot(n,sun)+.39*c+back*.81;
        gl_FragColor=vec4(tint*light,.136*alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const clouds=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1),mat,40*28)
  clouds.name='Fine spray'
  clouds.setColorAt(0,new THREE.Color())
  clouds.instanceColor.setUsage(THREE.DynamicDrawUsage)
  clouds.frustumCulled=false
  clouds.layers.set(1)
  clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  return clouds
}

// Project the droplet's velocity into the image. Keep subpixel beads soft
// and attenuate their coverage instead of losing them between samples.
export function beadLight(sun) {
  if(!sun?.value?.isVector3)throw TypeError('Missing spray light direction')
  const mat=new THREE.MeshBasicMaterial({color:0xb3784d,transparent:true,opacity:.41,depthWrite:false,fog:false})
  mat.onBeforeCompile=shader=>{
    shader.uniforms.sunAxis=sun
    const varying='varying vec2 bead; varying vec4 lightCover;\n'
    shader.vertexShader=varying+'uniform vec3 sunAxis;\n'+shader.vertexShader
      .replace('#include <project_vertex>',`
        vec4 mvPosition=modelViewMatrix*instanceMatrix[3];
        vec3 velocity=mat3(modelViewMatrix)*instanceMatrix[1].xyz;
        float radius=instanceMatrix[0].x;
        float size=max(radius,-mvPosition.z*.0016/projectionMatrix[1][1]);
        vec2 along=velocity.xy/max(length(velocity.xy),.000001);
        vec2 across=vec2(along.y,-along.x);
        bead=position.xy;
        mvPosition.xy+=size*(across*bead.x+along*bead.y)+velocity.xy*bead.y;
        vec3 sun=mat3(viewMatrix)*sunAxis;
        float back=smoothstep(-.45,.94,dot(normalize(mvPosition.xyz),sun));
        vec2 highlight=vec2(dot(sun.xy,across),dot(sun.xy,along))*.57;
        lightCover=vec4(back,radius/max(size,.000001),highlight);
        gl_Position=projectionMatrix*mvPosition;`)
    shader.fragmentShader=varying+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        float edge=dot(bead,bead);
        diffuseColor.a*=lightCover.y*(1.-smoothstep(.14,1.,edge));
        vec2 spot=bead-lightCover.zw;
        float glint=1.-smoothstep(.004,.139,dot(spot,spot));
        float close=1.-smoothstep(.12,.72,fwidth(bead.x)+fwidth(bead.y));
        float shine=mix(.33+.72*edge,.036+edge*edge+glint*2.47,close);
        outgoingLight+=vec3(1.,.824,.621)*(shine+.91*lightCover.x)*vColor.r;
        #include <opaque_fragment>`)
  }
  return mat
}

function droplets(name,clay,sun=null) {
  const mat=clay?new THREE.MeshStandardMaterial({color:0x865035,roughness:.52,envMapIntensity:.52}):beadLight(sun)
  const shape=clay?new THREE.IcosahedronGeometry(1):new THREE.PlaneGeometry(2,2)
  const drops=new THREE.InstancedMesh(shape,mat,40*(clay?26:244))
  // Compile the instanced colour path before the first hoof lands.
  drops.setColorAt(0,new THREE.Color())
  drops.instanceColor.setUsage(THREE.DynamicDrawUsage)
  drops.frustumCulled=false
  drops.name=name
  if(!clay)drops.layers.set(1)
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  return drops
}

// Two perforated fans per strike and three concentric rows for the wake.
// Four cycles cover the longest flight at racing speed.
function geometry() {
  const geo=new THREE.BufferGeometry()
  const n=40*(588+102),indices=[]
  const uv=new THREE.BufferAttribute(new Float32Array(n*2),2)
  const normal=new THREE.BufferAttribute(new Float32Array(n*3),3)
  for(let i=0;i<40*588;i++) {
    const row=Math.floor(i/42)%7,column=i%42
    uv.setXY(i,column/41,row/6)
    if(row===6 || column===41)continue
    indices.push(i,i+1,i+42,i+1,i+43,i+42)
  }
  const split=indices.length
  for(let i=40*588;i<n;i++){
    const ring=i-40*588,theta=2*Math.PI*(ring%34)/33
    const row=Math.floor(ring/34)%3,tilt=(row-1)*.63
    normal.setXYZ(i,tilt*Math.cos(theta),Math.sqrt(1-tilt*tilt),tilt*Math.sin(theta))
    if(row<2 && ring%34<33)indices.push(i,i+1,i+34,i+1,i+35,i+34)
  }
  geo.setAttribute('uv',uv)
  geo.setAttribute('normal',normal)
  geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(n*3),3).setUsage(THREE.DynamicDrawUsage))
  geo.setIndex(indices)
  geo.addGroup(0,split,0)
  geo.addGroup(split,indices.length-split,1)
  return geo
}

function burst(random,low) {
  const drops=Array.from({length:270},(_,i)=>{
    const clay=i<8,lift=random()<.41
    return {clay,lift,delay:.001+random()*(lift?.035:.033),
      vx:(random()<.81?1:-1)*(.26+3.08*random()),vz:lift?-3.29+2.87*random():.31+6.94*random(),
      vy:1.63+(clay?2.21:3.96)*random(),size:clay?.006+.022*random()**2:.002+.007*random(),
      tint:.54+.79*random()**2}
  })
  const arc=random()*.52+.081
  const fans=Array.from({length:84},(_,i)=>{
    const u=(i%42)/41,angle=arc+u*(i>=42?3.9:6.28)-(i>=42?1.96:3.14)
    const spread=1.511+.245*Math.sin(9*u+arc)+.137*random()
    const crest=(.067+Math.sin(Math.PI*u))**.44*(.945+.142*Math.cos(17*u+arc)+.104*random())
    return {x:Math.cos(angle)*spread,z:-Math.sin(angle)*spread,vy:crest*(i>=42?3.58:2.94)}
  })
  if(low)drops.length=124
  return {drops,fans,born:-2,scale:0,x:0,z:0,age:0,origin:0,push:0,release:0,drag:1}
}

function plume(hit,clouds,pose,tint) {
  const side=Math.sign(hit.x)
  for(let j=26;j<54;j++){
    const d=hit.drops[j]
    const t=hit.age-d.delay-(d.lift?hit.release:0)
    if(t<=0 || t>.78)continue
    const lift=Math.min(5.83,.89*d.vy*hit.scale*(d.lift?hit.drag:1))
    const h=t*(lift-4.905*t)
    const drift=hit.scale*(-Math.expm1(-1.82*t))/1.82
    const x=hit.x+side*d.vx*drift
    if(h<=0 || Math.abs(x)>2.65)continue
    const r=Math.min(1,h*9)*(.093+.392*t)*(.711+.52*d.tint)*hit.scale
    pose.makeScale(1.36*r,.87*r,1.62*r)
    pose.elements[4]=side*.16*d.vx*r
    pose.elements[6]=.132*d.vz*r
    pose.setPosition(x,.071+h,hit.z+(d.vz-(d.lift?1.4*hit.drag:0))*drift)
    clouds.setMatrixAt(clouds.count,pose)
    clouds.setColorAt(clouds.count++,tint.setRGB(t,d.tint*41,d.vy))
  }
}

function scatter(hit,water,earth,pose,tint,rings) {
  const side=Math.sign(hit.x)
  for(const d of hit.drops){
    const t=hit.age-d.delay-(d.lift?hit.release:0)
    if(t<0)continue
    const lift=Math.min(6.65,d.vy*hit.scale*(d.lift?hit.drag:1))
    const flight=lift/4.905
    if(t>flight && (!d.clay || t-flight>.245))continue
    const drag=d.clay?.63:1.5
    const drift=hit.scale*(-Math.expm1(-drag*Math.min(t,flight)))/drag
    const x=hit.x+side*d.vx*drift,z=hit.z+(d.vz+(d.lift?-2.43*hit.drag:hit.push))*drift
    if(Math.abs(x)>2.83)continue
    if(t>flight){
      rings(x,z,t-flight,d.size)
      continue
    }
    const height=t*(lift-4.905*t)
    const r=d.size*hit.scale*Math.min(1,height*55)*(d.lift?1.25*hit.drag:1)
    const drops=d.clay?earth:water
    pose.makeScale(r,r*.18*(lift-9.81*t),r)
    const streak=r*.18*hit.scale*Math.exp(-drag*t)
    pose.elements[4]=side*d.vx*streak
    pose.elements[6]=(d.vz+(d.lift?-2.43*hit.drag:hit.push))*streak
    if(d.clay){
      pose.elements[6]=d.vz*r*.13
      const a=d.vy+(12+6*d.vx)*t
      pose.elements[0]=r*Math.cos(a)
      pose.elements[1]=r*Math.sin(a)
      pose.elements[4]=-r*(.52+d.tint)*Math.sin(a)
      pose.elements[5]=r*(.52+d.tint)*Math.cos(a)
      pose.elements[10]=r*(.57+.32*d.tint)
    }
    pose.setPosition(x,.071+height,z)
    drops.setMatrixAt(drops.count,pose)
    drops.setColorAt(drops.count++,tint.setScalar(d.tint))
  }
}

function normals(p,normal,first) {
  const tangent=new THREE.Vector3(),across=new THREE.Vector3(),point=new THREE.Vector3()
  for(let j=0;j<588;j++){
    const k=first+j,row=Math.floor(j/42)%7,col=j%42
    tangent.fromBufferAttribute(p,col===41?k:k+1).sub(point.fromBufferAttribute(p,col?k-1:k))
    across.fromBufferAttribute(p,row===6?k:k+42).sub(point.fromBufferAttribute(p,row?k-42:k))
    point.crossVectors(tangent,across)
    if(point.lengthSq()<1e-15)point.set(0,1,0)
    else point.normalize()
    normal.setXYZ(k,point.x,point.y,point.z)
  }
}

function sheets(hit,p,i) {
  const side=Math.sign(hit.x)
  const first=i*588
  for(let j=0;j<588;j++) {
    const row=Math.floor(j/42)%7,col=j%42
    const release=j>=294
    const fan=hit.fans[col+(release?42:0)]
    const t=hit.age-(release?hit.release:0)
    if(t<0 || t>=.43)continue
    const u=row/6
    const reach=(.036+(release?1.51:.83)*t)*u*(1.52-.52*u)*hit.scale
    const lift=fan.vy*hit.scale*(release?hit.drag:1)
    const y=.071+u*(t*(lift-4.905*t)+.028)
    const run=(release?-3.04*hit.drag*u:hit.push+.51)*u*hit.scale*(-Math.expm1(-1.42*t))/1.42
    p.setXYZ(first+j,hit.x+side*reach*fan.x,Math.max(.008,y),hit.z+reach*fan.z+run)
  }
  for(let j=0;j<102;j++){
    const row=Math.floor(j/34)-1,angle=Math.PI*2*(j%34)/33
    const r=(.114+.91*hit.age+.028*row)*(1+.056*Math.sin(7*angle+hit.age*6)+.067*Math.cos(4*angle-hit.age*3))
    const height=.062+(row===0?.039:0)*Math.exp(-1.68*hit.age)*hit.scale*(.81+.35*Math.cos(13*angle))
    p.setXYZ(40*588+i*102+j,hit.x+Math.cos(angle)*r,height,hit.z+Math.sin(angle)*r)
  }
}

// Reconstruct the four most recent strides when a replay seeks or skips a frame.
function seek(team,mark,hit,slot,time,speed) {
  const [x,y,phase,size]=mark
  const lead=slot%10>=8?.031:.026
  const n=Math.floor(team.phase-phase+lead)
  const serial=n-((n+4-Math.floor(slot/10))%4)
  const lag=(team.phase-phase+lead-serial)*4.21
  hit.born=-2
  if(lag>team.distance || lag<0 || speed<=0)return
  hit.born=time-lag/speed
  hit.scale=Math.min(1.05,Math.sqrt(speed/11.56))*size**.47
  hit.x=x
  hit.origin=team.distance-y-lag+(slot%10>=8?.031:lead*4.21)
  hit.push=.082*speed
  hit.release=(slot%10>=8?.218:.277)*4.21/speed
  hit.drag=1
}

function contacts(events,previous,soles,team,time,dt,reset,marks) {
  const lane=team.x===0?0:10
  for(let i=0;i<10;i++){
    const foot=soles[lane+i],last=previous[i]
    if(!reset && dt>0 && last.y>.071 && foot.y<=.071 && (i<8 || team.fall<.12)){
      const part=(last.y-.071)/(last.y-foot.y)
      const hit=events[i+10*(last.w%4)]
      const down=(last.y-foot.y)/dt
      const forward=(foot.z-last.z)/dt
      const energy=.6*team.speed+1.6*down+.34*Math.abs(forward)
      hit.scale=THREE.MathUtils.clamp(Math.sqrt(energy/11.2),.34,1.065)*(i<8?1:.83)
      hit.push=THREE.MathUtils.clamp(forward*.21,-1.7,2.1)
      hit.born=time-dt*(1-part)
      hit.release=Infinity
      hit.drag=1
      hit.x=last.x+(foot.x-last.x)*part-team.x
      hit.origin=last.z+(foot.z-last.z)*part-team.z+team.distance
      last.w++
    }
    if(!reset && dt>0 && last.w>0 && last.y<.071 && foot.y>=.071){
      const hit=events[i+10*((last.w-1)%4)]
      const rise=foot.y-last.y
      const hind=i<8 && i%4>=2
      hit.release=time-dt*(foot.y-.071)/rise-hit.born
      hit.drag=(hind?1.08:.91)+.19*(team.resistance??.5)+.09*Math.min(1,rise/(dt*5))
    }
    // Continue the same four-stride cycle that seek reconstructed.
    if(reset)last.w=Math.floor(team.phase-marks[i][2]+(i<8?.026:.031))+1
    last.set(foot.x,foot.y,foot.z,last.w)
  }
}

function landingPool(water){
  const rings=water?.landings.value
  let offset=0,x0=0,z0=0
  return {
    start(team){
      if(!rings)return
      offset=team.x===0?0:8
      x0=team.x
      z0=team.z
      for(let i=offset;i<offset+8;i++)rings[i].w=0
    },
    land(x,z,age,size){
      if(!rings)return
      const power=size*135*(1-age/.245)
      let slot=offset
      for(let i=offset+1;i<offset+8;i++)if(rings[i].w<rings[slot].w)slot=i
      if(rings[slot].w<power)rings[slot].set(x0+x,z0+z,.029+age*.62,power)
    }
  }
}

export function sprayMesh(marks,ripples,water=undefined,low=false) {
  if(marks?.Red?.length!==10 || marks?.Indigo?.length!==10 || !ripples?.isTexture)throw Error('Missing strike measurements')
  let seed=6217
  const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  const events=Array.from({length:40},()=>burst(random,low))
  const wake=new THREE.MeshPhongMaterial({color:0x946238,opacity:.257,transparent:true,
    depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true})
  const noise=breakup()
  const filmLayer=film(ripples,noise,water)
  const previous=Array.from({length:10},()=>new THREE.Vector4())
  const ripplesAtRest=landingPool(water)
  const strength=filmLayer.uniforms.filmStrength.value
  const release=filmLayer.uniforms.releaseStrength.value
  const mesh=new THREE.Mesh(geometry(),[filmLayer,wake])
  const sun=filmLayer.uniforms.sunAxis
  const beads=droplets('Water beads',false,sun),clods=droplets('Clods',true),clouds=low?null:mist(noise,sun)
  const pose=new THREE.Matrix4(),tint=new THREE.Color()
  const {position:p,normal}=mesh.geometry.attributes
  normal.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled=false
  const particles=clouds?[beads,clods,clouds]:[beads,clods]
  mesh.add(...particles)
  let last=-1,distance=0,owner=''
  return {mesh,draw(time,team){
    if(!Number.isFinite(time+team?.distance+team?.speed+team?.phase) || !marks[team.prefix])throw Error('Invalid splash time')
    mesh.visible=team.strength>.04
    const dt=time-last,dx=team.distance-distance
    const reset=owner!==team.prefix || dt<0 || dt>.2 || dx<0 || last<0
    const speed=!reset && dt>0?Math.max(0,dx/dt):team.speed
    last=mesh.visible?time:-1
    owner=team.prefix
    distance=team.distance
    ripplesAtRest.start(team)
    if(!mesh.visible)return
    if(water)contacts(events,previous,water.soles.value,team,time,dt,reset,marks[owner])
    for(const drops of particles)drops.count=0
    p.array.fill(0)
    strength.fill(0)
    release.fill(0)
    events.forEach((hit,i)=>{
      if(reset || !water)seek(team,marks[owner][i%10],hit,i,time,speed)
      hit.age=time-hit.born
      hit.z=hit.origin-team.distance
      if(hit.age<0 || hit.age>=1.36 || (i%10>=8 && team.fall>.12 && hit.age<team.fall-.12))return
      strength[i]=1-THREE.MathUtils.smoothstep(hit.age,.136,.44)
      const lifted=hit.age-hit.release
      if(lifted>=0)release[i]=1-THREE.MathUtils.smoothstep(lifted,.145,.422)
      sheets(hit,p,i)
      if(strength[i]>0 || release[i]>0)normals(p,normal,i*588)
      scatter(hit,beads,clods,pose,tint,ripplesAtRest.land)
      if(clouds)plume(hit,clouds,pose,tint)
    })
    p.needsUpdate=normal.needsUpdate=true
    for(const drops of particles){
      drops.instanceMatrix.needsUpdate=true
      if(drops.instanceColor)drops.instanceColor.needsUpdate=true
    }
  }}
}
