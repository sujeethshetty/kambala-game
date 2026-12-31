import * as THREE from 'three'
import {rivalAge,finishLine,championshipWin} from './heat.mjs'
import {createAction,fallOffset} from './action.mjs'
import {runnerLoad,clayResistance} from './drag.mjs'
import {eyelids,expressions} from './expression.mjs'
import {raceField,awardField} from './field.mjs'
import {stageDetails} from './stage.mjs'
import {lighterMesh} from '../../scripts/compact-mesh.mjs'
import {audience,reactToRace,cheerPose} from './stands.mjs'
import {pavilionPlants} from './groves.mjs'
import {eveningLight} from './evening.mjs'
import {finishSurfaces} from './surfaces.mjs'

export const raceTime=31.25
export const length=raceTime+6
export const cameraNames=['Auto','Chase','Trackside','Hooves','Runner','Head-on']

function playback({scene,animations}) {
  if(!animations.length) throw new Error('No animation clip')
  const mixer=new THREE.AnimationMixer(scene)
  const actions=animations.map(clip=>mixer.clipAction(clip).play())
  scene.traverse(o=>{
    if (!o.isMesh) return
    const fine=['Fibres','Groom','Sweat','Tear film'].includes(o.material.name)
    o.castShadow=!fine && !['Eyes','Cornea'].includes(o.material.name)
    if(fine)o.layers.set(1)
    o.receiveShadow=true
    o.frustumCulled=false
  })
  return (time,weight=1)=>{
    for(const act of actions)act.setEffectiveWeight(weight)
    mixer.setTime(time)
  }
}

function distantSeats(geometry,simplifier) {
  const {index,attributes}=geometry
  const target=Math.floor(index.count/9)*3
  const [indices]=simplifier.simplify(index.array,attributes.position.array,3,target,.006,['LockBorder','ErrorAbsolute'])
  return new THREE.BufferAttribute(indices,1)
}

function bakeCheer(crowd,compact,simplifier) {
  const play=playback(crowd)
  const actors=[]
  crowd.scene.traverse(source=>{
    if(!source.isSkinnedMesh)return
    const farIndex=simplifier?distantSeats(source.geometry,simplifier):null
    actors.push({source,farIndex,frames:[],pose:cheerPose(source,actors.length)})
  })
  if(actors.length!==6)throw Error('The spectator group needs six rigs')
  for(let k=0;k<96;k+=compact?2:1) {
    play(k/16)
    for(const actor of actors)actor.pose(k/16)
    crowd.scene.updateMatrixWorld(true)
    actors.forEach(actor=>actor.frames.push(snapshot(actor.source)))
  }
  return actors
}

function snapshot(mesh) {
  const count=mesh.geometry.attributes.position.count
  const xyz=new Float32Array(count*3)
  const p=new THREE.Vector3()
  for(let i=0;i<count;i++)mesh.getVertexPosition(i,p).toArray(xyz,3*i)
  return xyz
}

// The crowd always uses indexed triangles and packed float triples. Accumulate
// the same area-weighted normals as Three.js directly in the upload buffer.
function crowdNormals(geometry) {
  const {position,normal}=geometry.attributes
  const p=position.array,n=normal.array,index=geometry.index.array
  n.fill(0)
  for(let i=0;i<index.length;i+=3){
    const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
    const x=p[c]-p[b],y=p[c+1]-p[b+1],z=p[c+2]-p[b+2]
    const u=p[a]-p[b],v=p[a+1]-p[b+1],w=p[a+2]-p[b+2]
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
    n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz
    n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz
    n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz
  }
  for(let i=0;i<n.length;i+=3){
    const x=n[i],y=n[i+1],z=n[i+2]
    const scale=1/(Math.sqrt(x*x+y*y+z*z)||1)
    n[i]=x*scale
    n[i+1]=y*scale
    n[i+2]=z*scale
  }
  normal.needsUpdate=true
}

// Instances move between the two batches. A single cached bounding sphere
// would go stale, especially for the water camera on the opposite bank.
function crowdVolume(batch){
  const bounds=[]
  batch.frustumCulled=true
  batch.intersectsFrustum=frustum=>{
    for(let i=0;i<batch.count;i++)if(frustum.intersectsSphere(bounds[i]))return true
    return false
  }
  return bounds
}

function cheerBank(parent,model,seats,offset,compact) {
  const geometry=model.source.geometry.clone()
  const attr=geometry.attributes.position
  const normal=geometry.attributes.normal
  if(!geometry.index || ![attr,normal].every(a=>a.itemSize===3 && a.array instanceof Float32Array && !a.isInterleavedBufferAttribute)){
    throw Error('Expected indexed crowd geometry with packed positions and normals')
  }
  attr.setUsage(THREE.DynamicDrawUsage)
  normal.setUsage(THREE.DynamicDrawUsage)
  const batch=new THREE.InstancedMesh(geometry,model.source.material,seats.length)
  reactToRace(batch,model.source)
  batch.castShadow=batch.receiveShadow=true
  // Layer one is visible to the player but excluded from the water's mirror camera.
  const far=batch.clone()
  // Share every animated attribute. Only the faces change beyond the reflected rows.
  if(model.farIndex){
    far.geometry=new THREE.BufferGeometry().setIndex(model.farIndex)
    for(const [name,attribute] of Object.entries(geometry.attributes))far.geometry.setAttribute(name,attribute)
  }
  far.layers.set(1)
  far.castShadow=far.receiveShadow=false
  const local=crowdVolume(batch),distant=crowdVolume(far)
  const cloth=[0xe6a237,0xbc502b,0x735699,0xfff4d9,0x188571,0xbe3973,0xd27130,
    0x3866a4,0x718342,0xf2dcc1,0x923648,0x467c9c,0xd08b31,0x25858c]
  const transforms=seats.map(([,x,y,z,yaw,size,build],i)=>({
    matrix:new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(size*build,size,size)).setPosition(x,z,-y),
    bounds:new THREE.Sphere(new THREE.Vector3(x,z+size,-y),1.36*size),
    tint:new THREE.Color(cloth[Math.floor(i*7.63+offset)%cloth.length]).multiplyScalar(.8+.39*Math.sin(2.1*yaw+z*14+i)**2)
  }))
  const cadence=13.72+3.85*Math.sin(1.77*offset)
  parent.add(batch,far)
  let lastPose
  return (seconds,z,volume,reflected)=>{
    batch.count=far.count=0
    for(const {matrix,tint,bounds} of transforms) {
      const distance=Math.abs(matrix.elements[14]-z)
      if(distance>=(compact?48:67) || (distance>=(compact?10:18) && !volume.intersectsSphere(bounds)))continue
      const target=distance<reflected?batch:far
      const active=target===batch?local:distant
      active[target.count]=bounds
      target.setMatrixAt(target.count,matrix)
      target.setColorAt(target.count++,tint)
    }
    for(const target of [batch,far]){
      target.visible=target.count>0
      if(!target.visible)continue
      target.instanceMatrix.needsUpdate=target.instanceColor.needsUpdate=true
    }
    if(seconds===lastPose || (!batch.count && !far.count))return
    lastPose=seconds
    const frame=(seconds*cadence+offset)%96*model.frames.length/96
    const k=Math.floor(frame), weight=frame-k
    const a=model.frames[k],b=model.frames[(k+1)%model.frames.length]
    for(let i=0;i<a.length;i++)attr.array[i]=a[i]+(b[i]-a[i])*weight
    attr.needsUpdate=true
    crowdNormals(geometry)
  }
}

function stands(scene,actors,placements,compact,teams) {
  const group=new THREE.Group()
  group.name='Spectators'
  scene.add(group)
  const banks=[]
  const viewers=audience(scene,placements)
  for(let i=0;i<actors.length;i++) {
    const seats=viewers.filter(seat=>seat[0]===i)
    for(let phase=0;phase<3;phase++){
      const groupSeats=seats.filter((_,j)=>j%3===phase)
      banks.push(cheerBank(group,actors[i],groupSeats,i*11.37+phase*29.13,compact))
    }
  }
  const view=new THREE.Frustum(),clip=new THREE.Matrix4()
  const bounds=new THREE.Box3()
  const rice=scene.getObjectByName('Rice').children.concat(scene.getObjectByName('Middle rice').children)
  const shadow=scene.children.find(light=>light.isDirectionalLight && light.castShadow).shadow
  let previousCasters
  return (time,z,camera,frozen=false)=>{
    camera.updateMatrixWorld()
    view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    // Include the moving cane, the trailing runner and their mirror image.
    for(const team of teams){
      bounds.min.set(team.x-3,-3.5,team.z-5.8)
      bounds.max.set(team.x+3,3.5,team.z+2.7)
      team.root.visible=Math.abs(team.z-z)<(compact?8:14) || view.intersectsBox(bounds)
    }
    for(const actor of actors)actor.source.material.userData.passingTeam.value.set(time,z)
    for(const plants of rice)plants.visible=plants.visible && view.intersectsBox(plants.boundingBox)
    const reflected=compact?7.35:Math.abs(camera.matrixWorld.elements[10])>.6?18:10.5
    banks.forEach(draw=>draw(time,z,view,reflected))
    // The orbit keeps the same pose but changes which spectators cast shadows.
    const casters=frozen?[time,reflected,...teams.map(t=>[t.x,t.z,t.root.visible])].join('/'):null
    shadow.autoUpdate=!frozen
    if(frozen && casters!==previousCasters)shadow.needsUpdate=true
    previousCasters=casters
  }
}

function buffaloForm(rig) {
  // Work in the exported rest pose. The shoulder seat, halter, legs and
  // hooves keep their rig coordinates in every round.
  const skin=rig.children.find(o=>o.name.endsWith('_skin'))
  const centre=rig.position.x
  const targets=skin.children.filter(o=>['Horn','Buffalo','Fibres'].includes(o.material.name))
  if(targets.length!==3)throw Error('Missing buffalo surfaces on '+rig.name)
  const parts=targets.map(o=>{
    const position=o.geometry.attributes.position
    return {position,rest:position.clone(),horn:o.material.name==='Horn'}
  })
  let current=3
  return round=>{
    if(round===current)return
    if(![1,2,3].includes(round))throw RangeError('Invalid animal build')
    const light=(3-round)*.5
    for(const part of parts)fitBody(part,centre,light)
    current=round
  }
}

function fitBody({position,rest,horn},centre,light) {
  const smooth=THREE.MathUtils.smoothstep
  for(let i=0;i<rest.count;i++){
    const x=rest.getX(i),y=rest.getY(i),z=rest.getZ(i)
    if(horn){
      const taper=light*smooth(1.21-z,0,.82)
      position.setXYZ(i,x+(centre-x)*.148*taper,y+.032*taper,z+(1.18-z)*.312*taper)
      continue
    }
    const body=smooth(y,.39,.932)*(1-smooth(y,1.36,1.64))
    const flank=smooth(z,-1.095,-.775)*(1-smooth(z,.641,1.035))
    const shape=body*flank*light
    position.setXYZ(i,x+(centre-x)*.161*shape,y+(1.197-y)*.135*shape,z)
  }
  position.needsUpdate=true
}

// Cameras swap the lanes in a friend race. The gait stays with the team.
export function stridePhase(metres,team){
  if(!Number.isFinite(metres)||!['red','blue'].includes(team))throw RangeError('Invalid stride')
  return metres/4.21+(team==='blue'?.173:0)
}

export function teamRig(asset,index) {
  if(!asset?.scene || ![0,1].includes(index))throw new TypeError('Invalid team')
  const prefix=index?'Indigo':'Red'
  const root=asset.scene
  const runner=root.getObjectByName(prefix+'_runner')
  const palm=runner.getObjectByName('PalmR')
  const yoke=root.getObjectByName(prefix+'_yoke')
  const tip=yoke.getObjectByName('Lead8'),knot=yoke.getObjectByName('Lead0')
  const play=playback(asset)
  runner.position.set(0,0,-2.632)
  root.updateMatrixWorld(true)
  const lead=root.getObjectByName(prefix+'_lead'),mate=root.getObjectByName(prefix+'_mate')
  const feet=['FrontL','FrontR','RearL','RearR'].map(key=>lead.getObjectByName(key))
  feet.push(...['FrontL_1','FrontR_1','RearL_1','RearR_1'].map(key=>mate.getObjectByName(key)))
  feet.push(runner.getObjectByName('FootL'),runner.getObjectByName('FootR'))
  if(feet.some(b=>!b?.isBone))throw new Error('Missing water contact')
  const action=createAction(runner,yoke,lead,mate)
  const animate=expressions(lead,mate,runner,index)
  const leadForm=buffaloForm(lead),mateForm=buffaloForm(mate)
  const anchor=palm.worldToLocal(tip.getWorldPosition(new THREE.Vector3()))
  const delta=new THREE.Vector3(),taut=new THREE.Vector3()
  const links=Array.from({length:8},(_,i)=>yoke.getObjectByName('Lead'+(i+1)))
  return {
    root,prefix,feet,runner,x:6.4*index,
    place(travel,weight,age=-1,fall=-1,lane=index,time=0,round=3,speed=weight*(finishLine+6)/(raceTime-1.1)){
      if(!Number.isFinite(travel+weight+age+fall+time+speed)||speed<0||weight<0||weight>1)throw RangeError('Invalid team pose')
      action.restore()
      if(![0,1].includes(lane))throw RangeError('Missing lane')
      leadForm(round)
      mateForm(round)
      this.x=6.4*lane
      this.fall=fall
      this.z=travel-2.08
      this.distance=travel
      // Both teams encounter the same strips of softer soil at the same distance.
      this.resistance=clayResistance(travel)
      this.strength=weight
      this.speed=speed
      this.phase=stridePhase(travel,index?'blue':'red')
      root.position.set(this.x,0,this.z)
      runner.position.set(-.523*weight,0,-2.632-.292*weight)
      play(((this.phase+3)%1)*40/24,weight)
      const load=runnerLoad(this,age)
      action.pose(age,fall,load)
      const brace=weight*THREE.MathUtils.smoothstep(Math.cos(4*Math.PI*(this.phase-.089)),-.41,.95)
      animate(time,weight,fall,age,fall>=0?0:brace*this.resistance)
      // Keep the line exactly in the hand while easing out of the stationary pose.
      root.updateMatrixWorld(true)
      palm.localToWorld(delta.copy(anchor))
      if(fall>.30) {
        const dropped=new THREE.Vector3(this.x+.064,.083,this.z-1.66)
        delta.lerp(dropped,THREE.MathUtils.smoothstep(fall,.30,.68))
      }
      tip.parent.worldToLocal(delta).sub(tip.position)
      links.forEach((link,i)=>link.position.addScaledVector(delta,(i+1)/8))
      if(load)for(let i=0;i<7;i++){
        taut.lerpVectors(knot.position,tip.position,(i+1)/8)
        links[i].position.lerp(taut,load.pull)
      }
    }
  }
}

export const countdownTime=3
export const finishHold=3.35

function finishTravel(after) {
  // Hold the exact contact frame, then ease the runners through the tape in slow motion.
  return .26*Math.max(0,after-2.45)**2
}

function running(teams,state,after) {
  const {status,time,swing}=state
  const player=state[state.team],rival=state[state.opponent]
  const weight=THREE.MathUtils.smoothstep(time,0,.285)
  const kick=status==='disqualified'||state.bothOut
  const rivalKick=state.opponentOut||state.bothOut
  const slow=.15*(1-Math.max(0,1-after/.3)**2)
  const speedFactor=(kick||rivalKick) ? .55 : 1
  const extra=(speed,out)=>out?4*after+(speed*.64-4)*slow:speed*after*speedFactor
  const clock=countdownTime+time+after
  teams[0].place(player.x+extra(player.speed,kick),weight,time+after-swing,kick?after:-1,0,clock,3,kick?4:player.speed*speedFactor)
  const age=state.online?time+after-state.rivalSwing:rivalAge(time+after,state.round)
  teams[1].place(rival.x+extra(rival.speed,rivalKick),weight,age,rivalKick?after:-1,1,clock,state.online?3:state.round,
    rivalKick?4:rival.speed*speedFactor)
}

export function demoStroke(t,lane) {
  if(!Number.isFinite(t)||t<0||![0,1].includes(lane))throw RangeError('Invalid preview stroke')
  return (t-1.61-.86*lane)%1.73
}

export function previewDistance(t) {
  if(!Number.isFinite(t)||t<0||t>raceTime)throw RangeError('Preview time')
  const dt=Math.max(0,t-.55)
  const u=Math.min(1,dt/1.1)
  return (finishLine+6)*(Math.max(0,dt-1.1)+1.1*(u*u*u-.5*u**4))/(raceTime-1.1)
}

function _track(scene,assets,quality,simplifier) {
  const field=raceField(scene,assets.Landscape,assets.spray,assets.soil,quality)
  const teams=[assets.Red,assets.Indigo].map(teamRig)
  const actors=bakeCheer(assets.Crowd,quality.compact,simplifier)
  const cheer=stands(scene,actors,assets.seats,quality.compact,teams)
  scene.add(assets.Red.scene,assets.Indigo.scene)
  const blueFirst=[teams[1],teams[0]]
  function grid(team,time,round,title) {
    const order=team==='blue'?blueFirst:teams
    order.forEach((pair,i)=>pair.place(0,0,-1,-1,i,time,i===1?round:3))
    field(time,order,order[0].z,title)
    return order[0].z
  }
  function preview(t) {
    // Integrate the smooth launch velocity, including a little runoff beyond the markers.
    const dt=Math.max(0,t-.55)
    const u=Math.min(1,dt/1.1)
    const drive=u*u*(3-2*u)
    const distance=previewDistance(t)
    const lead=.16+.32*Math.cos(1.235*t)+.476*t/raceTime
    teams.forEach((team,i)=>team.place(distance-i*lead*drive,drive,demoStroke(t,i),-1,i,t))
    field(t,teams)
    return teams[0].z
  }
  function game(state,after) {
    const order=state.team==='blue'?blueFirst:teams
    running(order,state,after)
    const focus=order[state.status==='lost'||state.opponentOut?1:0]
    const z=focus.z+(focus.fall>=0?fallOffset(after):0)
    field(state.time+after,order,z)
    return z
  }
  return {preview,game,grid,cheer}
}

function _prize(scene,assets,quality) {
  const petals=awardField(scene,assets.Pavilion,quality.shadow)
  const cast=[assets.Champion,assets.BlueChampion,assets.CrimsonDance,assets.EmeraldDance]
  const players=cast.map((asset,i)=>{
    const x=[0,0,-1.743,1.743][i]
    asset.scene.position.set(x,0,x?-.56:.896)
    asset.scene.rotation.y=-.031*x
    if(i<2)asset.scene.name=(i?'blue':'red')+' champion'
    else scene.add(asset.scene)
    const play=playback(asset)
    const rig=asset.scene.getObjectByName(['Winner','Winner','CrimsonDance','EmeraldDance'][i])
    const eyes=eyelids(rig,[1.02,1.33,.74,2.17][i])
    return (frame,time)=>{play(frame);eyes(time)}
  })
  const details=stageDetails(scene,cast[2],cast[3],quality.compact)
  let current=-1
  return (time,team='red')=>{
    const chosen=team==='red'?0:1
    if(chosen!==current) {
      if(current>=0)scene.remove(cast[current].scene)
      scene.add(cast[chosen].scene)
      current=chosen
    }
    const frame=Math.min(time,5.999)
    players[chosen](frame,time)
    players[2](frame,time)
    players[3](frame,time)
    details(frame,Math.max(0,time-6))
    petals(time)
  }
}

function director(current) {
  if(current<.21)return 'Chase'
  if(current<.436)return 'Trackside'
  if(current<.568)return 'Hooves'
  if(current<.769)return 'Runner'
  return 'Head-on'
}

function trophyLens(time,portrait){
  const progress=THREE.MathUtils.smoothstep(time-raceTime,0,5.6)
  return portrait?23.85-2.45*progress:27.25-3.75*progress
}

function narrowShot(name,t) {
  const lift=THREE.MathUtils.smoothstep(t,.51,.99)
  const views={
    'Race':[[-2.39,3.08,-6.22],[-.144,1.033,-.96],30],
    'Chase':[[.334+.295*Math.sin(.64*t),2.366,-7.11],[-.107,1.12,-.81],23.2],
    'Trackside':[[-3.24,7.38,-.612],[1.419,1.,-.92],31.3],
    'Runner':[[-2.722,1.496,-1.971],[-.583,1.275,-2.861],38.3],
    'Head-on':[[.19+.232*Math.sin(.75*t),1.65,6.79],[0,.99,-.27],26.4],
    'Hooves':[[-2.434,.317,2.39],[-1.09,.516,.321],35],
    'Fall':[[-2.47,2.218,-4.38],[-.455,1.-.534*lift,-2.88],39.5],
    'Trophy':[[.625*Math.cos((t-raceTime)*.76),1.52,9.51-.335*(t-raceTime)],[0,1.104,0],trophyLens(t,true)]
  }
  return views[name]
}

function view(camera,name,z,time,aspect,prize) {
  if(aspect<1){
    const [eye,aim,fov]=narrowShot(name,time)
    frameView(camera,eye,aim,z,aspect,fov,.081)
    return
  }
  if(camera.userData.compact || aspect<1.69){
    if(name==='Race')return bankOrbit(camera,z,0,aspect,0)
    if(name==='Trackside')return frameView(camera,[-5.5,3.72,-.91],[0,.67,-1],z,aspect,44.5,4.255,true)
  }
  const cameras={
    'Chase':[[-2.54+.11*Math.sin(.66*time),2.22,-10.46],[2.91,.98,-1.19],38.6],
    'Trackside':[[-10.51,5.03,-.229],[0,1.254,-.835],23.35,8.82],
    'Hooves':[[-2.434,.317,2.39],[-1.09,.516,.321],35],
    'Runner':[[-4.03,1.39,-1.75],[-.6,1.34,-2.55],51,1.96],
    'Race':[[-8.64,3.66,-2.14],[0,1.17,-.80],27.25,6.87],
    'Fall':[[-4.8,1.74,-2.95],[-.48,1.07-.47*THREE.MathUtils.smoothstep(time,.51,.99),-2.67],41.5,2.36],
    'Head-on':[[3.04+.34*Math.sin(.75*time),2.56,11.89],[3.2,1,.17],33.1],
    'Trophy':[[.91*Math.cos((time-raceTime)*.76),1.49,10.96-.416*(time-raceTime)],[0,1.21,0],trophyLens(time,false)]
  }
  const [eye,aim,fov,clip=.04]=cameras[name]
  frameView(camera,eye,aim,z,aspect,fov,prize?.04:clip,name==='Fall')
}

function strideCamera(camera,name,z,time,speed,team){
  if(camera.userData.reduceMotion)return
  const runout=THREE.MathUtils.smoothstep(finishLine-2.08-z,.01,9)
  const gain=runout*THREE.MathUtils.smoothstep(time,0,.57)*THREE.MathUtils.smoothstep(speed,3,13.5)
  camera.userData.rush=gain
  camera.userData.clock=time
  const phase=stridePhase(z+2.08,team)
  // Front hooves enter the water at .435 and .565 of the lead animal's stride.
  const beat=Math.cos(4*Math.PI*phase)*(.52+.48*Math.cos(2*Math.PI*(phase-.50)))
  const height=name==='Runner'?-.012*Math.cos(4*Math.PI*phase-.89):.007*beat
  camera.position.y+=height*gain
  if(name==='Race'||name==='Chase'||name==='Head-on'){
    camera.fov+=1.45*gain
    // The widened sprint lens can move the near edge below the flooded track.
    if(name==='Race' && camera.near>1){
      const span=Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)
      const bottom=new THREE.Vector3(0,-span,-1).applyQuaternion(camera.quaternion)
      camera.near=Math.min(camera.near,(camera.position.y-.11)/-bottom.y)
    }
    camera.updateProjectionMatrix()
  }
}

function approachFall(camera,from,state,z,elapsed){
  if(elapsed>=.51 || camera.userData.reduceMotion)return
  view(from,'Race',z,state.time,camera.aspect,false)
  strideCamera(from,'Race',z,state.time,state[state.team].speed,state.team)
  const follow=1-THREE.MathUtils.smoothstep(elapsed,0,.51)
  camera.position.lerp(from.position,follow)
  camera.quaternion.slerp(from.quaternion,follow)
  camera.near=THREE.MathUtils.lerp(camera.near,from.near,follow)
  camera.fov=THREE.MathUtils.lerp(camera.fov,from.fov,follow)
  camera.userData.focus=THREE.MathUtils.lerp(camera.userData.focus,from.userData.focus,follow)
  camera.userData.rush=from.userData.rush*follow
  camera.userData.clock=state.time+elapsed
  camera.updateProjectionMatrix()
}

function frameView(camera,eye,aim,z,aspect,fov,clip,bank=false) {
  camera.userData.rush=0
  // Leave room for both thumbs. A portrait tablet needs the same vertical
  // coverage as a phone, while a wide phone needs space below the hooves.
  const compact=camera.userData.compact
  const width=compact && aspect<1?Math.min(aspect,.566):aspect
  const span=Math.tan(THREE.MathUtils.degToRad(fov)/2)*Math.max(1,(bank?1.16:16/9)/width)
  const space=compact && !bank?THREE.MathUtils.smoothstep(aspect,1.13,1.76):0
  camera.position.set(eye[0],eye[1],z+eye[2])
  camera.userData.focus=Math.hypot(eye[0]-aim[0],eye[1]-aim[1],eye[2]-aim[2])
  camera.lookAt(aim[0],aim[1]-.16*space*span*camera.userData.focus,z+aim[2])
  camera.near=clip
  if(bank){
    // Even on a square screen the lower corners must clear the water at y=.071.
    const down=(eye[1]-aim[1])/camera.userData.focus
    camera.near=Math.min(clip,(eye[1]-.12)/(down+span*Math.sqrt(1-down*down)))
  }
  camera.aspect=aspect
  camera.fov=Math.min(104,THREE.MathUtils.radToDeg(2*Math.atan(span*(1+.137*space))))
  camera.updateProjectionMatrix()
}

function narrowOrbit(camera,z,u,aspect,lane) {
  // The start and finish share the same moving viewpoint. Sweep over the
  // lane so the near bank never stands between the camera and the runner.
  const [from,at,lens]=narrowShot('Race',0)
  const arc=Math.sin(u*Math.PI)
  const blend=(a,b)=>a+(b-a)*u
  const eye=[lane+blend(from[0],1.61)-2.14*arc,
    blend(from[1],1.127)+5.672*arc,blend(from[2],5.66)]
  const aim=[lane+at[0]*(1-u),at[1],blend(at[2],.734)]
  frameView(camera,eye,aim,z,aspect,blend(lens,32.45),.081)
}

// Follow from inside the line of lamps. The lateral shot already allows
// space under the hooves, so it can reverse directly into the countdown.
function bankOrbit(camera,z,u,aspect,lane,grid=false) {
  const blend=(a,b)=>a+(b-a)*u
  const angle=blend(-1.585,grid?0:.51)
  const radius=blend(5.7,grid?5.8:4.68)
  const focus=blend(-1,grid?.55:.87)
  const height=blend(3.35,grid?1.23:.95)+2.2*Math.sin(u*Math.PI)
  const eye=[lane+radius*Math.sin(angle),height,focus+radius*Math.cos(angle)]
  const aim=[lane,blend(.7,grid?1.1:1.04),focus]
  frameView(camera,eye,aim,z,aspect,blend(43.8,grid?33:41),blend(4.095,.081),true)
}

function lineup(camera,z,t,aspect,idle) {
  if(t===null) {
    const breath=Math.sin(idle*.48)
    frameView(camera,[3.2+.12*breath,1.61,10.8+.15*breath],[3.2,.84,0],z,aspect,36,.04)
    return
  }
  const u=THREE.MathUtils.smoothstep(t,0,countdownTime)
  const theta=1.725*u,radius=5.8+2.943*u,aim=.55-1.35*u
  if(aspect<1)return narrowOrbit(camera,z,1-u,aspect,0)
  if(camera.userData.compact || aspect<1.69)return bankOrbit(camera,z,1-u,aspect,0,true)
  const eye=[-radius*Math.sin(theta),1.23+2.43*u,aim+radius*Math.cos(theta)]
  frameView(camera,eye,[0,1.1+.07*u,aim],z,aspect,33-5.75*u,2+4.55*u)
}

function photoFinish(camera,z,t,aspect,won) {
  const u=THREE.MathUtils.smoothstep(t,0,finishHold)
  const lerp=(a,b)=>a+(b-a)*u
  const lane=won?0:6.4
  // Take off from the tracking view. A loss cuts to the far pair in the same direction.
  if(aspect<1)return narrowOrbit(camera,z,u,aspect,lane)
  if(camera.userData.compact || aspect<1.69)return bankOrbit(camera,z,u,aspect,lane)
  const angle=lerp(won?Math.atan2(-8.64,-1.34):-1.31,.51)
  const radius=lerp(won?Math.hypot(8.64,1.34):5.95,4.68)
  const focus=lerp(won?-.8:.42,.87)
  const eye=[lane+radius*Math.sin(angle),lerp(won?3.66:2.22,.95),focus+radius*Math.cos(angle)]
  const aim=[lane,lerp(won?1.17:1.04,1.04),focus]
  frameView(camera,eye,aim,z,aspect,lerp(won?27.25:36.8,41),lerp(won?6.87:1.63,1.63))
}

async function models(load,names,optimizer) {
  const assets={},seen=new Set()
  for(const name of names){
    const asset=await load(name+'.glb')
    if(optimizer)asset.scene.traverse(mesh=>lighterMesh(mesh,optimizer,seen))
    assets[name]=asset
  }
  return assets
}

function ceremony(award,quality,surfaces,load,optimizer){
  let dance,pending
  async function prepare(warm){
    const cast=await models(load,['Pavilion','Champion','BlueChampion','CrimsonDance','EmeraldDance'],optimizer)
    surfaces.apply(cast)
    const start=_prize(award,cast,quality)
    pavilionPlants(award,surfaces.soil)
    const heroes=[cast.Champion.scene,cast.BlueChampion.scene]
    award.add(...heroes)
    try{
      eveningLight(award)
      if(warm){
        const camera=new THREE.PerspectiveCamera(28,16/9,.04,668)
        camera.position.set(0,1.45,10.96)
        camera.layers.enable(1)
        camera.userData.compact=quality.compact
        await warm({scene:award,camera})
      }
    }finally{award.remove(...heroes)}
    dance=start
  }
  return {
    prepareStage(warm){
      if(warm!==undefined && typeof warm!=='function')throw TypeError('Invalid stage preparation')
      if(!pending)pending=prepare(warm).catch(error=>{pending=null;throw error})
      return pending
    },
    ready:()=>Boolean(dance),
    play:(time,team)=>dance(time,team)
  }
}

export async function createShow(load,quality={compact:false,shadow:2048,water:1280},streaming=false) {
  if(typeof load!=='function'||typeof streaming!=='boolean')throw TypeError('Missing model loader')
  // Compact web builds already contain reduced models. Desktop keeps both seating distances.
  const simplifier=(!streaming || !quality.compact) && typeof WebAssembly==='object' ?
    (await import('three/addons/libs/meshopt_simplifier.module.js')).MeshoptSimplifier:null
  if(simplifier)await simplifier.ready
  const optimizer=quality.compact?simplifier:null
  const assets=await models(load,['Landscape','Crowd','Red','Indigo'],optimizer)
  assets.spray=await load('Contacts.json')
  assets.seats=await load('Seats.json')
  const surfaces=await finishSurfaces(assets,load,quality.compact)
  assets.soil=surfaces.soil
  const race=new THREE.Scene(),award=new THREE.Scene()
  race.environment=award.environment=surfaces.environment
  race.environmentIntensity=.218
  award.environmentIntensity=.312
  race.environmentRotation.y=-1.18
  award.environmentRotation.y=-1.18
  const run=_track(race,assets,quality,quality.compact?null:simplifier)
  eveningLight(race,true,quality.compact)
  const prize=ceremony(award,quality,surfaces,load,optimizer)
  if(!streaming)await prize.prepareStage()
  const camera=new THREE.PerspectiveCamera(34,16/9,.025,668)
  camera.userData.compact=quality.compact
  camera.layers.enable(1)
  return views(camera,race,award,run,prize)
}

function views(camera,race,award,run,stage){
  const approach=camera.clone()
  return {
    prepareStage:stage.prepareStage,
    stageReady:stage.ready,
    start(state,t,aspect,idle=0) {
      if(!state?.red || !Number.isFinite(aspect+idle) || aspect<=0 || idle<0 ||
        (t!==null && (!Number.isFinite(t)||t<0||t>countdownTime)))throw RangeError('Start view range')
      const z=run.grid(t===null?'red':state.team,t??idle,t===null||state.online?3:state.round,t===null)
      lineup(camera,z,t,aspect,idle)
      run.cheer(t??idle,z,camera)
      return {scene:race,camera,angle:t===null?'Teams':'Countdown'}
    },
    game(state,after,aspect,requested='Auto'){
      if(!state?.red || !Number.isFinite(after+aspect+state.time) || after<0 || aspect<=0 ||
        !cameraNames.includes(requested))throw RangeError('Game view range')
      const prize=championshipWin(state) && after>=finishHold && stage.ready()
      const fall=!prize && (state.status==='disqualified'||state.opponentOut||state.bothOut)
      const finish=state.status==='won'||state.status==='lost'||state.status==='tie'
      if(finish && !prize && !fall){
        const t=Math.min(after,finishHold)
        const z=run.game(state,finishTravel(t))
        photoFinish(camera,z,t,aspect,state.status==='won')
        run.cheer(state.time+finishTravel(t),z,camera,t<=2.45)
        return {scene:race,camera,angle:'Finish'}
      }
      const elapsed=fall?Math.min(after,2.45):0
      const raceView=requested==='Auto'?'Race':requested
      const angle=prize?'Trophy':fall?'Fall':raceView
      const z=prize?0:run.game(state,elapsed)
      const t=prize?raceTime+Math.min(6,after-finishHold):state.time+elapsed
      if(prize)stage.play(after-finishHold,state.team)
      view(camera,angle,z,fall?elapsed:t,aspect,prize)
      if(fall && requested==='Auto' && !state.opponentOut)approachFall(camera,approach,state,z,elapsed)
      if(fall && state.opponentOut)camera.position.x+=6.4
      if(!prize && state.status==='racing')strideCamera(camera,angle,z,t,state[state.team].speed,state.team)
      if(!prize)run.cheer(state.time+elapsed,z,camera)
      return {scene:prize?award:race,camera,angle}
    },
    update(t,aspect,requested='Auto'){
      if(!Number.isFinite(t+aspect)||t<0||t>length||aspect<=0||!cameraNames.includes(requested))throw RangeError('Preview range')
      if(!stage.ready())t=Math.min(t,raceTime-.001)
      const prize=t>=raceTime
      const angle=prize?'Trophy':requested==='Auto'?director(t/raceTime):requested
      const z=prize?0:run.preview(t)
      if(prize)stage.play(t-raceTime,'red')
      view(camera,angle,z,t,aspect,prize)
      if(!prize)strideCamera(camera,angle,z,t,(finishLine+6)/(raceTime-1.1)*THREE.MathUtils.smoothstep(t,.55,1.65),'red')
      if(!prize)run.cheer(t,z,camera)
      return {scene:prize?award:race,camera,angle}
    }
  }
}
