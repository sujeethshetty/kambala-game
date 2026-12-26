import assert from 'node:assert/strict'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {test} from 'node:test'
import {Script} from 'node:vm'

test('Vercel serves the built client, unpacking worker and multiplayer API together',()=>{
  const config=JSON.parse(readFileSync('vercel.json','utf8'))
  assert.equal(config.buildCommand,'npm run build')
  assert.equal(config.outputDirectory,'dist')
  assert.equal(config.headers[0].source,'/generated/(.*)')
  assert.match(config.headers[0].headers[0].value,/immutable/)
  assert.ok(config.functions['api/race.js'].maxDuration>=120)
  assert.ok(statSync('api/race.js').isFile())
  const page=readFileSync('dist/index.html','utf8')
  assert.match(page,/<title>Kambala<\/title>/)
  assert.ok(page.includes('id="friends"') && page.includes('src="game.js"'))
  const script=readFileSync('dist/game.js','utf8')
  new Script(script)
  new Script(readFileSync('dist/decode.js','utf8'))
  assert.ok(script.includes('/api/race') && script.includes('Kambala.mp4') && script.includes('decode.js'))
  assert.doesNotMatch(script,/UPSTASH_REDIS_REST_TOKEN|KV_REST_API_TOKEN/)
})

test('one version per device, content-specific filenames and separate ceremony assets',()=>{
  assert.deepEqual(readdirSync('dist').sort(),['Kambala.mp4','Kambala.svg','banks.jpg','decode.js','game.js','generated','index.html','yoke.jpg'])
  const json=readFileSync('dist/index.html','utf8').match(/<script id="resources" type="application\/json">([^<]+)<\/script>/)
  assert.ok(json)
  const sets=JSON.parse(json[1])
  const shipped=new Set()
  for(const version of ['desktop','compact']){
    const entries=Object.entries(sets[version])
    assert.equal(entries.length,20)
    let bytes=0
    for(const [key,{url,bytes:size}] of entries){
      assert.match(url,/^generated\/[A-Za-z]+\.[a-z0-9]+\.(desktop|compact)\.[0-9a-f]{16}\.bin$/)
      assert.equal(size,statSync('dist/'+url).size)
      if(!/Dance|Champion|Pavilion/.test(key))bytes+=size
      shipped.add(url)
    }
    assert.ok(bytes<(version==='desktop'?56e6:44e6))
  }
  assert.equal(shipped.size,29)
  assert.equal(shipped.size,readdirSync('dist/generated').length)
})
