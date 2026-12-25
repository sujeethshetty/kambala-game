import * as THREE from 'three'
import {setting} from './setting.mjs'

function angleTeams(scene,spread,yaw) {
  const soles=scene.getObjectByName('Flooded lanes').material.uniforms.soles.value
  const pos=new THREE.Vector3()
  const axis=new THREE.Vector3(0,1,0)
  for(const [lane,name] of ['Red','Indigo'].entries()){
    const side=lane===0?1:-1
    const group=scene.getObjectByName(name+'_lead').parent
    for(const sole of soles.slice(lane*10,lane*10+10)){
      pos.set(sole.x,sole.y,sole.z).sub(group.position).applyAxisAngle(axis,yaw*side).add(group.position)
      sole.set(pos.x+side*spread,pos.y,pos.z,sole.w)
    }
    group.position.x+=side*spread
    group.rotation.y=side*yaw
  }
}

function restore(scene) {
  for(const [lane,name] of ['Red','Indigo'].entries()){
    const group=scene.getObjectByName(name+'_lead').parent
    group.position.x=6.4*lane
    group.rotation.y=0
  }
}

function frameCamera(camera,time,side) {
  const offset=Math.sin(.43*time)
  const w=THREE.MathUtils.smoothstep(camera.aspect,.7,1.78)
  const radius=9.22+.108*Math.sin(.53*time)-.36*Math.abs(side)
  const target=new THREE.Vector3(3.2+side*.385,.93+.154*w,-1.41)
  camera.position.set(3.2+offset*.123+side*1.257,.738+.024*Math.cos(.6*time),radius-2.08)
  camera.lookAt(target)
  camera.userData.focus=camera.position.distanceTo(target)
  camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(.531/Math.min(camera.aspect,2.065)))
  camera.near=.1
  camera.updateProjectionMatrix()
}

export function entrance(el,red,blue,reduce) {
  if(!el?.classList || !red || !blue)throw TypeError('The entrance needs both team buttons')
  let scene,stage,previous=0,aim=0,focus=0,visible=false
  for(const [button,side] of [[red,-1],[blue,1]]){
    button.onpointerenter=event=>{if(event.pointerType!=='touch')aim=side}
    button.onpointerleave=()=>{if(document.activeElement!==button)aim=0}
    button.onfocus=()=>{aim=side}
    button.onblur=()=>{aim=0}
  }
  return {
    layout(ready){
      if(scene && visible)restore(scene)
      if(visible===ready)return false
      visible=ready
      el.classList.toggle('lineup',ready)
      if(!ready){stage?.leave();focus=aim=0}
      previous=0
      if(ready)stage?.enter()
      return true
    },
    compose(frame,now){
      if(!visible)return
      if(!scene){
        scene=frame.scene
        stage=setting(scene)
        stage.enter()
      }
      const t=now*.001
      const dt=previous?Math.min(.095,t-previous):0
      previous=t
      focus=reduce?0:THREE.MathUtils.damp(focus,aim,4.6,dt)
      stage.wave(reduce?0:t)
      angleTeams(scene,.54,.638)
      frameCamera(frame.camera,reduce?0:t,focus)
    },
    dispose(){stage?.dispose()}
  }
}
