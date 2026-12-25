import {createServer} from 'node:http'
import {WebSocketServer} from 'ws'
import {connectPlayer} from './socket.mjs'

export function raceServer(storeForRequest,handler=(_,response)=>response.writeHead(426).end()){
  if(typeof storeForRequest!=='function'||typeof handler!=='function')throw TypeError('Missing server handlers')
  const server=createServer(handler)
  const sockets=new WebSocketServer({server,path:'/api/race',maxPayload:512,perMessageDeflate:false,
    verifyClient:({origin,req,secure})=>{
      const protocol=secure||req.headers['x-forwarded-proto']==='https'?'https':'http'
      return origin===protocol+'://'+req.headers.host
    }
  })
  sockets.on('error',error=>console.error('Kambala server error',error.message))
  sockets.on('connection',socket=>{
    try {
      connectPlayer(socket,storeForRequest())
    } catch(error){
      console.error('Race setup failed',error.message)
      socket.send(JSON.stringify({kind:'error',message:'Online racing is unavailable. Try the solo championship.'}))
      socket.close(1011)
    }
  })
  return server
}
