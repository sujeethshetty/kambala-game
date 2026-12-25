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

function motion(rig,first,mate) {
  const bone=name=>rig.getObjectByName(name+(mate?'_1':''))
  const lids=eyelids(rig,first)
  const head=bone('Head'),ribs=bone('Ribs'),tail=bone('Tail')
  const left=bone('EarL'),right=bone('EarR'),tuft=bone('TailSwitch')
  return (time,idle)=>{
    lids(time)
    const t=time+first
    const breath=Math.sin(t*2.54)+.17*Math.sin(t*5.08-.3)
    ribs.scale.set(1+.022*breath,1,1+.014*breath)
    head.rotateX((.013+.047*idle)*breath)
    head.rotateZ((.009+.044*idle)*Math.sin(1.69*t))
    const flick=age=>.32*Math.exp(-72*age*age)-.15*Math.exp(-58*(age-.17)**2)
    left.rotateZ(.052*breath+flick(t%3.91-.92))
    right.rotateZ(-.053*breath-flick(t%4.18-2.32))
    const swish=.23*Math.sin(t*3.01)+.48*Math.exp(-4*((t%5.9)-2.1)**2)
    tail.rotateZ((.25+.75*idle)*swish)
    tuft.rotateZ(.17*Math.sin(4.15*t-.62))
  }
}

export function expressions(lead,mate,runner,index) {
  if(!lead||!mate||!runner||![0,1].includes(index))throw TypeError('Invalid team')
  const front=motion(lead,index?1.73:.61,false)
  const partner=motion(mate,index?2.69:1.18,true)
  const lids=eyelids(runner,index?3.24:2.21)
  const chest=runner.getObjectByName('Chest'),head=runner.getObjectByName('Head_2')
  const ribs=runner.getObjectByName('Thorax')
  const jaw=runner.getObjectByName('Jaw')
  if(!ribs?.isBone || !jaw?.isBone)throw Error('Runner missing chest or jaw control')
  const closed=jaw.quaternion.clone()
  return (time,weight,fall,age)=>{
    front(time,1-weight)
    partner(time,1-weight)
    lids(time,Math.max(blink(fall-.258),blink(fall-.84)))
    const lean=.022*(1-weight)*Math.sin(time*3.1+index)
    const breath=.014*(1-weight)*Math.sin(2.85*time+index)+.026*weight*Math.sin(4.85*time+index)
    ribs.scale.set(1+breath,1+.21*breath,1+.69*breath)
    const cry=MathUtils.smoothstep(age,.088,.239)*(1-MathUtils.smoothstep(age,.315,.584))
    const gasp=MathUtils.smoothstep(fall,.212,.32)*(1-MathUtils.smoothstep(fall,.53,.893))
    const inhale=weight*(.048+.021*Math.sin(4.85*time+index))
    jaw.quaternion.copy(closed)
    jaw.rotateX(.001+inhale+Math.max(.104*cry,.091*gasp))
    chest.rotateX(lean)
    head.rotateX(-.62*lean)
    head.rotateY((1-weight)*.054*Math.sin(time*1.67+index))
  }
}
