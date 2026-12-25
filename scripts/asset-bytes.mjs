// Each GLB is aligned to 32-bit words. Grouping like byte positions helps
// compression without rounding any coordinates, colours or joint weights.
export function packModel(bytes) {
  if(!(bytes instanceof Uint8Array) || !bytes.length || bytes.length%4)throw Error('Invalid GLB length')
  const packed=new Uint8Array(bytes.length)
  let offset=0
  for(let lane=0;lane<4;lane++){
    for(let i=lane;i<bytes.length;i+=4)packed[offset++]=bytes[i]
  }
  return packed
}

export function unpackModel(packed) {
  if(!(packed instanceof Uint8Array) || !packed.length || packed.length%4)throw Error('Invalid packed model')
  const bytes=new Uint8Array(packed.length)
  let offset=0
  for(let lane=0;lane<4;lane++){
    for(let i=lane;i<bytes.length;i+=4)bytes[i]=packed[offset++]
  }
  if(new DataView(bytes.buffer).getUint32(0,true)!==0x46546c67)throw Error('Invalid GLB signature')
  return bytes
}
