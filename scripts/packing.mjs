import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {constants,zstdCompressSync,zstdDecompressSync} from 'node:zlib'
import {REVISION} from 'three'
import {compactModel} from './compact-model.mjs'
import {packAsset,unpackModel} from './asset-bytes.mjs'

function recipe() {
  const hash=createHash('sha256').update(REVISION).update(process.versions.zstd)
  for(const source of ['packing.mjs','compact-mesh.mjs','compact-model.mjs','asset-bytes.mjs']){
    hash.update(readFileSync(new URL(source,import.meta.url)))
  }
  return hash
}

function encode(name,bytes) {
  return zstdCompressSync(packAsset(name,bytes),{params:{[constants.ZSTD_c_compressionLevel]:19}})
}

function output(dest,filename,bytes) {
  const file=new URL(filename,dest)
  const temp=new URL(filename+'.'+process.pid+'.tmp',dest)
  try{
    writeFileSync(temp,bytes)
    renameSync(temp,file)
  }finally{
    rmSync(temp,{force:true})
  }
}

async function buildFile(name,source,dest,hash,sets) {
  const input=readFileSync(new URL(name+'.bin',source))
  const tag=hash.copy().update(input).digest('hex').slice(0,16)
  const desktop=name+'.desktop.'+tag+'.bin'
  const compact=name.endsWith('.glb')?name+'.compact.'+tag+'.bin':desktop
  const makeDesktop=!existsSync(new URL(desktop,dest))
  const makeCompact=compact!==desktop&&!existsSync(new URL(compact,dest))
  if(makeDesktop||makeCompact){
    const raw=zstdDecompressSync(input)
    const bytes=name.endsWith('.glb')?unpackModel(raw):raw
    if(makeDesktop)output(dest,desktop,encode(name,bytes))
    if(makeCompact)output(dest,compact,encode(name,await compactModel(bytes)))
  }
  sets.desktop[name]={url:'generated/'+desktop,bytes:statSync(new URL(desktop,dest)).size}
  sets.compact[name]={url:'generated/'+compact,bytes:statSync(new URL(compact,dest)).size}
}

export async function buildAssets(source,dest) {
  if(source?.protocol!=='file:' || !source.pathname.endsWith('/') ||
    dest?.protocol!=='file:' || !dest.pathname.endsWith('/generated/') || dest.href===source.href)throw Error('Invalid asset directories')
  const names=readdirSync(source).sort().map(file=>{
    if(!/^[A-Za-z]+\.(glb|json|pbr|tex|wav|exr)\.bin$/.test(file))throw Error('Unexpected asset '+file)
    return file.slice(0,-4)
  })
  if(names.length!==20)throw Error('Expected 20 packed game assets')
  mkdirSync(dest,{recursive:true})
  const sets={desktop:{},compact:{}}
  const hash=recipe()
  for(const name of names)await buildFile(name,source,dest,hash,sets)
  const used=new Set([...Object.values(sets.desktop),...Object.values(sets.compact)].map(item=>item.url))
  for(const file of readdirSync(dest)){
    if(!/^[A-Za-z]+\.[a-z0-9]+\.(desktop|compact)\.[a-f0-9]{16}\.bin$/.test(file))continue
    if(!used.has('generated/'+file))rmSync(new URL(file,dest))
  }
  return sets
}
