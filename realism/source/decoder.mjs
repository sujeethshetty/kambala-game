import {ZSTDDecoder} from 'three/addons/libs/zstddec.module.js'
import {unpackAsset} from '../../scripts/asset-bytes.mjs'

export function decoder(){
  const zstd=new ZSTDDecoder()
  return async (name,packed)=>{
    if(!name || !packed?.byteLength)throw Error('Missing asset bytes')
    await zstd.init()
    const data=unpackAsset(name,zstd.decode(new Uint8Array(packed)))
    if(data.byteOffset || data.byteLength!==data.buffer.byteLength)throw Error('Unexpected asset range')
    return data.buffer
  }
}
