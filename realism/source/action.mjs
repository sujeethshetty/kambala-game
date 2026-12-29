import {BufferGeometry,DoubleSide,Float32BufferAttribute,Mesh,MeshBasicMaterial,Quaternion,Vector3,MathUtils} from 'three'
import {recovery} from './heat.mjs'
import {braceRunner} from './drag.mjs'

// Time, upper arm and forearm directions, wrist pitch, aim, torso turn and lean.
// The elbow travels forward while the hand and rattan are still coming back.
function keys() {
  return [
    [0,   -.35,-.88,-.2,  -.26,-.20, .95,   47,   0,    0,    0],
    [.085,-.59,-.40,-.71, -.21, .68, .71,   10, .12, -.18,-.056],
    [.155,-.66, .34,-.59, -.12, .96, .19,  -70, .19, -.31,-.087],
    [.205,-.87, .47, .17,  .21, .89,-.40,  -90, .14, -.22,-.078],
    [.245,-.54, .50, .76,  .20, .90,-.40,  -58, .08, -.04,-.025],
    [.278,-.28, .19, .94, -.06, .68, .72,    4, .03,  .15, .038],
    [.293,-.21, .09, .97, -.08, .30, .95,   44, .10,  .23, .083],
    [.315,-.19,-.09, .98, -.06,-.44, .90,   92, .18,  .21,  .107],
    [.334,-.24,-.27, .93, -.03,-.54, .85,  109, .23,  .23, .124],
    [.38, -.34,-.54, .81, -.12,-.74, .68,  117, .26,  .21,  .108],
    [.41, -.39,-.71, .61, -.23,-.66, .74,   96, .16,  .18,  .09],
    [.48, -.44,-.82, .38, -.34,-.24, .92,   68,-.04,  .05,  .03],
    [.56, -.40,-.88,-.18, -.29,-.11, .95,   39,-.07, -.06,-.023],
    [recovery,-.35,-.88,-.2,-.26,-.2, .95,  47,   0,    0,    0]
  ]
}

function slope(a,b,c,j) {
  if((c[j]-b[j])*(b[j]-a[j])<=0)return 0
  return (c[j]-a[j])/(c[0]-a[0])
}

function sample(path,t) {
  const i=Math.max(1,path.findIndex(row=>row[0]>=t))
  const a=path[Math.max(0,i-2)],b=path[i-1],c=path[i],d=path[Math.min(path.length-1,i+1)]
  const span=c[0]-b[0]
  const u=MathUtils.clamp((t-b[0])/span,0,1)
  return j=>b[j]+(c[j]-b[j])*u*u*(3-2*u)+span*u*(1-u)*((1-u)*slope(a,b,c,j)-u*slope(b,c,d,j))
}

function rotation(x,y=0) {
  const q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),y)
  return q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),x))
}

function orient(bone,world,amount) {
  const parent=bone.parent.getWorldQuaternion(new Quaternion())
  bone.quaternion.slerp(parent.invert().multiply(world),amount)
}

function aim(bone,rest,direction,amount) {
  const from=new Vector3(0,1,0).applyQuaternion(rest)
  const turn=new Quaternion().setFromUnitVectors(from,direction.normalize())
  orient(bone,turn.multiply(rest),amount)
}

function turn(bone,q,amount) {
  orient(bone,q.multiply(bone.getWorldQuaternion(new Quaternion())),amount)
}

function strike(actor,path,age) {
  const {bones,rest}=actor
  const strength=MathUtils.smoothstep(age,0,.084)*(1-MathUtils.smoothstep(age,.465,recovery))
  const v=sample(path,age)
  turn(bones.Chest,rotation(v(10),v(9)),strength)
  turn(bones.Head_2,rotation(-.55*v(10),-.79*v(9)),strength)
  aim(bones.BicepL,rest.BicepL,new Vector3(v(1),v(2),v(3)),strength)
  aim(bones.ForeL,rest.ForeL,new Vector3(v(4),v(5),v(6)),strength)
  const pitch=MathUtils.degToRad(v(7))
  // Let the shaft roll in the grip as the fingers tighten at the end of the cast.
  const roll=.255*MathUtils.smoothstep(age,.275,.312)*(1-MathUtils.smoothstep(age,.4,.47))
  orient(bones.PalmL,rotation(pitch-.614-roll,v(8)).multiply(rest.PalmL),strength)
  orient(bones.Cane,rotation(pitch-.614,v(8)).multiply(rest.Cane),strength)
  let previous=pitch
  for(let i=1;i<=4;i++) {
    const delay=.0037*i
    const delayed=MathUtils.degToRad(sample(path,age-delay)(7))
    turn(bones['Cane'+i],rotation(MathUtils.clamp(delayed-previous,-.18,.18)),strength)
    previous=delayed
  }
}

function joints(rig) {
  const bones={},rest={},bind={}
  rig.traverse(node=>{
    if(!node.isBone)return
    bones[node.name]=node
    bind[node.name]={p:node.position.clone(),q:node.quaternion.clone()}
    rest[node.name]=node.getWorldQuaternion(new Quaternion())
  })
  return {bones,rest,bind}
}

function supportArms({bones,bind}) {
  for(const side of ['L','R']){
    const upper='Bicep'+side,lower='Fore'+side
    bones['Deltoid'+side].quaternion.slerpQuaternions(bind[upper].q,bones[upper].quaternion,.5)
    bones['Elbow'+side].quaternion.slerpQuaternions(bind[lower].q,bones[lower].quaternion,.5)
  }
}

function neutral(actor,strength) {
  for(const [key,bone] of Object.entries(actor.bones)) {
    bone.position.lerp(actor.bind[key].p,strength)
    bone.quaternion.slerp(actor.bind[key].q,strength)
  }
}

function kick(actor,t) {
  if(t>.62)return
  const {rest,bones,bind}=actor
  const load=MathUtils.smoothstep(t,.026,.164)*(1-MathUtils.smoothstep(t,.34,.62))
  const extend=MathUtils.smoothstep(t,.162,.30)*(1-MathUtils.smoothstep(t,.32,.49))
  turn(bones.Rump,rotation(.18,.05),load)
  turn(bones.Tail,rotation(.55,-.47),load)
  const leg=[
    ['RearRUpper',-.83,.56,-.872,-.489],
    ['RearRShin',-.55,-.83,.597,-.802],
    ['RearRMuscle',-.97,-.192,-.203,-.979],
    ['RearRLower',-.384,.924,-.373,-.928],
    ['RearR',-.918,.396,-.392,-.92]
  ]
  for(const [key,y,z,ey,ez] of leg) {
    bones[key].position.lerp(bind[key].p,load)
    const axis=new Vector3(0,y,z).lerp(new Vector3(0,ey,ez),extend)
    aim(bones[key],rest[key],axis,load)
  }
  const ankle=bones.RearR.getWorldPosition(new Vector3())
  const gap=.165+.076*Math.min(1,load*2)-ankle.y
  if(gap<=0 || !load)return
  const up=new Vector3(0,gap,0).applyQuaternion(bones.Rump.getWorldQuaternion(new Quaternion()).invert())
  bones.RearRUpper.position.add(up)
}

// Relative to the moving team. The body slides to a stop in the flooded lane.
export function fallOffset(t) {
  if(!Number.isFinite(t)||t<0)throw RangeError('Invalid kick time')
  const u=Math.max(0,t-.3),slide=Math.min(1,u/.88)
  return .944*MathUtils.smoothstep(t,.039,.3)+.94*slide*(2-slide)-4*u
}

function throwArms(actor,t) {
  const {bones,rest}=actor
  const land=MathUtils.smoothstep(t,.60,.95)
  const spread=MathUtils.smoothstep(t,.05,.236)
  const flail=MathUtils.smoothstep(t,.305,.53)
  const lift=flail*(1-land)
  const left=new Vector3(-.9,-.36+.85*lift+.34*land,.32-.46*land)
  const right=new Vector3(.91,.63*lift-.06*land,.5-.4*land)
  aim(bones.BicepL,rest.BicepL,left,spread)
  aim(bones.ForeL,rest.ForeL,new Vector3(-.68,.5*lift,.74-.28*land),spread)
  aim(bones.PalmL,rest.PalmL,new Vector3(-.89,.1*lift,.46),spread)
  aim(bones.Cane,rest.Cane,new Vector3(-.78+.94*flail,.64*lift+.025,.81),spread)
  aim(bones.BicepR,rest.BicepR,right,flail)
  aim(bones.ForeR,rest.ForeR,new Vector3(.69,.85*lift,.59),flail)
  aim(bones.PalmR,rest.PalmR,right,flail)
  aim(bones.Loop,rest.Loop,new Vector3(.32,-.76*(1-land),-.86),flail)
}

function fall(runner,rider,t) {
  const {bones}=rider
  const u=Math.max(0,t-.3)
  const release=MathUtils.smoothstep(u,0,.182)
  const landed=MathUtils.smoothstep(u,.41,.76)
  neutral(rider,release)
  runner.position.z+=fallOffset(t)
  const flight=.853+1.84*u-4.9*u*u
  const bounce=.193+.059*Math.sin(Math.PI*Math.min(1,(u-.6)/.159))
  bones.Hips.position.y=MathUtils.lerp(bones.Hips.position.y,u<.6?flight:bounce,release)
  const roll=MathUtils.smoothstep(u,0,.63)
  turn(bones.Hips,rotation(-1.602*roll,.097*roll),1)
  const jolt=MathUtils.smoothstep(u,0,.13)*(1-MathUtils.smoothstep(u,.17,.44))
  const recover=MathUtils.smoothstep(t,1.11,1.67)
  turn(bones.Chest,rotation(-.38*jolt+.224*recover,.07*jolt),1)
  turn(bones.ThighL,rotation(-.71+.38*landed+.14*recover),release)
  turn(bones.ShinL,rotation(.89-.64*landed-.28*recover),release)
  turn(bones.ThighR,rotation(-.21+.41*landed),release)
  turn(bones.ShinR,rotation(.63-.19*landed),release)
  turn(bones.Head_2,rotation(.16*landed+.31*recover,.45*roll-.22*recover),release)
  throwArms(rider,t)
}

// Sample eight milliseconds of the actual shaft trajectory, including the flexing tip.
function shutter(runner,bones) {
  const joints=[bones.Cane,bones.Cane1,bones.Cane2,bones.Cane3,bones.Cane4,bones.Cane4]
  const geometry=new BufferGeometry(),faces=[],tint=[]
  const positions=new Float32BufferAttribute(new Float32Array(18*3),3)
  for(let i=0;i<18;i++) {
    const along=i%6
    tint.push(1,1,1,Math.floor(i/6)*along/10)
    if(i<12 && along<5)faces.push(i,i+1,i+6,i+1,i+7,i+6)
  }
  geometry.setAttribute('position',positions)
  geometry.setAttribute('color',new Float32BufferAttribute(tint,4))
  geometry.setIndex(faces)
  const material=new MeshBasicMaterial({color:0xffca85,vertexColors:true,side:DoubleSide,
    transparent:true,depthWrite:false,forceSinglePass:true})
  const strip=new Mesh(geometry,material)
  strip.name='Cane motion'
  strip.frustumCulled=strip.visible=false
  runner.add(strip)
  const point=new Vector3()
  return {
    expose(age) {
      material.opacity=.115*MathUtils.smoothstep(age,.21,.278)*(1-MathUtils.smoothstep(age,.318,.378))
      strip.visible=material.opacity>0
      return strip.visible
    },
    sample(row) {
      joints.forEach((joint,i)=>{
        point.set(0,i===5?.222:0,0)
        runner.worldToLocal(joint.localToWorld(point))
        positions.setXYZ(row*6+i,point.x,point.y,point.z)
      })
      positions.needsUpdate=true
    }
  }
}

export function createAction(runner,yoke,lead,mate) {
  if(!runner || !yoke || !lead || !mate)throw new Error('Incomplete race team')
  const rider=joints(runner),animal=joints(lead)
  if(!rider.bones.Cane4 || !rider.bones.Head_2)throw new Error('Missing cane or head')
  const path=keys()
  const blur=shutter(runner,rider.bones)
  const brace=braceRunner(rider.bones)
  const nodes=[rider,animal,joints(mate),joints(yoke)].flatMap(actor=>Object.values(actor.bones))
  const saved=nodes.map(b=>({b,p:b.position.clone(),q:b.quaternion.clone()}))
  return {
    restore(){
      for(const {b,p,q} of saved) {
        b.position.copy(p)
        b.quaternion.copy(q)
      }
    },
    pose(age,t,load=null){
      for(const {b,p,q} of saved) {
        p.copy(b.position)
        q.copy(b.quaternion)
      }
      const active=blur.expose(t<0?age:-1)
      for(let row=0;active && row<2;row++) {
        brace(load)
        strike(rider,path,age-.004*(2-row))
        blur.sample(row)
        this.restore()
      }
      brace(load)
      if(age>0 && age<recovery)strike(rider,path,age)
      if(active)blur.sample(2)
      if(t>=0){
        kick(animal,t)
        fall(runner,rider,t)
      }
      supportArms(rider)
    }
  }
}
