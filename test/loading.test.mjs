import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gameAssets} from '../realism/source/loading.mjs'

function manifest(){
  const page=readFileSync('dist/index.html','utf8')
  return JSON.parse(page.match(/id="resources" type="application\/json">([^<]+)/)[1])
}

function read(url){
  const bytes=readFileSync('dist/'+url)
  return new Response(bytes)
}

test('the lineup downloads only race assets and starts the trophy download once, on demand',async()=>{
  const hits=[]
  const progress={value:0,max:0}
  const sets=manifest()
  const files=gameAssets(sets.compact,progress,async url=>{hits.push(url);return read(url)},null)
  try{
    assert.equal(hits.length,15)
    assert.ok(hits.every(url=>!/Dance|Champion|Pavilion/.test(url)))
    assert.ok(hits.filter(f=>f.includes('glb')).every(f=>f.includes('.compact.')))
    assert.ok(progress.max>43e6 && progress.max<44e6)
    const seats=await files.load('Seats.json')
    assert.deepEqual(seats,JSON.parse(readFileSync('realism/assets/Seats.json','utf8')))
    assert.ok(progress.value>0 && progress.value<=progress.max)
    files.prefetchStage()
    files.prefetchStage()
    assert.equal(hits.length,20,'Download the podium in the background once')
    const stage=await files.load('Pavilion.glb')
    assert.ok(stage.scene)
    assert.equal(hits.length,20)
    assert.equal(new Set(hits).size,20)
  }finally{
    files.close()
  }
  await assert.rejects(files.load('Landscape.glb'),/closed/)
})

test('worker receives the packed bytes, returns decoded data and shuts down cleanly',async()=>{
  const sent=[]
  class Decode{
    postMessage({name,packed}){
      sent.push([name,packed.byteLength])
      this.onmessage({data:{bytes:Uint8Array.from([1,2,3]).buffer}})
    }
    terminate(){sent.push('closed')}
  }
  const files=gameAssets(manifest().desktop,{},async url=>read(url),Decode)
  try{
    const audio=await files.load('Preview.wav')
    assert.deepEqual([...new Uint8Array(audio)],[1,2,3])
  }finally{files.close()}
  assert.equal(sent.length,2)
  assert.equal(sent[0][0],'Preview.wav')
  assert.ok(sent[0][1]>4e6)
  assert.equal(sent[1],'closed')
})

test('a failed optional download has a bounded retry and cannot discard the race',async()=>{
  let calls=0
  const source=async url=>{
    if(!url.includes('Pavilion'))return read(url)
    calls++
    return new Response(null,{status:503})
  }
  const files=gameAssets(manifest().desktop,{},source,null)
  try{
    await assert.rejects(files.load('Pavilion.glb'),/Pavilion.glb/)
    assert.equal(calls,2)
    assert.ok(await files.load('Contacts.json'))
  }finally{files.close()}
})

test('a recovered race file counts once toward the startup progress bar',async()=>{
  const progress={}
  let requests=0
  const source=async url=>{
    if(url.includes('Contacts') && ++requests===1)return new Response(null,{status:502})
    return read(url)
  }
  const files=gameAssets(manifest().compact,progress,source,null)
  try{
    assert.ok(await files.load('Contacts.json'))
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(requests,2)
    assert.equal(progress.value,progress.max)
  }finally{files.close()}
})

test('a blocked worker falls back to the local decoder and releases its resources',async()=>{
  let ended=0
  class Blocked{
    postMessage(){this.onerror({message:'Unavailable',preventDefault(){}})}
    terminate(){ended++}
  }
  const progress={}
  const files=gameAssets(manifest().compact,progress,async url=>read(url),Blocked)
  try{
    assert.ok(await files.load('Contacts.json'))
    assert.ok(await files.load('Seats.json'))
    assert.equal(ended,1)
  }finally{files.close()}
  assert.equal(ended,1)
  assert.equal(progress.value,progress.max)
})
