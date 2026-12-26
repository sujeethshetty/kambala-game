import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {decoder} from './decoder.mjs'

function unpacker(WorkerType){
  let worker,fallback,rejectActive
  if(WorkerType){
    try{worker=new WorkerType('decode.js')}
    catch(error){console.warn('Unable to start asset worker',error)}
  }
  function close(){
    worker?.terminate()
    worker=null
    rejectActive?.(Error('Asset reader closed'))
  }
  async function unpack(name,packed){
    if(!worker){
      fallback??=decoder()
      return fallback(name,packed)
    }
    if(rejectActive)throw Error('The asset worker is already decoding')
    const task=new Promise((resolve,reject)=>{
      rejectActive=reject
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.bytes)
      worker.onerror=event=>{
        event.preventDefault()
        reject(Error(event.message||'Asset worker unavailable'))
        close()
      }
      worker.postMessage({name,packed},[packed])
    })
    return task.finally(()=>{rejectActive=null})
  }
  return {unpack,close}
}

async function download(file,fetcher,signal){
  const response=await fetcher(file.url,{signal})
  if(!response.ok)throw Error('Cannot load '+file.url+' ('+response.status+')')
  const packed=await response.arrayBuffer()
  if(packed.byteLength!==file.bytes)throw Error('Incomplete download '+file.url)
  return packed
}

function requests(manifest,fetcher,signal,progress){
  const names=Object.keys(manifest)
  const later=name=>/^(Pavilion|Champion|BlueChampion|CrimsonDance|EmeraldDance)\.glb$/.test(name)
  const pending=new Map()
  const first=names.filter(name=>!later(name))
  if(first.length!==15)throw Error('Incomplete race manifest')
  progress.max=first.reduce((total,name)=>total+manifest[name].bytes,0)
  progress.value=0
  const counted=new Set()
  async function fetchOne(name){
    const bytes=await download(manifest[name],fetcher,signal)
    if(!later(name) && !counted.has(name)){
      progress.value+=bytes.byteLength
      counted.add(name)
    }
    return bytes
  }
  function queue(name){
    // Preserve failures until the consumer awaits this specific file.
    pending.set(name,fetchOne(name).catch(error=>({error})))
  }
  first.forEach(queue)
  let queued=false
  function prefetchStage(){
    if(queued || signal.aborted)return
    queued=true
    names.filter(later).forEach(queue)
  }
  async function take(name,retry=false){
    if(retry)return fetchOne(name)
    if(later(name))prefetchStage()
    const entry=pending.get(name)
    if(!entry)throw Error('Unexpected asset '+name)
    pending.delete(name)
    const result=await entry
    if(result.error)throw result.error
    return result
  }
  return {take,prefetchStage}
}

export function gameAssets(manifest,progress,fetcher=fetch,WorkerType=globalThis.Worker){
  if(!manifest || !progress || typeof fetcher!=='function' || Object.keys(manifest).length!==20)throw TypeError('Missing asset manifest')
  const controller=new AbortController()
  const {signal}=controller
  const {take,prefetchStage}=requests(manifest,fetcher,signal,progress)
  const job=unpacker(WorkerType)
  async function read(name){
    try{
      return await job.unpack(name,await take(name))
    }catch(error){
      if(signal.aborted || !Object.hasOwn(manifest,name))throw error
      // One recovery attempt also covers a worker blocked by the browser.
      return job.unpack(name,await take(name,true))
    }
  }
  return {
    prefetchStage,
    async load(name){
      if(signal.aborted)throw Error('Asset reader closed')
      if(!Object.hasOwn(manifest,name))throw Error('Unknown asset '+name)
      const bytes=await read(name)
      if(name.endsWith('.json'))return JSON.parse(new TextDecoder().decode(bytes))
      if(name.endsWith('.glb'))return new GLTFLoader().parseAsync(bytes,'')
      return bytes
    },
    close(){
      controller.abort()
      job.close()
    }
  }
}
