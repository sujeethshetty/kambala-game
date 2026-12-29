import {MathUtils} from 'three'

function blink(age) {
  return MathUtils.smoothstep(age,0,.058)*(1-MathUtils.smoothstep(age,.101,.225))
}

export function eyelids(rig,first) {
  if(!rig?.name || !Number.isFinite(first))throw TypeError('Missing blink target')
  const parts=rig.getObjectByName(rig.name+'_upper_lids')?.children
  if(!parts?.length || !parts.every(m=>m.morphTargetDictionary?.Blink===1))throw Error('Missing lids on '+rig.name)
  const cues=[first,4.13+first*.91,8.06+first*.8,11.78+first*.94]
  return (time,flinch=0)=>{
    const clock=time%17.5
    const close=Math.max(flinch,...cues.map(t=>blink(clock-t)))
    for(const mesh of parts) {
      const weights=mesh.morphTargetInfluences
      weights[0]=1-Math.abs(2*close-1)
      weights[1]=Math.max(0,2*close-1)
    }
  }
}

// A quick fold followed by a smaller recoil. The two ears rarely move in unison.
function flick(t) {
  return .39*Math.exp(-97*t*t)-.19*Math.exp(-71*(t-.145)**2)+.061*Math.exp(-91*(t-.268)**2)
}

function swish(t) {
  const age=t%5.9-2.1
  return .117*Math.sin(3.01*t)+.146*Math.exp(-10*age*age)-.084*Math.exp(-19*(age-.43)**2)
}

function motion(rig,first,mate) {
  const bone=name=>rig.getObjectByName(name+(mate?'_1':''))
  const lids=eyelids(rig,first)
  const head=bone('Head'),ribs=bone('Ribs'),tail=bone('Tail')
  const left=bone('EarL'),right=bone('EarR'),tuft=bone('TailSwitch')
  const mid=bone('TailMid'),plume=bone('Plume')
  const tieL=bone('Left_tassel'),tieR=bone('Right_tassel')
  if(![head,ribs,tail,left,right,tuft,mid,plume,tieL,tieR].every(j=>j?.isBone))throw Error('Incomplete buffalo rig')
  return (time,idle,effort)=>{
    lids(time)
    const t=time+first
    const inhale=2.54*t+.13*Math.sin(.93*t)
    const breath=MathUtils.lerp(Math.sin(4.56*t),Math.sin(inhale)+.17*Math.sin(2*inhale-.3),idle)
    const toss=idle*Math.exp(-14*(t%6.17-2.51)**2)
    ribs.scale.set(1+.029*breath,1,1+.019*breath)
    head.rotateX((.013+.047*idle)*breath+.074*toss+.021*effort)
    head.rotateZ((.009+.044*idle)*Math.sin(1.69*t))
    left.rotateZ(.052*breath+flick(t%3.91-.92)+.18*toss)
    right.rotateZ(-.053*breath-flick(t%4.18-2.32)-.24*toss)
    plume.rotateZ(.074*Math.sin(5.13*t)+.13*toss)
    tieL.rotateZ(.11*Math.sin(4.74*t-.26))
    tieR.rotateZ(.106*Math.sin(4.74*t+.37))
    const sign=(mate?1:-1)*(.46+.54*idle)
    tail.rotateZ(sign*swish(t))
    mid.rotateZ(sign*.73*swish(t-.104))
    tuft.rotateZ(sign*1.22*swish(t-.198)+.128*Math.sin(4.15*t-.62))
  }
}

function cotton(runner,index) {
  const band=runner.getObjectByName('Band_end'),knot=runner.getObjectByName('Knot_tail')
  if(!band?.isBone || !knot?.isBone)throw Error('Missing loose cloth joints')
  return (time,weight,fall,cry)=>{
    const t=time+index*.624
    const breeze=Math.sin(3.13*t)+.39*Math.sin(8.71*t)
    const free=1-MathUtils.smoothstep(fall,.64,.97)
    band.rotateZ(free*(.092*breeze+.076*weight*Math.sin(21.7*t)+.14*cry))
    band.rotateX(free*(.074*Math.sin(5.49*t+.17)+.078*weight*Math.cos(17.4*t)))
    knot.rotateZ(free*(.083*Math.sin(3.13*t-.61)+.138*weight*Math.sin(14.7*t)))
  }
}

export function expressions(lead,mate,runner,index) {
  if(!lead||!mate||!runner||![0,1].includes(index))throw TypeError('Invalid team')
  const front=motion(lead,index?1.73:.61,false)
  const partner=motion(mate,index?2.69:1.18,true)
  const lids=eyelids(runner,index?3.24:2.21)
  const cloth=cotton(runner,index)
  const runTime=runner.parent.userData.mudLoad?.runTime
  const chest=runner.getObjectByName('Chest'),head=runner.getObjectByName('Head_2')
  const ribs=runner.getObjectByName('Thorax')
  const jaw=runner.getObjectByName('Jaw')
  if(!ribs?.isBone || !jaw?.isBone)throw Error('Runner missing chest or jaw control')
  const closed=jaw.quaternion.clone()
  return (time,weight,fall,age,effort=0)=>{
    if(runTime)runTime.value=time*weight
    front(time,1-weight,effort)
    partner(time,1-weight,.83*effort)
    lids(time,Math.max(blink(fall-.258),blink(fall-.84)))
    // The stroke already drives the torso and the tip's shutter samples.
    const stroke=MathUtils.smoothstep(age,.035,.20)*(1-MathUtils.smoothstep(age,.39,.61))
    const lean=.022*(1-weight)*Math.sin(time*3.1+index)+.026*effort*(1-stroke)
    const breath=.018*(1-weight)*Math.sin(2.85*time+index)+.029*weight*Math.sin(4.85*time+index)
    ribs.scale.set(1+breath,1+.21*breath,1+.69*breath)
    const cry=MathUtils.smoothstep(age,.088,.239)*(1-MathUtils.smoothstep(age,.315,.584))
    cloth(time,weight,fall,cry)
    const gasp=MathUtils.smoothstep(fall,.212,.32)*(1-MathUtils.smoothstep(fall,.53,.893))
    const inhale=weight*(.048+.021*Math.sin(4.85*time+index))
    jaw.quaternion.copy(closed)
    jaw.rotateX(.001+inhale+Math.max(.104*cry,.091*gasp))
    chest.rotateX(lean)
    head.rotateX(-.62*lean)
    head.rotateY((1-weight)*.054*Math.sin(time*1.67+index))
  }
}
