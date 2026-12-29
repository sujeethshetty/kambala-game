import {MathUtils,Quaternion,Vector3} from 'three'
import {paceScale,topSpeed} from './heat.mjs'

export function clayResistance(distance){
  if(!Number.isFinite(distance))throw RangeError('Missing track position')
  return .5+.32*Math.sin(.67*distance+1.1)+.18*Math.sin(1.51*distance-.62)
}

// Integrate the runner's lag in metres relative to the yoke. A short fixed
// history at the current pace gives the same pose on a seek, freeze or replay.
export function runnerLoad(team,age){
  const {distance,phase,speed,strength,fall}=team??{}
  if(!Number.isFinite(distance+phase+speed+strength+fall+age)||speed<0)throw RangeError('Invalid mud load')
  const smooth=MathUtils.smoothstep
  if(!strength || !speed || fall>=.2)return null
  let lag=0,velocity=0,tension=0
  const pace=Math.min(speed,topSpeed)
  for(let i=95;i>=0;i--){
    const step=i*pace/120
    if(step>distance)continue
    const u=(phase-step/4.21)%.5
    const planted=smooth(u,0,.052)*(1-smooth(u,.137,.224))
    const push=smooth(u,.142,.221)*(1-smooth(u,.23,.33))
    const bed=clayResistance(distance-step-u*4.21-2.53)
    // Accelerations per unit mass. The line can pull but never push.
    const drag=((pace-velocity)/paceScale)**2*((.21+.58*bed)*planted-.09*push)
    tension=Math.max(0,105*(lag-.105)+6*velocity)
    velocity+=(drag-tension-54*lag-8*velocity)/120
    lag+=velocity/120
  }
  const weight=strength*smooth(distance,0,2)*(1-smooth(fall,0,.2))
  const stroke=smooth(age,.05,.27)*(1-smooth(age,.36,.61))
  // The runner rises into the strike. Hold that brace across the instant
  // speed change, then let the new pace take up the line.
  const back=weight*MathUtils.lerp(MathUtils.clamp(lag,0,.30),.046,stroke)
  const grip=.66*smooth(lag,.08,.206)+.34*smooth(tension,1,18)
  const pull=weight*MathUtils.lerp(grip,.91,stroke)
  const brace=weight*MathUtils.lerp(smooth(tension,0,24),.16,stroke)
  return {phase,back,pull,weight,drop:.37*back+.022*brace,pitch:1.32*back+.074*brace}
}

// Solve each two-link chain in the parent's coordinates. Preserve the captured
// bend plane, bone lengths and end orientation, including the planted sole.
function chain(upper,lower,end){
  const a=new Vector3(),b=new Vector3(),reach=new Vector3(),pole=new Vector3()
  const next=new Vector3(),knee=new Vector3()
  const oldLower=new Quaternion(),oldEnd=new Quaternion(),turn=new Quaternion()
  return (target,blend=0)=>{
    oldLower.multiplyQuaternions(upper.quaternion,lower.quaternion)
    oldEnd.multiplyQuaternions(oldLower,end.quaternion)
    a.copy(lower.position).applyQuaternion(upper.quaternion)
    b.copy(end.position).applyQuaternion(oldLower)
    reach.addVectors(a,b)
    next.copy(target)
    if(blend)next.lerp(reach,1-blend)
    else next.add(reach)
    const l=a.length(),r=b.length()
    const d=MathUtils.clamp(next.length(),Math.abs(l-r)+.001,l+r-.001)
    next.normalize()
    reach.normalize()
    pole.copy(a).addScaledVector(reach,-a.dot(reach)).normalize()
    pole.applyQuaternion(turn.setFromUnitVectors(reach,next))
    const along=(d*d+l*l-r*r)/(2*d)
    knee.copy(next).multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,l*l-along*along)))
    next.multiplyScalar(d).sub(knee)
    upper.quaternion.premultiply(turn.setFromUnitVectors(a.normalize(),knee.normalize()))
    oldLower.premultiply(turn.setFromUnitVectors(b.normalize(),next.normalize()))
    lower.quaternion.copy(upper.quaternion).invert().multiply(oldLower)
    end.quaternion.copy(oldLower).invert().multiply(oldEnd)
  }
}

export function braceRunner(bones){
  if(!bones?.Hips||!bones.Chest||!bones.PalmR)throw TypeError('Missing runner rig')
  const legs=['R','L'].map(s=>chain(bones['Thigh'+s],bones['Shin'+s],bones['Foot'+s]))
  const arm=chain(bones.BicepR,bones.ForeR,bones.PalmR)
  const inverse=new Quaternion(),tilt=new Quaternion(),untilt=new Quaternion()
  const target=new Vector3(),pivot=new Vector3()
  const thighs=[bones.ThighR,bones.ThighL]
  const smooth=MathUtils.smoothstep
  return load=>{
    if(!load?.weight)return
    const {back,drop,pitch,phase,pull}=load
    bones.Hips.position.z-=back
    bones.Hips.position.y-=drop
    inverse.copy(bones.Hips.quaternion).invert()
    // Share the lean with the pelvis so the abdomen clears the waistband.
    tilt.setFromAxisAngle(pivot.set(1,0,0).applyQuaternion(inverse),.79*pitch)
    untilt.copy(tilt).invert()
    for(let i=0;i<2;i++){
      const u=(phase+.5*i)%1
      const free=smooth(u,.175,.32)*(1-smooth(u,.69,.97))
      const release=smooth(u,.175,.221)*(1-smooth(u,.225,.315))
      // Fold the heel towards the seat after toe-off. Let the knee lead the
      // recovery and draw the foot back under the body before it plants.
      const fold=load.weight*smooth(u,.205,.36)*(1-smooth(u,.405,.565))
      const sweep=load.weight*smooth(u,.665,.84)*(1-smooth(u,.885,1))
      const lift=drop*(1-.91*free)-.16*back*release+.09*fold+.058*sweep
      const trail=free*(.39+.32*smooth(u,.42,.59))*(1-smooth(u,.68,.83))
      const drive=back*(1-free-trail)+.097*fold-(.064+.45*back)*sweep
      const outward=(i===0?.035:-.035)*free*load.weight
      const socket=thighs[i].position
      pivot.copy(socket).applyQuaternion(tilt).sub(socket)
      legs[i](target.set(outward,lift,drive).applyQuaternion(inverse).sub(pivot))
      thighs[i].quaternion.premultiply(untilt)
    }
    bones.Hips.quaternion.multiply(tilt)
    bones.Chest.rotateX(.21*pitch)
    bones.Head_2.rotateX(-.76*pitch)
    inverse.multiplyQuaternions(bones.Hips.quaternion,bones.Chest.quaternion).invert()
    target.set(.052,-.176+.251*pull,.468+.067*pull).applyQuaternion(inverse)
    arm(target,load.weight)
  }
}
