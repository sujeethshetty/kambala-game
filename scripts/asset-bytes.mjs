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

// Zigzag-coded triangle deltas keep adjacent indices close to zero. Process only
// tightly packed unsigned scalar views. All other GLB bytes pass through intact.
function triangleDeltas(bytes,decode) {
  if(bytes.length<28)throw Error('Incomplete GLB')
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const size=header.getUint32(12,true)
  const binary=28+size
  if(header.getUint32(8,true)!==bytes.length || binary>=bytes.length)throw Error('Invalid GLB chunks')
  const json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+size)))
  for(const attr of json.accessors){
    if(attr.type!=='SCALAR'||![5123,5125].includes(attr.componentType))continue
    const view=json.bufferViews[attr.bufferView]
    const Type=attr.componentType===5123?Uint16Array:Uint32Array
    if(view.byteStride || attr.byteOffset || view.byteLength!==Type.BYTES_PER_ELEMENT*attr.count)throw Error('Invalid index view')
    const start=bytes.byteOffset+binary+(view.byteOffset||0)
    const indices=new Type(bytes.buffer,start,attr.count)
    const shift=32-8*Type.BYTES_PER_ELEMENT
    let last=0
    for(let j=0;j<indices.length;j++){
      const x=indices[j],delta=(x-last)<<shift>>shift
      indices[j]=decode?last+((x>>>1)^-(x&1)):(delta<<1)^(delta>>31)
      last=decode?indices[j]:x
    }
  }
  return bytes
}

function textureDeltas(bytes,step,decode) {
  const pixels=(bytes.length-4)/step
  if(!Number.isInteger(pixels)||pixels<1)throw Error('Invalid texture length')
  const out=new Uint8Array(bytes.length)
  out.set(bytes.subarray(0,4))
  const source=decode?out:bytes
  for(let i=0;i<bytes.length-4;i++){
    const j=4+(i%step)*pixels+Math.floor(i/step)
    const last=i<step?0:source[4+i-step]
    if(decode)out[4+i]=bytes[j]+last
    else out[j]=bytes[4+i]-last
  }
  return out
}

// Predict the left channel and right-minus-left from their two preceding samples.
// Storing each byte plane separately keeps the 16-bit PCM exactly reversible.
function audioDeltas(bytes,decode) {
  const n=(bytes.length-44)/4
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if(!Number.isInteger(n)||n<1||view.getUint32(0)!==0x52494646||view.getUint16(20,true)!==1||
    view.getUint16(22,true)!==2||view.getUint16(34,true)!==16||view.getUint32(40,true)!==4*n)throw Error('Expected stereo 16-bit PCM')
  const out=new Uint8Array(bytes.length)
  out.set(bytes.subarray(0,44))
  const pcm=new DataView(out.buffer)
  let left=0,side=0,dl=0,ds=0
  for(let i=0;i<n;i++){
    const j=44+i,offset=44+4*i
    const a=left+dl,b=side+ds
    const l=decode?((bytes[j]|bytes[j+2*n]<<8)+a)<<16>>16:view.getInt16(offset,true)
    const s=decode?((bytes[j+n]|bytes[j+3*n]<<8)+b)<<16>>16:(view.getInt16(offset+2,true)-l)<<16>>16
    if(decode){
      pcm.setInt16(offset,l,true)
      pcm.setInt16(offset+2,l+s,true)
    }else{
      out[j]=l-a
      out[j+n]=s-b
      out[j+2*n]=(l-a)>>8
      out[j+3*n]=(s-b)>>8
    }
    dl=l-left
    ds=s-side
    left=l
    side=s
  }
  return out
}

function transform(name,bytes,decode) {
  if(!/^[A-Za-z]+\.[a-z0-9]+$/.test(name)||!(bytes instanceof Uint8Array)||!bytes.length)throw Error('Invalid game asset')
  if(name.endsWith('.glb'))return decode?triangleDeltas(unpackModel(bytes),true):packModel(triangleDeltas(new Uint8Array(bytes),false))
  if(name.endsWith('.wav'))return audioDeltas(bytes,decode)
  if(name.endsWith('.pbr'))return textureDeltas(bytes,1,decode)
  if(name.endsWith('.tex'))return textureDeltas(bytes,name==='Iris.tex'?4:3,decode)
  if(!/\.(json|exr)$/.test(name))throw Error('Unknown game asset '+name)
  return bytes.length===bytes.buffer.byteLength?bytes:new Uint8Array(bytes)
}

export function packAsset(name,bytes) {
  return transform(name,bytes,false)
}

export function unpackAsset(name,bytes) {
  return transform(name,bytes,true)
}
