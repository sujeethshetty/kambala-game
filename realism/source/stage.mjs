import {Bone,Quaternion,QuaternionLinearInterpolant,Skeleton,Vector3} from 'three'
import {costumeFinish,canopy} from './stage-craft.mjs'

// Sample the dancers’ own 24 fps motion. A damped spring per pleat follows
// changing direction and the landing, even when a replay seeks backwards.
function motion(clip) {
  const track=key=>clip.tracks.find(t=>t.name===key)
  const hips=track('Hips.position'),turn=track('Hips.quaternion'),head=track('Head.quaternion')
  if(hips?.times.length!==145||turn?.times.length!==145||head?.times.length!==145||clip.duration!==6)throw Error('Unexpected dance keys')
  const q=new Quaternion(),next=new Quaternion()
  const p=hips.values
  const acceleration=i=>Math.max(-1,Math.min(1,(p[i-3]-2*p[i]+p[i+3])*52))
  return Array.from(hips.times,(_,i)=>{
    if(i===0 || i===144)return {lift:0,sway:0,spin:0,nod:0}
    // Vertical acceleration drives the hem. Take the short arc through the spin.
    const lift=-acceleration(3*i+1)
    q.fromArray(turn.values,4*(i-1)).invert().multiply(next.fromArray(turn.values,4*(i+1)))
    const spin=q.y*Math.sign(q.w)*4
    const nod=(head.values[4*i+5]-head.values[4*i-3])*12
    return {lift,sway:-acceleration(3*i),spin,nod}
  })
}

function spring() {
  let speed=0,angle=0
  return (target,frequency)=>{
    const rate=frequency/24
    speed=(speed+rate*(target-angle))/(1+rate*1.02)
    angle+=rate*speed
    return angle
  }
}

function swing(keys,bone,track=null,sector=0) {
  const axis=sector*Math.PI/6
  const radius=new Vector3(-Math.cos(axis),0,Math.sin(axis))
  const up=new Vector3(0,1,0),roll=new Vector3(0,0,1),back=new Vector3(-1,0,0)
  const a=new Quaternion(),b=new Quaternion(),rest=new Quaternion()
  const bend=spring(),twist=spring()
  const frames=new Float32Array(4*keys.length)
  for(const [i,{lift,sway,spin,nod}] of keys.entries()){
    if(bone.name==='Train'){
      a.setFromAxisAngle(roll,twist(.077*sway-.157*spin,12))
      b.setFromAxisAngle(up,bend(-.24*spin+.064*lift,9))
    }else if(bone.name==='Garland swing'){
      a.setFromAxisAngle(roll,twist(.08*sway-.116*spin,11))
      b.setFromAxisAngle(back,bend(.048*lift+.073*spin*spin,14))
    }else if(!track){
      const side=bone.name==='Left pendant'?-1:1
      a.setFromAxisAngle(roll,twist(.184*sway-.2*spin-.38*nod+side*.235*spin*spin,16))
      b.setFromAxisAngle(back,bend(.074*lift+.142*spin*spin,15))
    }else{
      const force=.116*lift+.098*sway*Math.sin(axis)+.103*spin*spin
      a.setFromAxisAngle(radius,bend(force,15+2*Math.cos(axis*3)))
      b.setFromAxisAngle(up,twist(-.212*spin+.133*sway*Math.cos(axis),12))
    }
    if(track)rest.fromArray(track.values,4*i)
    b.multiply(a).multiply(rest).normalize().toArray(frames,4*i)
  }
  const sampler=new QuaternionLinearInterpolant(track?.times??Float32Array.from(keys,(_,i)=>i/24),frames,4)
  return t=>bone.quaternion.fromArray(sampler.evaluate(t))
}

function garland(root) {
  const wool=root.getObjectsByProperty('isSkinnedMesh',true).find(o=>o.material.name==='Wool')
  if(!wool)throw Error('Missing wool garlands')
  const {bones,boneInverses}=wool.skeleton
  const chest=bones.findIndex(b=>b.name==='Chest')
  if(chest<0)throw Error('Missing garland anchor')
  // Preserve the head weights. Reparent the lower part of the wool loops
  // to a pivot at the collar in this mesh’s bind pose.
  const pivot=new Bone()
  pivot.name='Garland swing'
  const inverse=boneInverses[chest].clone().invert()
  pivot.position.set(0,1.45,.144).applyMatrix4(boneInverses[chest])
  bones[chest].add(pivot)
  pivot.updateMatrix()
  inverse.multiply(pivot.matrix).invert()
  const ids=wool.geometry.attributes.skinIndex.array
  for(let i=0;i<ids.length;i++)if(ids[i]===chest)ids[i]=bones.length
  wool.skeleton=new Skeleton([...bones,pivot],[...boneInverses,inverse])
  return pivot
}

// When the cup stays raised, continue the dancers' final salute from their
// last keyed pose. Only the upper body and the hanging fabric move.
function salute(root,clip,side){
  const joints=['Chest','Head','UpperL','UpperR'].map(name=>{
    const bone=root.getObjectByName(name)
    const track=clip.tracks.find(t=>t.name===name+'.quaternion')
    if(!bone || !track)throw Error('Missing salute joint '+name)
    return {bone,rest:new Quaternion().fromArray(track.values,track.values.length-4)}
  })
  return seconds=>{
    const t=seconds*2.68
    const gain=Math.min(1,seconds*2)
    const tilt=gain*side*Math.sin(t)
    const breathe=gain*Math.sin(t*.73)
    const angles=[.022*tilt,-.043*tilt,.066*breathe,.057*tilt]
    for(const [i,{bone,rest}] of joints.entries()){
      bone.quaternion.copy(rest)
      bone.rotateZ(angles[i])
    }
  }
}

function dancer(asset,red) {
  const root=asset.scene,clip=asset.animations[0]
  const keys=motion(clip)
  const bind=(name,index)=>{
    const bone=root.getObjectByName(name)
    const track=clip.tracks.find(t=>t.name===name+'.quaternion')
    if(!bone||track?.values.length!==4*keys.length)throw Error('Missing costume joint '+name)
    return swing(keys,bone,track,index)
  }
  const parts=Array.from({length:12},(_,i)=>bind('Pleat'+i,i))
  parts.push(bind('Train',0),swing(keys,garland(root)))
  for(const drop of costumeFinish(root,red))parts.push(swing(keys,drop))
  const gesture=salute(root,clip,red?1:-1)
  const pleats=Array.from({length:12},(_,i)=>root.getObjectByName('Pleat'+i))
  const train=root.getObjectByName('Train'),loop=root.getObjectByName('Garland swing')
  const pendants=['Left pendant','Right pendant'].map(name=>root.getObjectByName(name))
  return (t,hold)=>{
    parts.forEach(apply=>apply(t))
    if(t>=5.999)gesture(hold)
    if(hold<=0)return
    const clock=hold*2.68+(red?0:1.2)
    const gain=Math.min(1,hold*2)
    for(let i=0;i<12;i++){
      const axis=i*Math.PI/6
      const hem=pleats[i]
      const flutter=.045*gain*Math.sin(clock-.47+axis)*Math.cos(clock*.25+axis)
      hem.rotateX(-flutter*Math.cos(axis))
      hem.rotateZ(flutter*Math.sin(axis))
    }
    train.rotateY(.071*gain*Math.sin(clock-.48))
    loop.rotateZ(.047*gain*Math.sin(clock-.67))
    for(const drop of pendants)drop.rotateZ(.092*gain*Math.sin(clock-.31))
  }
}

export function stageDetails(scene,crimson,emerald,compact=false) {
  if(!scene?.isScene||typeof compact!=='boolean')throw TypeError('Invalid stage settings')
  if(![crimson,emerald].every(a=>a?.scene?.isObject3D&&a.animations?.[0]))throw Error('Expected two dancers')
  const red=dancer(crimson,true),green=dancer(emerald,false)
  canopy(scene,compact)
  return (time,hold=0)=>{
    if(!Number.isFinite(time+hold)||time<0||time>6||hold<0)throw RangeError('Unexpected dance time')
    red(time,hold)
    green(time,hold)
  }
}
