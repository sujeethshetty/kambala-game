import {build} from 'esbuild'
import {titlePage} from '../realism/source/entry_markup.mjs'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {constants,zstdCompressSync} from 'node:zlib'
import {packModel} from './asset-bytes.mjs'

function page(source) {
  const read=name=>readFileSync(new URL(name,source),'utf8')
  const story=read('history.html').replaceAll('href="Kambala.html"','href="./"')
    .replace('<!-- logo -->','Kambala.svg').replace('<!-- banks -->','banks.jpg')
    .replace('<!-- yoke -->','yoke.jpg')
  return titlePage(read('viewer.html'),'Kambala.svg')
    .replace('<!-- story styles -->','<style>'+read('history.css')+'</style>')
    .replace('<!-- story -->',()=>story)
    .replace('<!-- embedded -->','<script defer src="game.js"></script>')
    .replace('<title>','<link rel="icon" href="Kambala.svg">\n<title>')
}

function loader(names) {
  return `import {ZSTDDecoder} from 'three/addons/libs/zstddec.module.js'
import {unpackModel} from '../../scripts/asset-bytes.mjs'

async function downloadGame() {
  const decoder=new ZSTDDecoder()
  await decoder.init()
  const progress=element('#loading progress')
  const compressed=new Map()
  const names=${JSON.stringify(names)}
  await Promise.all(names.map(async name=>{
    const response=await fetch('assets/'+name+'.bin')
    if(!response.ok)throw Error('Cannot load '+name+' ('+response.status+')')
    compressed.set(name,await response.arrayBuffer())
    progress.value++
  }))
  return async function unpack(name) {
    const data=compressed.get(name)
    if(!data)throw Error('Missing asset '+name)
    compressed.delete(name)
    const raw=decoder.decode(new Uint8Array(data))
    if(!raw.byteLength)throw Error('Cannot unpack '+name)
    if(name.endsWith('.json'))return JSON.parse(new TextDecoder().decode(raw))
    if(name.endsWith('.glb'))return new GLTFLoader().parseAsync(unpackModel(raw).buffer,'')
    return raw.buffer
  }
}`
}

async function bundle(source,dist,names) {
  const original=readFileSync(new URL('viewer.mjs',source),'utf8')
  const contents=original.replace(/async function unpack\(name\) \{[\s\S]*?\n\}/,()=>loader(names))
    .replace('const raw=await unpack(\'Preview.wav\')','const unpack=await downloadGame()\n    const raw=await unpack(\'Preview.wav\')')
    .replace('Open Kambala.mp4 in the realism folder.', 'Reload the page to try again.')
  if(!contents.includes('const unpack=await downloadGame()'))throw Error('Unknown viewer entry point')
  const license=readFileSync(new URL('../node_modules/three/LICENSE',import.meta.url),'utf8')
  const output=await build({
    stdin:{contents,resolveDir:fileURLToPath(source),sourcefile:'viewer.mjs'},
    bundle:true,minify:true,format:'iife',target:'es2022',write:false,banner:{js:'/*! '+license+' */'}
  })
  if(output.warnings.length)throw Error(output.warnings.map(w=>w.text).join(' '))
  writeFileSync(new URL('game.js',dist),output.outputFiles[0].contents)
}

const dist=new URL('../public/',import.meta.url)
const source=new URL('../realism/source/',import.meta.url)
const names=readdirSync(new URL('assets/',dist)).sort().map(file=>{
  if(!/^[A-Za-z]+\.(glb|json|pbr|tex|wav|exr)\.bin$/.test(file))throw Error('Unexpected asset '+file)
  return file.slice(0,-4)
})
if(names.length!==20)throw Error('Expected 20 game assets')
await bundle(source,dist,names)
writeFileSync(new URL('index.html',dist),page(source))
