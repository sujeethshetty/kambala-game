import * as THREE from 'three'
import {pavilionFlowers} from './garlands.mjs'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Keep the clay roof, deck, front drapes and valances. The GLB combines the
// old round posts, their collars and the back curtains with those same meshes.
function stripHall(mesh){
  const {name}=mesh.material
  if(!['Timber','Brass','Silk'].includes(name))return
  const g=mesh.geometry,p=g.attributes.position,idx=g.index.array
  const kept=[]
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2]
    const x=Math.abs((p.getX(a)+p.getX(b)+p.getX(c))/3)
    const y=(p.getY(a)+p.getY(b)+p.getY(c))/3
    const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3
    const post=Math.abs(x-3.635)<.82 && Math.abs(z-(z<0?-1.494:1.59))<.32
    if(name==='Timber' && post && y>.001 && y<3.25)continue
    if(name==='Brass' && post && Math.abs(x-3.635)<.309 && y<3.14)continue
    if(name!=='Timber' && z< -2.325 && y<3.38)continue
    kept.push(a,b,c)
  }
  g.setIndex(kept)
}

// Wood, cross-grain beams, metal and stone share a single draw. The two
// texture coordinates store the direction of the grain and the finish.
function carving(g,tint,finish=0) {
  const rgb=new THREE.Color(tint)
  const {position,uv}=g.attributes
  const color=new THREE.BufferAttribute(new Float32Array(position.count*3),3)
  for(let i=0;i<position.count;i++){
    color.setXYZ(i,rgb.r,rgb.g,rgb.b)
    uv.setXY(i,finish===1?1:0,finish)
  }
  g.setAttribute('color',color)
  return g
}

// The wood map has a horizontal grain. Follow the axis of each post, crossbeam
// and plank, with darker end cuts and an irregular reflection from the oil lamps.
function woodPattern(deck){
  return `#include <metalnessmap_fragment>
    float metal=step(1.5,finish.y)*(1.-step(2.5,finish.y));
    float stone=step(2.5,finish.y);
    vec2 st=mix(cut.yx,cut.xy,finish.x)+cut.z*vec2(.043,.863);
    float stain=texture2D(woodFibre,st*vec2(.297,.49)).r;
    float knot=texture2D(woodFibre,st*vec2(.56,.115)+.16).r;
    st.y+=.007*sin(6.3*st.x+.6*sin(12.*st.y))+.043*(knot-.71);
    float pores=texture2D(woodFibre,st*vec2(.49,2.12)).r;
    float bands=texture2D(woodFibre,st*vec2(.55,.64)).r;
    float dust=texture2D(woodFibre,(cut.xy+cut.z*.743)*3.04).r;
    float lights=clamp(.473+1.42*(stain-.72)+1.49*(bands-.73)+1.32*(pores-.73),0.,1.);
    vec3 colour=mix(vec3(.38,.3,.27),vec3(1.15,1.12,1.06),lights);
    float ring=sin(193.*st.y+9.*bands+2.*knot);
    colour*=1.+.091*ring*(1.-smoothstep(.002,.013,fwidth(st.y)));
    float shade=1.-smoothstep(-3.42,-2.55,cut.z);
    colour*=mix(vec3(1.),vec3(.49,.57,.81),shade);
    colour=mix(colour,vec3(.72+.56*dust),metal);
    float stoneSpeckle=texture2D(woodFibre,vec2(cut.z-cut.x,cut.y+cut.x+cut.z)*7.25).r;
    colour=mix(colour,vec3(.456+1.27*(stoneSpeckle-.7)+.466*dust),stone);
    diffuseColor.rgb*=max(colour,vec3(.085));
    roughnessFactor=clamp(.461+.31*stone-.14*metal+.53*(.71-pores),.214,.98);
    metalnessFactor=.805*metal;
    ${deck?floorPattern():''}`
}

function floorPattern(){
  return `
    float deckMask=1.-step(.001,abs(cut.y));
    float board=cut.z*4.;
    float joint=min(fract(board),1.-fract(board));
    float edge=1.-smoothstep(.002,.016+.38*fwidth(board),joint);
    float boardTint=fract(sin(floor(board)*13.1)*527.3);
    diffuseColor.rgb*=vec3(1.05,1.29,1.3)*(.74+.49*boardTint)*(1.-edge*.82*deckMask);
    roughnessFactor=clamp(.394+.21*(.74-pores)+edge*.31,.23,.76);
    vec2 foot=vec2(abs(cut.x)-3.287,cut.z-1.966);
    float radius=length(foot)+.006*(.74-dust);
    float petals=.451+.068*cos(12.*atan(foot.y,foot.x));
    float stroke=min(abs(radius-petals),min(abs(radius-.341),abs(radius-.558)));
    float chalk=deckMask*(1.-smoothstep(.001,.005+.44*fwidth(radius),stroke));
    chalk*=smoothstep(.28,.765,dust)*smoothstep(.265,.348,radius);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.61,.464,.325),.55*chalk);
    float rear=distance(vec2(abs(cut.x),cut.z),vec2(3.013,-1.511));
    float footShade=smoothstep(.23,.43,radius)*smoothstep(.19,.36,rear);
    diffuseColor.rgb*=mix(1.,.35+.65*footShade,deckMask);`
}

function timber(grain,deck=false){
  const m=new THREE.MeshStandardMaterial({name:deck?'Deck boards':'Carved rosewood',vertexColors:true})
  m.onBeforeCompile=shader=>{
    shader.uniforms.woodFibre={value:grain}
    shader.vertexShader='varying vec3 cut; varying vec2 finish;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      cut=position;
      finish=${deck?'vec2(1.,1.)':'uv'};`)
    shader.fragmentShader='varying vec3 cut; varying vec2 finish; uniform sampler2D woodFibre;\n'+shader.fragmentShader
      .replace('#include <metalnessmap_fragment>',woodPattern(deck))
  }
  m.customProgramCacheKey=()=>deck?'teak boards':'carved wood'
  return m
}

function block(x,y,z,w,h,d,color,finish=0){
  return carving(new THREE.BoxGeometry(w,h,d).translate(x,y,z),color,finish)
}

function turning(rows,segments,color,finish=0,flutes=0){
  const g=new THREE.LatheGeometry(rows.map(([h,r])=>new THREE.Vector2(r,h)),segments)
  const p=g.attributes.position
  if(flutes)for(let i=0;i<p.count;i++){
    const a=Math.atan2(p.getX(i),p.getZ(i))
    const f=1+.052*Math.cos(flutes*a)
    p.setXYZ(i,p.getX(i)*f,p.getY(i),p.getZ(i)*f)
  }
  g.computeVertexNormals()
  return carving(g,color,finish)
}

function rosette(parts,x,y,z,r,compact){
  const count=compact?6:8
  const ring=new THREE.TorusGeometry(r,.075*r,5,compact?16:32)
  parts.push(carving(ring.translate(x,y,z),0xbf7c35,2))
  for(let i=0;i<count;i++){
    const a=i*Math.PI*2/count
    const bud=new THREE.SphereGeometry(r,compact?5:8,compact?3:5)
    bud.scale(.295,.15,.125).translate(.54*r,0,0).rotateZ(a)
    parts.push(carving(bud.translate(x,y,z),0xaa5b26))
  }
  parts.push(carving(new THREE.SphereGeometry(.255*r,8,5).translate(x,y,z),0xcf8b3b,2))
}

function bracket(parts,sign,compact){
  // Two curved braces carry the projecting end of the lintel.
  const spine=[[.077,2.49],[.214,2.655],[.392,2.753],[.524,2.913],[.765,3.051]]
  const arc=new THREE.CatmullRomCurve3(spine.map(([x,y])=>new THREE.Vector3(sign*x,y,0)))
  const curve=new THREE.TubeGeometry(arc,compact?12:24,.072,8)
  parts.push(carving(curve,0x60341c,1))
  const curl=[[.452,2.826],[.524,2.82],[.606,2.858],[.624,2.922],[.577,2.969],[.543,2.952],[.549,2.915]]
  const line=new THREE.CatmullRomCurve3(curl.map(([x,y])=>new THREE.Vector3(sign*x,y,.023)))
  parts.push(carving(new THREE.TubeGeometry(line,compact?14:27,.024,6),0x935024,1))
  parts.push(block(sign*.442,3.069,0,.84,.111,.316,0x522712,1))
  parts.push(block(sign*.412,3.006,0,.66,.047,.257,0x82441e,1))
  parts.push(block(sign*.33,2.91,0,.19,.185,.206,0x5f2a13,1))
  rosette(parts,sign*.323,2.9,.109,.082,compact)
}

function column(compact){
  const parts=[],s=compact?16:32
  for(const [y,h,w] of [[.068,.136,.602],[.155,.045,.548],[.215,.079,.463],[.276,.045,.515]]){
    parts.push(block(0,y,0,w,h,w,0x4e4340,3))
  }
  parts.push(turning([[.296,.251],[.31,.251],[.333,.215],[.361,.203],[.403,.193],[.44,.168]],s,0x61301a))
  parts.push(block(0,.558,0,.334,.274,.334,0x5d2b13))
  parts.push(block(0,.56,.171,.221,.215,.02,0x36170c))
  rosette(parts,0,.56,.188,.093,compact)
  parts.push(turning([[.693,.217],[.725,.215],[.743,.181],[.761,.206],[.792,.203],[.837,.154],
    [.882,.167],[.908,.149],[.944,.138],[1.11,.133],[1.96,.119],[2.24,.124],[2.383,.147],
    [2.42,.169],[2.481,.15],[2.53,.166],[2.555,.204],[2.585,.201]],s,0x713718))
  parts.push(turning([[.82,.165],[.87,.19],[.952,.144],[1.03,.137]],s,0x83441e,0,8))
  parts.push(turning([[2.364,.142],[2.462,.2],[2.524,.178],[2.613,.233],[2.686,.191],[2.773,.15]],s,0x89411e,0,8))
  parts.push(block(0,2.874,0,.371,.256,.369,0x50220f))
  parts.push(block(0,3.062,0,.566,.112,.472,0x633217,1))
  rosette(parts,0,2.875,.191,.105,compact)
  for(const [y,r] of [[.342,.222],[.709,.226],[.795,.212],[1.011,.151],[1.051,.143],[2.322,.149],[2.39,.18],[2.576,.231],[2.731,.196]]){
    parts.push(turning([[y-.014,r-.019],[y-.009,r],[y+.007,r],[y+.013,r-.018]],s,0xc98a42,2))
  }
  for(const sign of [-1,1])bracket(parts,sign,compact)
  return mergeGeometries(parts)
}

// Raised, stepped surrounds catch a thin highlight around the recessed panels.
function frame(x,y,z,w,h,color){
  const profile=[[1,0],[.97,.012],[.902,.021],[.846,.021],[.799,.002],[.76,.015],[.72,-.006]]
  const points=profile.map(([r,d])=>new THREE.Vector2(.7071*r,d))
  return carving(new THREE.LatheGeometry(points,4,Math.PI/4)
    .rotateX(Math.PI/2).scale(w,h,1).translate(x,y,z),color,1)
}

function pull(parts,side){
  const x=.215*side
  const boss=new THREE.SphereGeometry(.054,12,7).scale(1,.91,.77)
  parts.push(carving(boss.translate(x,1.237,-3.319),0xb98034,2))
  const ring=new THREE.TorusGeometry(.064,.011,5,16)
  parts.push(carving(ring.translate(x,1.177,-3.283),0xe1a34b,2))
}

function doorwayTrim(parts,compact){
  for(const sign of [-1,1]){
    pull(parts,sign)
    const pilaster=[[.069,.084],[.17,.084],[.236,.048],[.31,.066],[.38,.043],[1.965,.043],
      [2.01,.068],[2.06,.046],[2.16,.085],[2.27,.078],[2.33,.103]]
    const shape=turning(pilaster,compact?8:18,0x934920,0,compact?0:6)
    parts.push(shape.translate(sign*1.069,0,-3.22))
    for(let j=0;j<8;j++){
      const diamond=block(0,0,0,.069,.069,.014,0xad6434)
      parts.push(diamond.rotateZ(Math.PI*.25).translate(sign*1.185,.39+.244*j,-3.277))
    }
  }
  for(let i=-5;i<=5;i++){
    const panel=frame(i*.233,2.543,-3.16,.186,.144,0xb77637)
    parts.push(panel)
  }
  parts.push(block(0,2.413,-3.233,2.58,.032,.078,0xaf7226,2))
  parts.push(block(0,2.676,-3.126,2.929,.023,.068,0xa46834,1))
}

function door(parts,compact){
  parts.push(block(0,1.246,-3.596,2.25,2.59,.13,0x27150f))
  parts.push(block(0,3.003,-3.664,8.12,.719,.2,0x46291e,1))
  for(const side of [-1,1]){
    const x=side*.454
    parts.push(block(x,1.193,-3.492,.884,2.26,.12,0x401b0c))
    for(const y of [.439,1.17,1.899]){
      parts.push(block(x,y,-3.426,.694,.595,.026,0x733311,1))
      parts.push(block(x,y,-3.403,.65,.554,.022,0x281508))
      parts.push(block(x,y,-3.382,.56,.481,.03,0x50240f))
      parts.push(frame(x,y,-3.355,.694,.591,0x985525))
    }
    for(const [dx,w,d,c] of [[.947,.073,.18,0x844722],[1.023,.071,.124,0x422112],[1.145,.173,.24,0x703418]]){
      parts.push(block(dx*side,1.23,-3.409,w,2.435,d,c))
    }
    for(let j=0;j<12;j++){
      const boss=new THREE.SphereGeometry(.022,7,4)
      parts.push(carving(boss.translate(side*.093,.161+j*.184,-3.407),0xc4873c,2))
    }
    rosette(parts,x,.439,-3.34,.096,compact)
    rosette(parts,x,1.17,-3.34,.115,compact)
  }
  for(const [y,w,h,d] of [[.046,2.55,.113,.48],[2.31,2.306,.067,.3],[2.397,2.56,.105,.24],[2.55,2.88,.197,.37],[2.7,2.99,.065,.462]]){
    parts.push(block(0,y,-3.367,w,h,d,0x673517,1))
  }
}

function bay(parts,compact) {
  parts.push(block(0,1.2,-4.205,2.72,3.57,.195,0x0b1822,3))
  parts.push(block(0,2.056,-4.01,2.74,.122,.169,0x552817,1))
  parts.push(block(0,2.11,-3.192,2.731,.071,.23,0x783813,1))
  parts.push(block(0,2.334,-3.192,2.731,.054,.23,0x793b1a,1))
  parts.push(block(0,.821,-3.104,2.812,.064,.24,0x9a5c32,1))
  for(let j=-6;j<=6;j++){
    for(const sign of [-1,1]){
      const strut=block(0,0,0,.034,.302,.036,0xa46431)
      parts.push(strut.rotateZ(.715*sign).translate(.185*j,2.225,-3.11))
    }
  }
  for(const [y,w,h] of [[.14,2.78,.342],[.56,2.72,.515],[.932,2.84,.139],[2.378,2.84,.157],[2.633,2.79,.345]]){
    parts.push(block(0,y,-3.238,w,h,.206,0x542814,1))
  }
  for(const sign of [-1,1]){
    parts.push(block(1.275*sign,1.656,-3.242,.138,1.458,.16,0x562a11))
    parts.push(block(.59*sign,1.656,-3.23,.093,1.447,.164,0x663618))
    parts.push(block(.596*sign,.55,-3.117,1.08,.37,.06,0x331507))
    parts.push(frame(.596*sign,.54,-3.063,1.092,.423,0x90532b))
  }
  const profile=[[.988,.044],[1.11,.038],[1.175,.062],[1.29,.039],[1.884,.026],[2.019,.051],[2.084,.034],[2.154,.057],[2.339,.042]]
  for(let i=-6;i<=6;i++){
    if(Math.abs(i)===3)continue
    const baluster=turning(profile,compact?6:10,i%2?0x663319:0x552610)
    parts.push(baluster.translate(i*.178,0,-3.276))
  }
}

// Low eaves surround an open court beyond the stage. Layered clay tiles,
// timber rafters and plaster are silhouettes against the moving dusk sky.
function outerCourt(material,compact){
  const parts=[]
  for(const side of [-1,1]){
    const x=side*10.65
    parts.push(block(x,.114,-10.13,13.46,1.69,.2,0x984520,3))
    parts.push(block(x,1.379,-10.08,13.46,.869,.2,0xce915c,3))
    parts.push(block(x,1.718,-9.85,13.72,.181,.98,0x552610,1))
    const pitch=.448
    const tiles=block(0,0,0,14.16,.126,3.28,0x8a3522,3)
    parts.push(tiles.rotateX(pitch).translate(x,2.16,-10.31))
    const count=compact?40:72
    for(let i=0;i<count;i++){
      const tile=new THREE.CylinderGeometry(.072,.097,3.31,compact?5:8,1)
      tile.rotateX(Math.PI/2+pitch).translate(x-7.02+14.04*i/count,2.218,-10.294)
      parts.push(carving(tile,0xb2512e,3))
    }
    for(let i=-3;i<=3;i++){
      parts.push(block(x+i*1.81,.52,-9.184,.13,2.47,.126,0x462513))
      parts.push(block(x+i*1.81,1.61,-9.108,.33,.16,.189,0x492617,1))
    }
    parts.push(block(side*4.913,.03,-3.55,1.9,1.528,.222,0x802f1a,3))
    parts.push(block(side*4.85,.828,-3.58,1.92,.096,.344,0x46210f,1))
  }
  const court=new THREE.Mesh(mergeGeometries(parts),material)
  court.name='Tiled courtyard'
  court.receiveShadow=true
  return court
}

function woodwork(scene,grain,compact){
  const m=timber(grain)
  const pillars=new THREE.InstancedMesh(column(compact),m,4)
  pillars.name='Carved timber pillars'
  const matrix=new THREE.Matrix4()
  for(const [i,x] of [-3.635,3.635,-3.635,3.635].entries()){
    pillars.setMatrixAt(i,matrix.makeTranslation(x,0,i<2?1.59:-1.494))
  }
  const entrance=[],side=[]
  scene.add(outerCourt(m,compact))
  door(entrance,compact)
  doorwayTrim(entrance,compact)
  bay(side,compact)
  const doors=new THREE.Mesh(mergeGeometries(entrance),m)
  doors.name='Carved doorway'
  const screens=new THREE.InstancedMesh(mergeGeometries(side),m,2)
  screens.name='Courtyard screens'
  for(let i=0;i<2;i++)screens.setMatrixAt(i,matrix.makeTranslation(i?2.56:-2.56,0,0))
  for(const item of [pillars,doors,screens]){
    item.castShadow=item.receiveShadow=true
    scene.add(item)
  }
}

export function dressPavilion(scene,hall,compact){
  if(!scene?.isScene||!hall?.isObject3D||typeof compact!=='boolean')throw Error('Missing pavilion')
  const boards=hall.getObjectsByProperty('isMesh',true).find(m=>m.material.name==='Timber')
  const grain=boards?.material?.map
  if(!grain?.isTexture)throw Error('Expected wood grain on the pavilion')
  for(const part of hall.getObjectsByProperty('isMesh',true)){
    if(['Linen','Palm'].includes(part.material.name))part.removeFromParent()
    else stripHall(part)
  }
  pavilionFlowers(scene,compact)
  boards.material=timber(grain,true)
  woodwork(scene,grain,compact)
}
