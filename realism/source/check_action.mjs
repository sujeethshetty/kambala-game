import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Vector3} from 'three'
import {teamRig} from './show.mjs'
import {hitDelay,recovery} from './heat.mjs'

function at(bone) {
  assert.ok(bone)
  return bone.getWorldPosition(new Vector3())
}

function sample(team,t,travel) {
  team.place(travel,1,t)
  const root=team.root
  root.updateMatrixWorld(true)
  const rig=root.getObjectByName(team.prefix+'_runner')
  const wrist=at(rig.getObjectByName('PalmL'))
  const knob=at(rig.getObjectByName('Cane'))
  const last=rig.getObjectByName('Cane4')
  const tip=last.localToWorld(new Vector3(0,.222,0))
  const first=at(rig.getObjectByName('Cane1')).sub(knob).normalize()
  const end=tip.clone().sub(at(last)).normalize()
  const elbow=at(rig.getObjectByName('ForeL'))
  const atWrist=wrist.clone().sub(elbow).angleTo(knob.clone().sub(wrist))
  return {wrist,knob,tip,elbow,atWrist,bend:first.angleTo(end)}
}

function surface(actor,front,side) {
  let mesh
  actor.traverse(part=>{
    if(!part.isSkinnedMesh)return
    if(!mesh||part.geometry.attributes.position.count>mesh.geometry.attributes.position.count)mesh=part
  })
  const origin=at(actor),p=new Vector3()
  const indices=[]
  for(let k=0;k<mesh.geometry.attributes.position.count;k++) {
    mesh.localToWorld(mesh.getVertexPosition(k,p)).sub(origin)
    if(side*p.x<(front?.412:.388) || Math.abs(p.y-.895)>.082)continue
    if(Math.abs(p.z-(front?.60:-.705))<.159)indices.push(k)
  }
  assert.ok(indices.length>12,'Missing shoulder or haunch')
  const bone=mesh.skeleton.bones.find(b=>b.name.startsWith(front?'Barrel':'Rump'))
  const rest=bone.matrixWorld.clone()
  const values=[]
  return {
    measure(){
      const toRest=rest.clone().multiply(bone.matrixWorld.clone().invert()).multiply(mesh.matrixWorld)
      let total=0
      for(const k of indices)total+=mesh.getVertexPosition(k,p).applyMatrix4(toRest).z
      values.push(total/indices.length)
    },
    span(){return Math.max(...values)-Math.min(...values)}
  }
}

function gait(team) {
  team.place(0,0)
  team.root.updateMatrixWorld(true)
  const zones=[]
  for(const key of ['lead','mate']){
    const actor=team.root.getObjectByName(team.prefix+'_'+key)
    for(const side of [-1,1])zones.push(surface(actor,true,side),surface(actor,false,side))
  }
  for(let frame=0;frame<40;frame++){
    team.place(4.21*frame/40,1,-1,-1,0,frame/24)
    team.root.updateMatrixWorld(true)
    zones.forEach(zone=>zone.measure())
  }
  const spans=zones.map(zone=>zone.span())
  assert.ok(spans.every(m=>m>.12 && m<.46),'Upper-leg skin stuck or stretched')
  console.log(team.prefix,'shoulder and thigh sweep (cm)',spans.map(v=>Math.round(100*v)))
}

function joints(team) {
  const rig=team.root.getObjectByName(team.prefix+'_runner')
  const pairs=[['DeltoidL','BicepL'],['ElbowL','ForeL'],['DeltoidR','BicepR'],['ElbowR','ForeR']]
  team.place(0,0)
  const arms=pairs.map(([joint,bone])=>{
    const support=rig.getObjectByName(joint),driver=rig.getObjectByName(bone)
    assert.ok(support?.isBone && support.parent===driver.parent,'Missing volume support at '+joint)
    return {support,driver,rest:driver.quaternion.clone(),last:support.quaternion.clone()}
  })
  for(let i=0;i<=64;i++){
    team.place(13.44,1,i/100)
    for(const {support,driver,rest,last} of arms){
      assert.ok(at(support).distanceTo(at(driver))<.002,'Offset muscle attachment')
      const arc=rest.angleTo(driver.quaternion)
      assert.ok(Math.abs(rest.angleTo(support.quaternion)-arc*.5)<.016,'Incorrect joint rotation')
      if(i>0)assert.ok(last.angleTo(support.quaternion)<.72,'Muscle flipped during a stroke')
      last.copy(support.quaternion)
    }
  }
}

function stroke(asset,index) {
  const team=teamRig(asset,index)
  gait(team)
  joints(team)
  team.place(0,0)
  const palm=team.runner.getObjectByName('PalmL')
  const knob=team.runner.getObjectByName('Cane')
  const handle=at(palm).distanceTo(at(knob))
  assert.ok(handle>.078 && handle<.115,'Invalid measured grip')
  const arc=team.root.getObjectByName('Cane motion')
  assert.ok(arc,'Fast shaft needs a readable swept arc')
  const snap=sample(team,.3,13.44)
  assert.ok(arc.visible)
  const attr=arc.geometry.getAttribute('position')
  const point=i=>arc.localToWorld(new Vector3().fromBufferAttribute(attr,i))
  assert.ok(point(attr.count-1).distanceTo(snap.tip)<.001,'Blur separated from tip')
  assert.ok(point(5).distanceTo(snap.tip)>.16 && point(5).distanceTo(snap.tip)<.65,'Unexpected shutter length')
  const path=Array.from({length:65},(_,i)=>sample(team,i/100,13.44))
  assert.ok(!arc.visible,'Blur should end when carried')
  const hit=path[Math.round(hitDelay*100)]
  const rise=Math.max(...path.map(p=>p.knob.y))
  const wind=Math.min(...path.map(p=>p.knob.z))
  const peak=path.findIndex(p=>p.knob.y===rise)
  const speed=path.slice(1).map((p,i)=>p.tip.distanceTo(path[i].tip)*100)
  assert.ok(rise>1.53 && rise-hit.knob.y>.25,'High wind-up missing')
  assert.ok(hit.knob.z-wind>.51,'Short forward swing')
  assert.ok(hit.tip.z-team.z> -1.18 && hit.tip.y>.65 && hit.tip.y<1.48,'Tip falls short')
  assert.ok(peak<26 && peak>7)
  assert.ok(path[21].elbow.z>path[21].knob.z+.09,'Elbow should lead the stroke')
  assert.ok(path[32].knob.y>path[38].knob.y+.15,'Missing follow-through')
  assert.ok(Math.max(...path.map(p=>p.atWrist))<1.2,'Overextended wrist')
  for(let step=0;step<20;step++) {
    const p=sample(team,hitDelay,4.21*step/20)
    assert.ok(Math.abs(p.tip.z-team.z+1.088)<.115 && p.tip.y>.75 && p.tip.y<1.29,'Missed haunch')
    assert.ok(sample(team,recovery,team.distance).knob.y<1.21,'Missing passive carry')
    assert.ok(sample(team,hitDelay,team.distance).tip.distanceTo(p.tip)<1e-5,'Accumulated joint transforms')
  }
  assert.ok(Math.max(...path.map(p=>p.bend))>.37,'Shaft does not load')
  assert.ok(Math.max(...speed.slice(24,34))>Math.max(...speed.slice(0,14))*1.55,'Missing wrist snap')
  assert.ok(path[0].tip.distanceTo(path[64].tip)<.001 && recovery===.64,'Recovery discontinuity')
  for(const p of path) {
    assert.ok(Math.abs(p.knob.distanceTo(p.wrist)-handle)<.002,'Grip drift')
    assert.ok(p.tip.y>.12,'Cane passes through ground')
  }
  fall(team)
  console.log(team.prefix,'peak hand',rise,'tip at snap',hit.tip.toArray(),'tip speed',Math.max(...speed))
}

function fall(team) {
  const rig=team.root.getObjectByName(team.prefix+'_runner')
  const hoof=team.root.getObjectByName(team.prefix+'_lead').getObjectByName('RearR')
  const rope=team.root.getObjectByName(team.prefix+'_yoke').getObjectByName('Lead8')
  const bone=key=>at(rig.getObjectByName(key))
  for(let i=0;i<=60;i++) {
    const t=i/100
    team.place(23+4*t,1,hitDelay+t,t)
    const heel=hoof.localToWorld(new Vector3(0,.18,0))
    assert.ok(heel.y>-.002,'Kick goes into the ground')
  }
  for(const x of [19,20,21,22,23]) {
    team.place(x,1)
    const runningHead=bone('Head_2')
    team.place(x,1,hitDelay+.3,.3)
    const impact=hoof.localToWorld(new Vector3(0,.18,0))
    const chest=bone('Chest')
    assert.ok(chest.distanceTo(impact)<.32 && impact.y>.7,'Kick never reaches runner')
    assert.ok(bone('Loop').distanceTo(at(rope))<.01,'Lead detached early')
    team.place(x+.6,1,hitDelay+.45,.45)
    assert.ok(bone('Head_2').z<bone('Chest').z-.09,'Torso needs to recoil before the hips')
    team.place(x+3,1,hitDelay+1.05,1.05)
    assert.ok(bone('Hips').y<.28 && bone('Head_2').y<.46,'Runner still upright')
    assert.ok(bone('Head_2').z<bone('Hips').z-.48,'Missing backward fall')
    assert.ok(bone('Loop').distanceTo(at(rope))>1.5 && at(rope).y<.16,'Lead still attached')
    const coil=rig.getObjectByName('Loop').localToWorld(new Vector3(0,.4,0))
    assert.ok(coil.y>-.02 && coil.y<.45,'Loose rope clipping through mud')
    assert.ok(bone('PalmL').y>0 && bone('PalmL').y<.41,'Floating wrist')
    const landed=bone('Head_2').y
    team.place(x+6,1,hitDelay+1.8,1.8)
    assert.ok(bone('Head_2').y-landed>.063,'No recovery after landing')
    team.place(x,1)
    assert.ok(bone('Head_2').distanceTo(runningHead)<.001,'Fall changed the running posture')
    assert.ok(bone('Loop').distanceTo(at(rope))<.01,'Broken grip after restart')
  }
  team.place(0,0)
  assert.ok(bone('Head_2').y>1.49,'Runner still crouching on the starting line')
}

for (const [i,name] of ['Red','Indigo'].entries()) {
  const dir=process.argv[2]||'realism/assets'
  const bytes=await readFile(dir+'/'+name+'.glb')
  const asset=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
  stroke(asset,i)
}
