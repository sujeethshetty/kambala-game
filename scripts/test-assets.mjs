import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {zstdDecompressSync} from 'node:zlib'
import {unpackModel} from './asset-bytes.mjs'

// The scene tests load the same models and materials the browser downloads.
const src=new URL('../public/assets/',import.meta.url)
const dest=new URL('../realism/assets/',import.meta.url)
const files=readdirSync(src)
if(files.length!==20)throw Error('Expected 20 packed game assets')
mkdirSync(dest,{recursive:true})
for(const file of files){
  if(!file.endsWith('.bin'))throw Error('Unexpected asset '+file)
  const name=file.slice(0,-4)
  const raw=zstdDecompressSync(readFileSync(new URL(file,src)))
  writeFileSync(new URL(name,dest),name.endsWith('.glb')?unpackModel(raw):raw)
}
