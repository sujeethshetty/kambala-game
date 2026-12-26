import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {floodedTrack,disturb} from '../realism/source/paddy.mjs'
import {eveningLight} from '../realism/source/evening.mjs'
import {rice} from '../realism/source/rice.mjs'

function shore(){
  const scene=new THREE.Scene()
  const water=floodedTrack(new THREE.Texture(),640)
  scene.add(water)
  const bank={}
  for(const name of ['Clay','FarRice','Palm','Leather']){
    const mat=new THREE.MeshStandardMaterial({name})
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(),mat)
    mesh.name='Start_bank_'+name
    scene.add(mesh)
    bank[name]=mesh
  }
  return {scene,water,bank}
}

function compile(material){
  const shader={...THREE.ShaderLib.physical,uniforms:{}}
  material.onBeforeCompile(shader)
  return shader
}

test('the existing crowns sway on the same clock as the field and their shadows',()=>{
  const {scene,water,bank}=shore()
  eveningLight(scene,true,true)
  const fronds=compile(bank.Palm.material)
  assert.equal(fronds.uniforms.breeze,water.material.uniforms.time)
  assert.match(fronds.vertexShader,/frond/)
  const depth=compile(bank.Palm.customDepthMaterial)
  assert.equal(depth.uniforms.breeze,fronds.uniforms.breeze)
  assert.match(depth.vertexShader,/frond/)
  assert.equal(bank.Clay.customDepthMaterial,undefined)
})

test('open irrigation, water between planting rows and worn clay survive compact mode',()=>{
  const {scene,bank}=shore()
  const sway=rice(scene,true)
  eveningLight(scene,true,true)
  const mud=compile(bank.Clay.material)
  assert.match(mud.fragmentShader,/footprint/)
  assert.match(mud.fragmentShader,/rootlet/)
  const field=compile(bank.FarRice.material)
  assert.match(field.fragmentShader,/channel/)
  assert.match(compile(bank.Leather.material).fragmentShader,/mistTime/)
  sway(5,57)
  const crop=scene.getObjectByName('Rice').children.find(c=>c.visible && c.name==='Paddy' && c.boundingSphere.center.z>40)
  const stems=Array.from({length:crop.count},(_,i)=>crop.instanceMatrix.array.slice(16*i,16*i+16))
  const planted=stems.filter(s=>s[12]>12)
  assert.ok(planted.length>450)
  assert.ok(planted.every(s=>Math.abs(s[12]-3.2-11.2-.62*Math.sin(s[14]*.249))>.44),'Planting blocked the canal')
  assert.ok(Math.max(...planted.map(s=>s[5]))-Math.min(...planted.map(s=>s[5]))>.6)
})

function team(i,distance){
  const identity=new THREE.Matrix4()
  return {x:6.4*i,z:distance-2.08,phase:distance/4.21+.173*i,distance,speed:11,
    prefix:i?'Indigo':'Red',root:{userData:{mudLoad:{value:0}}},fall:-1,strength:1,
    feet:Array(10).fill({matrixWorld:identity}),runner:{matrixWorld:identity}}
}

test('ripples remain anchored at measured impacts, including after a restart and seek',()=>{
  const {water}=shore()
  const marks=['Red','Indigo'].reduce((map,name,i)=>{
    map[name]=Array.from({length:10},(_,k)=>[.68+i*.03,-1.19,.46+k*.01,1])
    return map
  },{})
  const frame=d=>disturb(water,[team(0,d),team(1,d+.8)],d/11,marks)
  frame(14)
  const ripples=water.material.uniforms.hoofTrail.value
  assert.equal(ripples.length,16)
  assert.equal(ripples[0].x,.68)
  assert.ok(Math.abs(ripples[8].x-7.11)<1e-5)
  const snapshot=ripples.map(v=>v.clone())
  const expected=-2.08+1.19+.46*4.21
  assert.ok(Math.abs(ripples[0].y-expected)<1e-5)
  frame(14.1)
  assert.ok(Math.abs(ripples[0].y-expected)<1e-5)
  assert.ok(ripples[0].z>snapshot[0].z)
  frame(0)
  frame(14)
  assert.deepEqual(ripples,snapshot)
})

test('two egrets unfold from the far bank, clear the rail and replay deterministically',async()=>{
  const {egrets}=await import('../realism/source/egret.mjs')
  const scene=new THREE.Scene()
  const pose=egrets(scene)
  assert.throws(()=>pose(NaN))
  const group=scene.getObjectByName('Egrets')
  assert.equal(group.children.length,2)
  pose(35)
  const [first,second]=group.children
  const standing=first.position.clone()
  const rest=second.position.clone()
  assert.ok(standing.x>9 && rest.x>9)
  pose(46)
  assert.ok(first.position.y>standing.y && second.position.equals(rest))
  pose(53)
  assert.ok(first.position.x>10.3 && second.position.y>rest.y)
  scene.updateMatrixWorld(true)
  const beak=first.getObjectByName('Egret head')
  assert.ok(beak && new THREE.Vector3(1,0,0).transformDirection(beak.matrixWorld).y>-.25,
    'The bill should stay near level after takeoff')
  const wing=first.getObjectByName('Wings')
  const deployed=wing.geometry.attributes.position.array.slice()
  const initial=first.position.clone()
  pose(54)
  assert.notDeepEqual(wing.geometry.attributes.position.array,deployed)
  pose(53)
  assert.deepEqual(wing.geometry.attributes.position.array,deployed)
  assert.deepEqual(first.position,initial)
  for(let z=40;z<70;z+=.25){
    pose(z)
    for(const bird of group.children){
      const box=new THREE.Box3().setFromObject(bird,true)
      assert.ok(box.min.x>8.4,'A bird cut in front of the racers')
      if(box.max.x>10.2&&box.min.x<10.4)assert.ok(box.min.y>1.28,'Wing passed through the fence')
    }
  }
  pose(240)
  assert.ok(!group.visible)
  pose(35)
  assert.ok(first.position.equals(standing) && second.position.equals(rest))
})
