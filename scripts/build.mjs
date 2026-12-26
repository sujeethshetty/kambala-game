import {build} from 'esbuild'
import {copyFileSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {titlePage} from '../realism/source/entry_markup.mjs'
import {buildAssets} from './packing.mjs'

function page(source,manifest) {
  const read=name=>readFileSync(new URL(name,source),'utf8')
  const story=read('history.html').replaceAll('href="Kambala.html"','href="./"')
    .replaceAll('<img src="<!--','<img loading="lazy" src="<!--')
    .replace('<!-- logo -->','Kambala.svg').replace('<!-- banks -->','banks.jpg')
    .replace('<!-- yoke -->','yoke.jpg')
  const resources='<script id="resources" type="application/json">'+JSON.stringify(manifest)+'</script>'
  return titlePage(read('viewer.html'),'Kambala.svg')
    .replace('<!-- story styles -->','<style>'+read('history.css')+'</style>')
    .replace('<!-- story -->',()=>story)
    .replace('<!-- embedded -->',()=>resources+'<script defer src="game.js"></script>')
    .replace('<title>','<link rel="icon" href="Kambala.svg">\n<title>')
}

async function bundle(source,dist) {
  const license=readFileSync(new URL('../node_modules/three/LICENSE',import.meta.url),'utf8')
  const output=await build({
    entryPoints:{game:fileURLToPath(new URL('viewer.mjs',source)),decode:fileURLToPath(new URL('worker.mjs',source))},
    outdir:fileURLToPath(dist),bundle:true,minify:true,format:'iife',target:'es2022',
    banner:{js:'/*! '+license+' */'}
  })
  if(output.warnings.length)throw Error(output.warnings.map(w=>w.text).join(' '))
}

const dist=new URL('../dist/',import.meta.url)
const source=new URL('../realism/source/',import.meta.url)
const inputs=new URL('../public/',import.meta.url)
const sets=await buildAssets(new URL('assets/',inputs),new URL('generated/',dist))
for(const file of ['Kambala.svg','Kambala.mp4','banks.jpg','yoke.jpg']){
  copyFileSync(new URL(file,inputs),new URL(file,dist))
}
await bundle(source,dist)
writeFileSync(new URL('index.html',dist),page(source,sets))
