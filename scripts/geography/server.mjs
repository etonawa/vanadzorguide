import {preview} from './preview.mjs'
import {dir} from './dictionary.mjs'
import { createServer } from 'node:http'
import {matchingBundle,persist,currentEdits,template,exportFiles,viewerData,geometry} from './build.mjs'
import { validateEdits } from './edits.mjs'

const port=process.env.STREET_TEST_DIR?0:4317
let host='127.0.0.1:'+port
const monitor=preview(dir,matchingBundle)
const shell=template().replace('<script>','<script type="module">')
  .replace('/*DATA*/',"await (await fetch('/data')).json()")

function commit({previous,data}){
  validateEdits(data)
  if(data.settlementKeys!==1) throw Error('Обновите страницу для работы с отдельными улицами сёл.')
  const old=currentEdits()
  if(previous!==(old.modified??0)) throw Error('База изменилась. Обновите страницу.')
  if(!Number.isSafeInteger(data.modified)||data.modified<=previous) throw Error('Проверьте дату изменения')
  if(!data.features) data.features=old.features
  persist(data)
  setImmediate(monitor.tick)
}
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Content-Type','text/plain; charset=utf-8')
  if(req.headers.host===host){
    if(req.method==='GET'&&req.url.startsWith('/outages/')&&monitor.serve(req,res)) return
    if(req.method==='GET'&&req.url==='/'){
      res.setHeader('Content-Type','text/html; charset=utf-8')
      return res.end(shell)
    }
    if(req.method==='GET' && ['/data','/geometry'].includes(req.url)){
      res.setHeader('Content-Type','application/json; charset=utf-8')
      return res.end(JSON.stringify(req.url==='/data'?viewerData():geometry()))
    }
    if(req.method==='POST'&&['/save','/export'].includes(req.url)&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json'){
      try{
        let body=''
        req.setEncoding('utf8')
        for await(const chunk of req){
          body+=chunk
          if(body.length>2_000_000) throw Error('Слишком большой файл')
        }
        if(req.url==='/export'){
          exportFiles()
          return res.end('Обновлены HTML, CSV, JSON и GeoJSON')
        }
        commit(JSON.parse(body))
        return res.end('OK')
      }catch(e){
        res.statusCode=400
        return res.end(e.message)
      }
    }
  }
  res.statusCode=404
  res.end()
})
server.listen(port,'127.0.0.1',()=>{
  host='127.0.0.1:'+server.address().port
  console.log('http://'+host+'/')
  process.send?.(host)
})
