import {DepthTexture,HalfFloatType,WebGLRenderTarget} from 'three'
import {resultReady} from './controls.mjs'

// Use the same HDR and multisample layout as the game. Restore the renderer
// synchronously before waiting for parallel linking, even if compilation fails.
function withTarget(renderer,target,draw){
  const previous=renderer.getRenderTarget()
  try{
    renderer.setRenderTarget(target)
    return draw()
  }finally{
    renderer.setRenderTarget(previous)
  }
}

export async function warmFrame(renderer,frame,signal=null){
  if(!renderer?.render || !frame?.scene?.isScene || !frame.camera?.isPerspectiveCamera)throw TypeError('Invalid preparation frame')
  if(signal?.aborted)return
  const {scene,camera}=frame
  const water=scene.getObjectByName('Flooded lanes')
  const visible=water?.visible
  const mirror=water?.material.uniforms?.mirrorSampler?.value?.renderTarget
  const viewport=mirror?.viewport.clone()
  const target=new WebGLRenderTarget(4,4,{
    type:HalfFloatType,samples:camera.userData.compact?0:4,depthTexture:new DepthTexture(4,4)
  })
  try{
    const parallel=renderer.extensions.has('KHR_parallel_shader_compile')
    await withTarget(renderer,target,()=>parallel?renderer.compileAsync(scene,camera):renderer.compile(scene,camera))
    if(signal?.aborted)return
    // Water renders with a separate, single-sample camera. Warm its path too.
    if(mirror)mirror.viewport.set(0,0,4,4)
    else if(water)water.visible=false
    withTarget(renderer,target,()=>renderer.render(scene,camera))
  }finally{
    if(mirror)mirror.viewport.copy(viewport)
    else if(water)water.visible=visible
    target.dispose()
  }
}

// Queue only the compressed bytes during play. Build the cast and upload
// both winners during the first intermission, before the team can change.
export function stageLoader(s,show,files,renderer){
  if(!s?.game || !show?.prepareStage || !files?.prefetchStage || !renderer?.render)throw TypeError('Missing stage resources')
  const controller=new AbortController()
  let queued=false,started=false
  function close(){
    if(controller.signal.aborted)return
    controller.abort()
    files.close()
  }
  function finish(error){
    if(controller.signal.aborted)return
    if(error){
      console.error('Celebration unavailable',error)
      s.stageError=true
    }
    s.dirty=true
    close()
  }
  return {
    update(){
      if(started || controller.signal.aborted)return
      if(!queued){
        if(s.mode==='ready')return
        files.prefetchStage()
        queued=true
      }
      if(s.mode!=='demo' && s.mode!=='ready' && !resultReady(s))return
      started=true
      show.prepareStage(frame=>warmFrame(renderer,frame,controller.signal)).then(()=>finish(null),finish)
    },
    close
  }
}
