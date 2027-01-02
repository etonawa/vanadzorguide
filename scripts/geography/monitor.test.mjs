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
  assert.deepEqual(current(),[])
  assert.equal(inspect.prepare('SELECT count(*) n FROM outages').get().n,1)
  ingest([{...row,cancelled:true}])
  assert.deepEqual(current(),[])
  ingest([row,{...row,utility:'electricity',start:'12:30',end:null}])
  assert.equal(current().length,2)
  ingest([],now+3600000)
  assert.equal(current().length,1)
  assert.equal(current()[0].end,null)
  ingest([],now+5400000)
  assert.equal(current().length,0)
  assert.deepEqual(inspect.prepare('PRAGMA foreign_key_check').all(),[])
})
test('invalid ends use utility-specific estimates and overnight schedules stay intact',t=>{
  const {row,ingest,current,inspect,now}=scenario(t)
  const input=['electricity','water','gas'].map(utility=>({...row,utility,start:'12:00',end:'11:55'}))
  ingest([...input,{...row,id:'overnight',end_date:'2027-01-03',end:'01:00'}])
  for(const r of current().filter(r=>r.end===null))
    assert.equal(r.expires,now+(r.utility==='electricity'?1:4)*3600000)
  assert.equal(inspect.prepare("SELECT count(*) n FROM outages WHERE end IS NULL AND payload->>'$.end' IS NULL").get().n,3)
  ingest([],now+3600000)
  assert.deepEqual(current().map(r=>r.utility).sort(),['gas','gas','water'])
  ingest([],now+4*3600000)
  assert.deepEqual(current().map(r=>r.end),[Date.parse('2027-01-03T01:00:00+04:00')])
})
test('undated live notices keep their first Armenia date across restarts',t=>{
  const {row,ingest,current,restart}=scenario(t)
  const now=Date.parse('2027-01-02T20:05:00Z')
  const item={...row,date:null,start:'00:01',end:null}
  ingest([item],now)
  assert.equal(current()[0].start,Date.parse('2027-01-03T00:01:00+04:00'))
  restart()
  assert.equal(ingest([item],now+86400000).matched,0)
  assert.deepEqual(current(),[])
})
test('selective replay for alias changes and display-only edits',t=>{
  const {row,ingest,bundle,current}=scenario(t)
  ingest([row,{...row,id:'def',area:'Նոր փողոց'}])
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
test('older revisions cannot replace a later schedule within a batch or after restart',t=>{
  const {row,ingest,restart,current,now}=scenario(t)
  const old={...row,published:'2027-01-02T10:00:00+04:00'}
  ingest([{...old,revisedAt:'2027-01-02T11:00:00+04:00',end:'14:00'},old])
  restart()
  assert.equal(ingest([old]).matched,0)
  assert.equal(current()[0].end,now+7200000)
})
test('city-only ENA notices have no district and gas notices require streets',t=>{
  const {row,ingest,current,inspect}=scenario(t)
  ingest([{...row,utility:'electricity',area:'ք.ՎԱՆԱՁՈՐ, 37'},
    {...row,area:'«Բաթումի անվան դպրոց»'}])
  assert.equal(current().length,1)
  const [city]=current()
  assert.equal(city.city,'Ванадзор')
  assert.deepEqual(city.zones,[])
  assert.deepEqual(city.streets,[])
  assert.equal(inspect.prepare("SELECT status FROM outages WHERE utility='gas'").get().status,'Пропущено')
})
test('held notices cannot produce street hits or appear in the current snapshot',t=>{
  const {row,ingest,inspect,current}=scenario(t)
  ingest([{...row,hold:true,investigation:'Проверить адрес'}])
  assert.equal(inspect.prepare('SELECT status FROM outages').get().status,'На проверке')
  assert.equal(inspect.prepare('SELECT count(*) n FROM outage_streets').get().n,0)
  assert.deepEqual(current(),[])
  ingest([row])
  assert.deepEqual(current()[0].streets,[1])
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
  assert.equal(snapshot.outages.filter(r=>r.start===Date.parse('2099-03-03T11:00:00+04:00')).length,1)
  assert.ok(!JSON.stringify(snapshot).includes('private'))
  assert.equal((await fetch(origin+path,{headers:{'If-None-Match':first.headers.get('etag')}})).status,304)
  assert.equal((await get('/outages/outages.sqlite')).status,404)
  assert.match((await get('/outages/streets-'+snapshot.directory+'.json')).headers.get('cache-control'),/immutable/)
})
