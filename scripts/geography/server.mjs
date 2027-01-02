import { createServer } from 'node:http'
import { existsSync,readFileSync,writeFileSync,renameSync,unlinkSync } from 'node:fs'
import {persist} from './build.mjs'
import { validateEdits } from './edits.mjs'

const host='127.0.0.1:4317'
const dir='exports/streets/', file=dir+'edits.json'

function commit({previous,data}){
  validateEdits(data)
  if(data.settlementKeys!==1) throw Error('Обновите страницу для работы с отдельными улицами сёл.')
  const old=existsSync(file)?readFileSync(file):null
  if(previous!==(old?JSON.parse(old).modified??0:0)) throw Error('База изменилась. Обновите страницу.')
  if(!Number.isSafeInteger(data.modified)||data.modified<=previous) throw Error('Проверьте дату изменения')
  if(!data.features) data.features=JSON.parse(old).features
  writeFileSync(file+'.tmp',JSON.stringify(data,null,2))
  renameSync(file+'.tmp',file)
  try{persist(data)}catch(e){
    if(old) writeFileSync(file,old)
    else unlinkSync(file)
    console.error(e)
    throw Error('Не удалось обновить базу. Проверьте журнал сервера.')
  }
}
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Content-Type','text/plain; charset=utf-8')
  if(req.headers.host===host){
    if(req.method==='GET'&&req.url==='/'){
      res.setHeader('Content-Type','text/html; charset=utf-8')
      return res.end(readFileSync(dir+'index.html'))
    }
    if(req.method==='POST'&&req.url==='/save'&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json'){
      try{
        let body=''
        req.setEncoding('utf8')
        for await(const chunk of req){
          body+=chunk
          if(body.length>2_000_000) throw Error('Слишком большой файл')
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
server.listen(4317,'127.0.0.1',()=>console.log('http://'+host+'/'))
