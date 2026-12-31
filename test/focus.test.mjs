import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PerspectiveCamera} from 'three'
import {screenBudget} from '../realism/source/input.mjs'
import {photography} from '../realism/source/photography.mjs'

test('auto quality keeps the compact field on phones and limited machines',()=>{
  assert.equal(screenBudget(390,844,3,true).tier,'low')
  assert.equal(screenBudget(1024,768,2,true).tier,'medium')
  assert.equal(screenBudget(1440,900,2,false).tier,'high')
  const limited=screenBudget(1440,900,2,false,{hardwareConcurrency:4,deviceMemory:4})
  assert.ok(limited.compact && limited.tier==='low')
  assert.ok(limited.shadow<=1024 && limited.water<=640)
})

test('low omits bloom and lens blur, reduced motion suppresses movement on every tier',()=>{
  for(const tier of ['high','medium','low']){
    const renderer={shadowMap:{},setEffects(passes){this.passes=passes}}
    const lens=photography(renderer,{tier})
    try{
      assert.equal(renderer.passes.length,tier==='low'?1:2)
      const grade=renderer.passes.at(-1)
      assert.equal(grade.material.fragmentShader.includes('smoothEdges(color)'),tier!=='high',
        'Only the cameras without multisampling need edge filtering')
      const camera=new PerspectiveCamera()
      Object.assign(camera.userData,{focus:9,rush:1})
      lens.focus(camera)
      assert.equal(grade.uniforms.motion.value,tier==='low'?0:1)
      camera.userData.reduceMotion=true
      lens.focus(camera)
      assert.equal(grade.uniforms.motion.value,0)
      assert.match(grade.material.fragmentShader,/skyDither/)
    }finally{
      lens.dispose()
    }
    assert.deepEqual(renderer.passes,[])
  }
})

test('the tracking blur follows the course in camera space and skips low settings',()=>{
  for(const tier of ['high','low']){
    const renderer={shadowMap:{},setEffects(passes){this.passes=passes}}
    const lens=photography(renderer,{tier})
    const camera=new PerspectiveCamera(36,16/9,.1,668)
    camera.userData.focus=9
    try{
      const grade=renderer.passes.at(-1)
      if(tier==='low'){
        assert.doesNotMatch(grade.material.fragmentShader,/trackAxis/)
        continue
      }
      camera.position.set(-8,3,0)
      camera.lookAt(0,3,0)
      camera.updateMatrixWorld()
      lens.focus(camera)
      assert.ok(Math.abs(grade.uniforms.toWorld.value.elements[2])>.99)
      assert.match(grade.material.fragmentShader,/trackAxis/)
      assert.doesNotMatch(grade.material.fragmentShader,/normalize\(off/,'Radial streaks in a side pan')
    }finally{lens.dispose()}
  }
})
