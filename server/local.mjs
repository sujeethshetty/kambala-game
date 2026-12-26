import {networkInterfaces} from 'node:os'
import {createReadStream} from 'node:fs'
import {pipeline} from 'node:stream'
import {execFile} from 'node:child_process'
import {raceServer} from './http.mjs'
import {memoryStore} from './memory.mjs'

export function localAddress(share,devices=networkInterfaces()){
  if(typeof share!=='boolean' || !devices)throw TypeError('Missing network selection')
  if(!share)return '127.0.0.1'
  const privateIP=/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
  for(const [name,interfaces] of Object.entries(devices)){
    if(!/^en\d+$/.test(name))continue
    const ip=interfaces.find(i=>!i.internal && i.family==='IPv4' && privateIP.test(i.address))
    if(ip)return ip.address
  }
  throw Error('Join a private Wi-Fi network first, or choose this Mac only.')
}

export function serveGame(req,res){
  if(!req?.url || !res?.writeHead)throw TypeError('Missing game request')
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end()
  const path=req.url.split('?')[0]
  const file=path==='/'?'/index.html':path
  const types={'/index.html':'text/html; charset=utf-8','/game.js':'text/javascript','/decode.js':'text/javascript',
    '/Kambala.svg':'image/svg+xml','/Kambala.mp4':'video/mp4','/banks.jpg':'image/jpeg','/yoke.jpg':'image/jpeg'}
  const asset=/^\/generated\/[A-Za-z]+\.[a-z0-9]+\.(desktop|compact)\.[0-9a-f]{16}\.bin$/.test(file)
  const type=asset?'application/octet-stream':types[file]
  if(!type)return res.writeHead(404).end()
  const url=new URL('../dist'+file,import.meta.url)
  const stream=createReadStream(url)
  stream.once('error',error=>{
    if(!res.headersSent)res.writeHead(error.code==='ENOENT'?404:500).end()
  })
  stream.once('open',()=>{
    res.writeHead(200,{'Content-Type':type,'Cache-Control':asset?'public, max-age=31536000, immutable':'no-cache','X-Content-Type-Options':'nosniff'})
    if(req.method==='HEAD'){
      stream.destroy()
      return res.end()
    }
    pipeline(stream,res,error=>{
      if(error && error.code!=='ERR_STREAM_PREMATURE_CLOSE')console.error('Game file transfer failed',error.message)
    })
  })
}

function launch(share){
  const host=localAddress(share)
  const rooms=memoryStore()
  const server=raceServer(()=>rooms,serveGame)
  server.on('error',()=>{process.exitCode=1})
  server.listen(0,host,()=>{
    const url='http://'+host+':'+server.address().port+'/'
    console.log('Kambala is running at',url)
    console.log(share?'Share the invitation with a friend on this Wi-Fi.':'Open the invitation in a second browser on this Mac.')
    console.log('Keep this window open. Press Control-C to stop hosting.')
    execFile('/usr/bin/open',[url],error=>{
      if(error)console.error('Could not open the browser. Open the address above.',error.message)
    })
  })
}

if(import.meta.main)launch(process.argv.includes('--lan'))
