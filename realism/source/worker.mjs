import {decoder} from './decoder.mjs'

function listen(scope){
  const decode=decoder()
  scope.onmessage=async ({data})=>{
    try{
      const bytes=await decode(data.name,data.packed)
      scope.postMessage({bytes},[bytes])
    }catch(error){
      scope.postMessage({error:String(error)})
    }
  }
}

listen(self)
