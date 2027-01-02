import { existsSync,readFileSync,statSync } from 'node:fs'
import { digest } from './match.mjs'
import { openMonitor } from './monitor.mjs'

// A single writer owns the ingestion cache. The visitor route serves files only.
export function preview(dir,matchingBundle){
  const root=dir+'monitor/'
  const monitor=openMonitor(root)
  let last,error
  const cache=new Map()
  function refresh(){
    const inbox=dir+'incoming.json'
    const stamp=existsSync(inbox)?statSync(inbox,{bigint:true}).mtimeNs:null
    let inputs=[]
    if(stamp!==last){
      const feed=existsSync(inbox)?JSON.parse(readFileSync(inbox)):[]
      if(!Array.isArray(feed)) throw Error('Expected an array in incoming.json')
      inputs=feed
    }
    monitor.ingest(inputs,matchingBundle())
    last=stamp
    error=null
  }
  function tick(){
    try{refresh()}catch(e){error=e;console.error('Ошибка обновления отключений',e)}
  }
  tick()
  const timer=setInterval(tick,300000)
  timer.unref()
  return {tick,close(){clearInterval(timer);monitor.close()},serve(req,res){
    const asset=req.url.slice('/outages/'.length)
    const immutable=/^(streets|neighborhoods)-[a-f0-9]{64}\.json$/.test(asset)
    if(!immutable&&!['','current.json','statistics.json'].includes(asset)) return false
    const path=asset?root+asset:new URL('./monitor.html',import.meta.url)
    if(!existsSync(path)||(error&&asset==='current.json')){
      res.writeHead(503)
      res.end('Данные временно недоступны')
      return true
    }
    const stamp=statSync(path,{bigint:true}).mtimeNs
    let item=cache.get(asset)
    if(item?.stamp!==stamp){
      const body=readFileSync(path,'utf8')
      item={stamp,body,etag:'"'+digest(body)+'"'}
      cache.set(asset,item)
    }
    res.setHeader('Content-Type',asset?'application/json; charset=utf-8':'text/html; charset=utf-8')
    res.setHeader('Cache-Control',immutable?'public,max-age=31536000,immutable':'no-cache')
    res.setHeader('ETag',item.etag)
    if(req.headers['if-none-match']===item.etag) res.writeHead(304).end()
    else res.end(item.body)
    return true
  }}
}
