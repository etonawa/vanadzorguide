import {sandbox} from './fixtures.mjs'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {existsSync,writeFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync,readdirSync,rmdirSync,unlinkSync } from 'node:fs'
import { openMonitor } from './monitor.mjs'
import { digest } from './match.mjs'

function scenario(t){
  const dir=sandbox('monitor',false)
  const bundle={
    format:1,rules:Object.fromEntries('excluded_names excluded_locations notice_reviews extra_excerpts notice_districts landmarks district_patterns direct_districts aliases street_patterns ignored_fragments'.split(' ').map(n=>[n,[]])),
    entries:[{id:1,key:'a',village:'',patterns:['(?:^| )(բաթումի)(?= |$)']}],
    directory:[{id:1,name:'Батуми',zones:['Кентрон']}],districts:{'Кентрон':1}
  }
  let monitor=openMonitor(dir)
  const inspect=new DatabaseSync(dir+'outages.sqlite',{readOnly:true})
  t.after(()=>{
    monitor.close()
    inspect.close()
    for(const f of readdirSync(dir)) unlinkSync(dir+f)
    rmdirSync(dir)
  })
  const now=Date.parse('2027-01-02T12:00:00+04:00')
  return {bundle,now,inspect,
    row:{id:'abc',utility:'gas',area:'Բաթումի',raw:'private',date:'2027-01-02',start:'11:00',end:'13:00'},
    ingest:(rows,time=now)=>monitor.ingest(rows,{...bundle,version:digest(bundle)},time),
    restart(){monitor.close();monitor=openMonitor(dir)},
    current:()=>JSON.parse(readFileSync(dir+'current.json')).outages}
}
test('deduplicate, replace links, cancel, expire and restart',t=>{
  const {row,ingest,inspect,current,restart,now}=scenario(t)
  assert.equal(ingest([row,row]).matched,1)
  assert.deepEqual(current()[0].zones,['Кентрон'])
  assert.ok(!JSON.stringify(current()).includes('private'))
  assert.deepEqual(ingest([row]),{matched:0,published:false})
  restart()
  assert.equal(ingest([row]).matched,0)
  assert.equal(ingest([{...row,area:'Այլ'}]).matched,1)
  assert.deepEqual(current()[0].streets,[])
  assert.equal(inspect.prepare('SELECT count(*) n FROM outages').get().n,1)
  ingest([{...row,cancelled:true}])
  assert.deepEqual(current(),[])
  ingest([row,{...row,utility:'electricity',end:null}])
  assert.equal(current().length,2)
  ingest([],now+3600000)
  assert.equal(current().length,1)
  assert.equal(current()[0].end,null)
  ingest([],now+86400000)
  assert.equal(current().length,0)
  assert.deepEqual(inspect.prepare('PRAGMA foreign_key_check').all(),[])
})
test('selective replay for alias changes and display-only edits',t=>{
  const {row,ingest,bundle,current}=scenario(t)
  ingest([row,{...row,id:'def',area:'Նոր'}])
  bundle.entries[0].patterns.push('(?:^| )(նոր)(?= |$)')
  assert.equal(ingest([]).matched,1)
  assert.deepEqual(current()[1].streets,[1])
  bundle.directory[0].zones=['Димац']
  assert.equal(ingest([]).matched,0)
  assert.deepEqual(current()[0].zones,['Димац'])
  bundle.entries[0].patterns.pop()
  assert.equal(ingest([]).matched,1)
  assert.deepEqual(current()[1].streets,[])
  bundle.rules.excluded_locations.push({name:'Բաթումի'})
  assert.equal(ingest([]).matched,2)
  assert.equal(current().length,1)
})
test('reject incomplete batches before writing',t=>{
  const {row,ingest,inspect}=scenario(t)
  assert.throws(()=>ingest([row,{...row,id:'bad',start:'invalid'}]))
  assert.equal(inspect.prepare('SELECT count(*) n FROM outages').get().n,0)
  assert.equal(ingest([row]).matched,1)
})
test('local editor, lazy map, export, feed and HTTP cache',{skip:!existsSync('exports/streets/monitor/outages.sqlite'),timeout:30000},async t=>{
  const dir=sandbox('editor')
  const child=fork('scripts/geography/server.mjs',{env:{...process.env,STREET_TEST_DIR:dir}})
  t.after(async()=>{
    if(child.exitCode===null){
      const closed=once(child,'exit')
      child.kill()
      await closed
    }
    for(const path of [dir+'monitor/',dir]){
      if(!existsSync(path)) continue
      for(const file of readdirSync(path)) unlinkSync(path+file)
      rmdirSync(path)
    }
  })
  const [host]=await Promise.race([once(child,'message'),once(child,'exit').then(()=>{throw Error('Server stopped')})])
  const origin='http://'+host
  const get=path=>fetch(origin+path)
  const post=(path,body)=>fetch(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const html=await (await get('/')).text()
  assert.ok(!html.includes('/*DATA*/'))
  const {initial:data,streets}=await (await get('/data')).json()
  const street=streets.find(s=>s.objects.length)
  assert.equal(street.objects[0].geometry,undefined)
  assert.ok((await (await get('/geometry')).json())[street.key][0].geometry)
  const exports=['index.html','streets.csv','edits.json','matcher.json','neighbourhoods.geojson']
  for(const file of exports) assert.equal(existsSync(dir+file),false,file)
  const previous=data.modified
  data.modified++
  data.changes[street.key]={...data.changes[street.key],ru:['Тестовая улица']}
  writeFileSync(dir+'incoming.json',JSON.stringify([{id:'fixture',date:'2099-03-03',start:'11:00',end:'12:00',raw:'private',area:'Բաթումի',utility:'gas'}]))
  const save=await post('/save',{previous,data})
  assert.equal(save.status,200,await save.text())
  assert.equal((await post('/save',{previous,data})).status,400)
  const reload=await (await get('/data')).json()
  assert.equal(reload.streets.find(s=>s.key===street.key).ru[0],'Тестовая улица')
  for(const file of exports) assert.equal(existsSync(dir+file),false,file)
  assert.equal((await post('/export',{})).status,200)
  for(const file of exports) assert.ok(existsSync(dir+file),file)
  assert.ok(readFileSync(dir+'index.html','utf8').includes('Тестовая улица'))
  const path='/outages/current.json'
  const first=await get(path)
  const snapshot=await first.json()
  assert.equal(snapshot.outages.length,1)
  assert.ok(!JSON.stringify(snapshot).includes('private'))
  assert.equal((await fetch(origin+path,{headers:{'If-None-Match':first.headers.get('etag')}})).status,304)
  assert.equal((await get('/outages/outages.sqlite')).status,404)
  assert.match((await get('/outages/streets-'+snapshot.directory+'.json')).headers.get('cache-control'),/immutable/)
})
