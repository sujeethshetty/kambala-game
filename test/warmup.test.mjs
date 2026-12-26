import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Scene,PerspectiveCamera,Mesh,WebGLRenderTarget,HalfFloatType} from 'three'
import {warmFrame,stageLoader} from '../realism/source/warmup.mjs'

function setup(parallel){
  const scene=new Scene(),camera=new PerspectiveCamera(),water=new Mesh()
  water.name='Flooded lanes'
  scene.add(water)
  const old=new WebGLRenderTarget(1,1)
  const events=[]
  let target=old
  const renderer={
    getRenderTarget:()=>target,
    setRenderTarget(t){target=t},
    extensions:{has(key){return key==='KHR_parallel_shader_compile'&&parallel}},
    compile(s,c){
      assert.equal(s,scene)
      assert.equal(c,camera)
      assert.equal(target.texture.type,HalfFloatType)
      assert.equal(target.samples,4)
      target.addEventListener('dispose',()=>events.push('dispose'))
      events.push('compile')
    },
    async compileAsync(s,c){
      this.compile(s,c)
      events.push('parallel')
      await Promise.resolve()
      assert.equal(target,old,'The running game owns the renderer during asynchronous compilation')
    },
    render(s,c){
      assert.equal(s,scene)
      assert.equal(c,camera)
      assert.equal(water.visible,false,'No full-size reflection in a warmup pass')
      assert.ok(target.width<=8 && target!==old)
      events.push('draw')
    }
  }
  return {scene,camera,renderer,old,events,water}
}

for(const parallel of [true,false])test('warmup restores the target and water, parallel='+parallel,async()=>{
  const ctx=setup(parallel)
  await warmFrame(ctx.renderer,ctx)
  assert.equal(ctx.renderer.getRenderTarget(),ctx.old)
  assert.equal(ctx.water.visible,true)
  assert.deepEqual(ctx.events,parallel?['compile','parallel','draw','dispose']:['compile','draw','dispose'])
  ctx.old.dispose()
})

test('water uses the same small warmup area as the camera and restores the full reflection',async()=>{
  const ctx=setup(false)
  const mirror=new WebGLRenderTarget(1280,720)
  const viewport=mirror.viewport.clone()
  ctx.water.material.uniforms={mirrorSampler:{value:mirror.texture}}
  ctx.renderer.render=()=>{
    assert.ok(ctx.water.visible)
    assert.ok(mirror.viewport.z<=8 && mirror.viewport.w<=8)
  }
  try{
    await warmFrame(ctx.renderer,ctx)
    assert.ok(mirror.viewport.equals(viewport))
  }finally{ctx.old.dispose();mirror.dispose()}
})

test('a failed or cancelled warmup cannot strand the renderer offscreen',async()=>{
  const ctx=setup(true)
  ctx.renderer.render=()=>{throw Error('draw failed')}
  await assert.rejects(warmFrame(ctx.renderer,ctx),/draw failed/)
  assert.ok(ctx.water.visible && ctx.renderer.getRenderTarget()===ctx.old)
  const controller=new AbortController()
  const work=warmFrame(ctx.renderer,ctx,controller.signal)
  controller.abort()
  await work
  assert.equal(ctx.events.filter(e=>e==='dispose').length,2)
  ctx.old.dispose()
})

test('only background downloads run on the race clock, GPU work starts in the break',async()=>{
  const events=[]
  const s={mode:'ready',game:{status:'racing',round:1},after:0}
  const files={prefetchStage(){events.push('files')},close(){events.push('closed')}}
  const show={async prepareStage(warm){assert.equal(typeof warm,'function');events.push('stage')}}
  const stage=stageLoader(s,show,files,{render(){}})
  stage.update()
  assert.deepEqual(events,[])
  for(const mode of ['countdown','race','race']){
    s.mode=mode
    stage.update()
  }
  assert.deepEqual(events,['files'])
  s.game.status='won'
  s.after=3.35
  stage.update()
  await new Promise(resolve=>setImmediate(resolve))
  stage.update()
  assert.deepEqual(events,['files','stage','closed'])
  stage.close()
  assert.equal(events.length,3)
})
