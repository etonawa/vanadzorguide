import {sandbox} from './fixtures.mjs'
import { DatabaseSync } from 'node:sqlite'
import { statSync,unlinkSync,rmdirSync,readdirSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const dir=sandbox('geo-benchmark')
process.env.STREET_TEST_DIR=dir
const base='exports/streets/'
let calls=0,returned=0,written=0
const proto=DatabaseSync.prototype
const prepare=proto.prepare,exec=proto.exec
proto.exec=function(sql){calls++;return exec.call(this,sql)}
proto.prepare=function(sql){
  const stmt=prepare.call(this,sql)
  for(const method of ['run','get','all']){
    const orig=stmt[method]
    stmt[method]=function(...args){
      const result=orig.apply(this,args)
      calls++
      if(method==='run'&&/^(INSERT|UPDATE|DELETE)/i.test(sql.trim())) written+=result.changes
      else if(method==='all'&&/^INSERT/i.test(sql.trim())) written+=result.length
      else if(method!=='run') returned+=method==='all'?result.length:Number(!!result)
      return result
    }
  }
  return stmt
}
let start=performance.now()
function report(stage){
  console.log({stage,ms:Math.round(performance.now()-start),calls,returned,written,peakMB:Math.round(process.resourceUsage().maxRSS/1024)})
  calls=returned=written=0
  start=performance.now()
}
const {persist,archiveInput,viewerData,matchingBundle}=await import('./build.mjs')
report('build')
const check=new DatabaseSync(dir+'inventory.sqlite')
check.prepare('ATTACH ? AS baseline').run(base+'inventory.sqlite')
for(const table of ['streets','objects','mentions','zones','notices']){
  for(const [a,b] of [['main','baseline'],['baseline','main']]){
    const diff=check.prepare('SELECT * FROM '+a+'.'+table+' EXCEPT SELECT * FROM '+b+'.'+table+' LIMIT 1').get()
    if(diff) throw Error('Difference in '+table+' '+a+' '+JSON.stringify(diff).slice(0,120))
  }
}
const {openMonitor}=await import('./monitor.mjs')
const bundle=matchingBundle()
const monitor=openMonitor(dir)
console.log('editor payload',Buffer.byteLength(JSON.stringify(viewerData())))
calls=returned=written=0
start=performance.now()
console.log(monitor.ingest(archiveInput,bundle))
report('archive import')
console.log(monitor.ingest(archiveInput,bundle))
if(calls) throw Error('Unchanged cycle touched SQLite')
report('unchanged feed')
monitor.close()
check.prepare('ATTACH ? AS live').run(dir+'outages.sqlite')
check.prepare('ATTACH ? AS catalog').run(dir+'dictionary.sqlite')
const expected='SELECT street,notice FROM mentions'
const actual='SELECT i.source_key,o.source_id FROM live.outage_streets l JOIN live.outages o ON o.id=l.outage JOIN catalog.identities i ON i.id=l.street'
for(const [a,b] of [[expected,actual],[actual,expected]]){
  const diff=check.prepare(a+' EXCEPT '+b+' LIMIT 1').get()
  if(diff) throw Error('Live matcher differs '+JSON.stringify(diff))
}
const mismatch=check.prepare('SELECT n.id FROM notices n LEFT JOIN live.outages o ON n.id=o.source_id WHERE n.status IS NOT o.status OR n.unresolved IS NOT o.unresolved').all()
if(mismatch.length) throw Error('Coverage mismatch '+JSON.stringify(mismatch))
check.close()
const {editorState,closeDictionary}=await import('./dictionary.mjs')
const data=editorState()
console.log('bytes',Object.fromEntries(readdirSync(dir).map(name=>[name,statSync(dir+name).size])))
const key=Object.keys(data.changes)[0]
for(let i=0;i<3;i++){
  data.modified++
  data.changes[key].reviewed=!!(i%2)
  calls=returned=written=0
  start=performance.now()
  persist(structuredClone(data))
  report('save')
  if(!isDeepStrictEqual(editorState(),data)) throw Error('Save mismatch')
}
data.modified++
data.changes[key].ru=['Тестовое имя']
data.changes[key].zones=['Тестовый район']
persist(structuredClone(data))
const readback=matchingBundle()
if(!readback.directory.some(s=>s.name==='Тестовое имя'&&s.zones.includes('Тестовый район'))) throw Error('Stale directory')
if(!isDeepStrictEqual(editorState(),data)) throw Error('Edit lost')
closeDictionary()
unlinkSync(dir+'monitor/outages.sqlite')
rmdirSync(dir+'monitor')
for(const file of readdirSync(dir)) unlinkSync(dir+file)
rmdirSync(dir)
