import assert from 'node:assert/strict'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {test} from 'node:test'
import {Script} from 'node:vm'

test('Vercel serves the built client and the multiplayer endpoint from one project',()=>{
  const config=JSON.parse(readFileSync('vercel.json','utf8'))
  assert.equal(config.buildCommand,'npm run build')
  assert.equal(config.outputDirectory,'public')
  assert.ok(config.functions['api/race.js'].maxDuration>=120)
  assert.ok(statSync('api/race.js').isFile())
  const page=readFileSync('public/index.html','utf8')
  assert.match(page,/<title>Kambala<\/title>/)
  assert.ok(page.includes('id="friends"') && page.includes('src="game.js"'))
  const script=readFileSync('public/game.js','utf8')
  new Script(script)
  assert.ok(script.includes('/api/race') && script.includes('Kambala.mp4'))
  assert.doesNotMatch(script,/UPSTASH_REDIS_REST_TOKEN|KV_REST_API_TOKEN/)
})

test('the public directory contains only the client and complete runtime assets',()=>{
  const files=readdirSync('public').sort()
  assert.deepEqual(files,['Kambala.mp4','Kambala.svg','assets','banks.jpg','game.js','index.html','yoke.jpg'])
  const assets=readdirSync('public/assets')
  assert.equal(assets.length,20)
  assert.equal(assets.filter(name=>name.endsWith('.glb.bin')).length,9)
  for(const name of assets){
    assert.match(name,/^[A-Za-z]+\.[a-z0-9]+\.bin$/)
    assert.ok(statSync('public/assets/'+name).size>0)
  }
})
