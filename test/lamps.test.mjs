import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {compactModel} from '../scripts/compact-model.mjs'
import {lampLight} from '../realism/source/lamps.mjs'
import {setting} from '../realism/source/setting.mjs'
import {finishLine} from '../realism/source/heat.mjs'

async function load(name,compact){
  const bytes=await readFile(new URL('../realism/assets/'+name+'.glb',import.meta.url))
  const data=compact?await compactModel(bytes):bytes
  return (await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')).scene
}

function fixtures(scene){
  const lamps=[]
  const matrix=new T.Matrix4()
  scene.traverseVisible(mesh=>{
    if(mesh.material?.name!=='Oil lamp')return
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix)
      lamps.push({center:new T.Vector3().setFromMatrixPosition(matrix),scale:matrix.elements[0],mesh})
    }
  })
  return lamps
}

function assertSeated(scene,count){
  const lamps=fixtures(scene)
  assert.equal(lamps.length,count,'One turned lamp per wick marker')
  const tips=scene.getObjectByName('Oil flames'),m=new T.Matrix4()
  assert.equal(tips.count,16*count)
  for(let i=0;i<tips.count;i++){
    tips.getMatrixAt(i,m)
    const p=new T.Vector3().setFromMatrixPosition(m)
    const [r,h]=i%16<8?[.282,1.065+.024]:[.204,1.382+.024*.723]
    const lamp=lamps.find(({center,scale})=>Math.abs(Math.hypot(p.x-center.x,p.z-center.z)-scale*r)<.0001)
    assert.ok(lamp && Math.abs(lamp.center.y+lamp.scale*h-p.y)<.0001,'Floating flame '+i)
  }
  return lamps
}

function checkCasting(geometry,max){
  assert.ok(geometry.index.count/3<max,'Exceeded lamp geometry budget')
  const {uv,position}=geometry.attributes
  assert.ok(Array.from(uv.array).every(Number.isFinite))
  const oil=new Set(),tips=new Set()
  for(let i=0;i<position.count;i++){
    if(Math.abs(uv.getX(i)-.196)<.001)oil.add(position.getY(i))
    if(Math.abs(uv.getX(i)-.89)<.001)tips.add(position.getY(i)>.5 && position.getY(i)<1.25?'lower':'upper')
  }
  assert.equal(oil.size,2,'Keep oil in both tiers at every detail level')
  assert.equal(tips.size,2,'Both tiers need charred wicks')
}

function checkSilhouette(mesh){
  const v=mesh.geometry.attributes.position
  const profile=[]
  for(let i=0;i<v.count;i++)profile.push([v.getY(i),Math.hypot(v.getX(i),v.getZ(i))])
  assert.ok(profile.some(([h,r])=>h===0 && r>.245),'Keep the standing foot flat on the bank')
  assert.ok(profile.some(([h,r])=>Math.abs(h-.307)<.001 && Math.abs(r-.057)<.001),'Lower edge of the stem')
  for(const y of [.761,1.473]){
    const radii=profile.filter(([h])=>Math.abs(h-y)<.0001).map(([,r])=>r)
    assert.ok(Math.max(...radii)-Math.min(...radii)>.005,'Missing flutes on the stem or crown')
  }
}

function oldBrass(model,lamps){
  const p=new T.Vector3()
  model.traverse(mesh=>{
    if(mesh.material?.name.split('.')[0]!=='Brass')return
    const g=mesh.geometry
    for(const i of g.index.array){
      p.fromBufferAttribute(g.attributes.position,i).applyMatrix4(mesh.matrixWorld)
      const missed=lamps.some(({center,scale})=>{
        const radius=Math.hypot(center.x-p.x,center.z-p.z)
        if(scale<.5&&radius<.017&&p.y>1.25&&p.y<2.935)return true
        return radius<.267*scale && p.y>center.y-.007&&p.y<center.y+scale*1.55
      })
      assert.ok(!missed,'Old lamp faces remain in '+mesh.parent.name)
    }
  })
}

for(const compact of [false,true])test('all 58 lamps keep the ornate profile across the full race '+compact,async()=>{
  const scene=new T.Scene(),model=await load('Landscape',compact)
  const update=lampLight(scene,model,{material:{uniforms:{}}},compact)
  update(0,0)
  const group=scene.getObjectByName('Start lamps'),finish=scene.getObjectByName('Finish lamps')
  assert.ok(group?.visible && !finish?.visible)
  assert.ok(group.getObjectByName('Flower chains')?.isInstancedMesh)
  assert.ok(group.getObjectByName('Fallen petals')?.isInstancedMesh)
  const tips=scene.getObjectByName('Oil flames')
  assert.match(tips.material.vertexShader,/breeze/)
  const air=group.getObjectByName('Wick smoke and fireflies')
  assert.ok(air?.isInstancedMesh && air.count<=20 && air.material.transparent && !air.material.depthWrite)
  assert.equal(air.material.uniforms.flameTime,tips.material.uniforms.flameTime)
  const frame=tips.instanceMatrix.array.slice()
  const close=scene.getObjectByName('Turned brass lamps')
  const far=scene.getObjectByName('Distant brass lamps')
  assert.ok(close?.isInstancedMesh&&far?.isInstancedMesh)
  checkCasting(close.geometry,compact?5600:11000)
  checkCasting(far.geometry,compact?1500:2100)
  checkSilhouette(close)
  checkSilhouette(far)
  oldBrass(model,assertSeated(scene,58))
  for(const z of [0,9,23,42,60,92,118,122,142,173,192,202,229,250,282,289,finishLine,0]){
    update(z/12,z)
    const items=assertSeated(scene,58)
    assert.ok(items.some(l=>l.mesh===close && Math.abs(l.center.z-z)<11),'No detailed lamps at '+z)
    assert.ok(items.filter(l=>l.mesh===close).length<=14,'Overdrawing detailed fittings')
    assert.equal(air.material.uniforms.flameTime.value,z/12)
    assert.equal(scene.children.filter(m=>m.isPointLight).length,4)
  }
  assert.deepEqual(tips.instanceMatrix.array,frame,'Flames moved through a detail switch')
})

for(const compact of [false,true])test('pavilion lamps have actual suspensions, two bowls and no legacy fixtures '+compact,async()=>{
  const model=await load('Pavilion',compact)
  const scene=new T.Scene()
  const update=lampLight(scene,model,null,compact)
  update(1)
  const lamps=assertSeated(scene,8)
  oldBrass(model,lamps)
  assert.doesNotMatch(scene.getObjectByName('Oil flames').material.vertexShader,/breeze/)
  assert.equal(scene.children.filter(m=>m.isPointLight).length,8)
  assert.equal(scene.getObjectByName('Hanging brass lamps').count,4)
  const chains=scene.getObjectByName('Pendant links')
  assert.equal(chains.count,4)
  const bounds=new T.Box3().setFromObject(chains)
  assert.ok(bounds.min.y<1.97 && Math.abs(bounds.max.y-2.93)<.014)
  checkCasting(scene.getObjectByName('Hanging brass lamps').geometry,compact?5600:11000)
})
test('team selection uses the matching turned lamps and restores its earlier scene',()=>{
  const scene=new T.Scene()
  const sky=new T.Mesh(new T.SphereGeometry(),new T.ShaderMaterial({fragmentShader:'float d=distance(v,origin); gl_FragColor=vec4(c,1.);'}))
  sky.name='Sky'
  const water=new T.Mesh(new T.PlaneGeometry(),new T.ShaderMaterial({uniforms:{
    mirrorSampler:{value:{image:{width:640}}},sunDirection:{value:new T.Vector3(0,1,0)}
  }}))
  water.name='Flooded lanes'
  scene.fog=new T.FogExp2(0xffcc44,.01)
  scene.add(sky,water)
  const entrance=setting(scene)
  try {
    entrance.enter()
    entrance.wave(.3)
    const lamps=scene.getObjectByName('Turned brass lamps')
    assert.equal(lamps.count,2)
    assert.ok(lamps.geometry.index.count/3<5600)
    entrance.leave()
    assert.ok(!scene.getObjectByName('Turned brass lamps'))
  } finally {
    entrance.dispose()
    sky.geometry.dispose()
    sky.material.dispose()
    water.geometry.dispose()
    water.material.dispose()
  }
})
