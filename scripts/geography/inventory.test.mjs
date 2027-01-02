import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { locator } from './zones.mjs'
import { exclusion,matcher,normalize,directZones,notices } from './notices.mjs'
import { validateRing,migrateKeys } from './edits.mjs'
import { addressGroups,streetIdentity } from './settlements.mjs'
import { align, shareEdges } from './align.mjs'
import { checkMap } from './check-map.mjs'
import { mkdtempSync,writeFileSync,unlinkSync,rmdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

test('rejects self-intersection, repeated vertices and open contours',()=>{
  assert.throws(()=>validateRing([[0,0],[1,1],[1,0],[0,1],[0,0]]),/пересекает/)
  assert.throws(()=>validateRing([[0,0],[0,1],[0,1],[0,0]]),/совпадают/)
  assert.throws(()=>validateRing([[0,0],[1,0],[1,1],[0,1]]),/замкните/)
})

function rectangle(name,x1,x2) {
  return {properties:{name},geometry:{type:'Polygon',coordinates:[[[x1,40.79],[x2,40.79],[x2,40.81],[x1,40.81],[x1,40.79]]]}}
}
test('nearby corners and intermediate bends form one shared boundary',()=>{
  const input=[rectangle('A',44.45,44.5),rectangle('B',44.5001,44.52)]
  input[0].geometry.coordinates[0].splice(2,0,[44.50012,40.8])
  const snapped=align(input,35)
  assert.equal(snapped.changes.length,2)
  const result=shareEdges(snapped.features,16)
  assert.equal(result.added.length,1)
  assert.equal(checkMap(result.features).shared,2)
  assert.equal(align(result.features,35).changes.length,0)
  assert.equal(shareEdges(result.features,16).added.length,0)
  assert.equal(input[1].geometry.coordinates[0][0][0],44.5001)
})
test('crossings and overlapping zones between vertices',()=>{
  const locate=locator([rectangle('a',44.45,44.51),rectangle('b',44.50,44.52)])
  const p=locate([[44.46,40.8],[44.53,40.8]])
  assert.deepEqual(p.zones,['a','b'])
  assert.ok(p.near && p.overlap && p.outside)
  assert.equal(locate([[44.4501,40.8]]).near,true)
  assert.equal(locate([[44.48,40.8]]).near,false)
})
test('distinguishes numbered streets and lanes',()=>{
  const re=matcher('Քոթեջ 1-ին փողոց')
  assert.ok(re.test(normalize('Քոթեջ 1 փ.')))
  assert.ok(!re.test(normalize('Քոթեջ 10 փ.')))
  assert.ok(!matcher('Ներսիսյան նրբանցք').test(normalize('Ներսիսյան փողոց')))
})
test('ENA 02.01.2027 12:14 excludes Pushkin Pass without suppressing city streets',()=>{
  const check=area=>exclusion({utility:'electricity',area})
  assert.equal(check('ք.ՎԱՆԱՁՈՐ, ՊՈՒՇԿԻՆԻ լեռնանցկ'),'Пушкинский перевал')
  assert.equal(check('Ք. Վանաձոր, Պուշկինի լեռնանցք'),'Пушкинский перевал')
  assert.equal(check('ք.ՎԱՆԱՁՈՐ, ՊՈՒՇԿԻՆԻ փողոց'),null)
  assert.equal(check('ք.ՎԱՆԱՁՈՐ, ՊՈՒՇԿԻՆԻ լեռնանցկ, Աղայան փողոց'),null)
})
test('shared exclusions across providers, including aliases and mixed locations',()=>{
  for(const utility of ['water','gas','electricity']){
    for(const area of ['Պուշկինի լեռնանցք','ՊՈՒՇԿԻՆԻ լեռնանցկ','Пушкинский перевал']){
      assert.equal(exclusion({utility,area}),'Пушкинский перевал')
      assert.equal(exclusion({utility,area:area+', Պուշկինի փողոց'}),null)
      assert.equal(matcher(area),null)
    }
    assert.equal(exclusion({utility,area:'Տ-5-43, Պուշկինի լեռնանցք'}),'Տ-5-43, Пушкинский перевал')
    for(const name of ['Տ-5-45','Տ-5-43']){
      assert.equal(exclusion({utility,area:'ք.ՎԱՆԱՁՈՐ, '+name.toUpperCase()}),name)
      assert.equal(exclusion({utility,area:name+', Աղայան փողոց'}),null)
      assert.equal(matcher(name),null)
    }
    assert.equal(exclusion({utility,area:'Տ–5–45 և Տ-5-43'}),'Տ-5-45, Տ-5-43')
    assert.equal(exclusion({utility,area:'Տ-5-450'}),null)
  }
})
const local=existsSync('exports/streets/inventory.sqlite')
test('same numbered street in two villages is matched within each location only',()=>{
  const name='3-րդ փողոց'
  const resolve=(village,scope='')=>streetIdentity(name,scope,[village]).key
  assert.notEqual(resolve('Гугарк'),resolve('Дарпас'))
  assert.equal(resolve('Дарпас','Ванадзор'),'3 փողոց')
  assert.equal(resolve('Гугарк','Гугарк'),resolve('Гугарк'))
  const matches=text=>addressGroups(text).filter(g=>g.village&&matcher(name).test(g.text)).map(g=>g.village)
  assert.deepEqual(matches('գ.Գուգարք, 3-րդ փողոց, Դարպաս գյուղի 3-րդ փողոց'),['Гугарк','Дарпас'])
  assert.deepEqual(matches('գ.Դարպաս 3-րդ փողոց, ք.Վանաձոր 3-րդ փողոց'),['Дарпас'])
  assert.deepEqual(matches('3-րդ փողոց'),[])
  assert.deepEqual(matches('գ.Գուգարք Քոթեջ 3 փ.'),[])
  assert.deepEqual(matches('«Տարոն-3» թաղամասի Դարպաս 2 և Դարպաս 3'),[])
})
test('migrate only the intended review and do not duplicate it on subsequent loads',()=>{
  const streets=['Дарпас','Гугарк'].map(village=>({key:'3 փողոց / '+village,village,legacy:['3 փողոց'],objects:[{zones:[village]}]}))
  const data={changes:{'3 փողոց':{zones:['Гугарк'],reviewed:true}}}
  migrateKeys(data,streets)
  migrateKeys(data,streets)
  assert.deepEqual(Object.keys(data.changes),['3 փողոց / Гугарк'])
  assert.throws(()=>migrateKeys({changes:{'3 փողոց':{reviewed:true}}},streets),/Неоднозначные/)
})
test('new notice IDs use the local wording, not past review decisions',{skip:!local},()=>{
  const areas=['ԱՐՑԱԽԻ ՊՈՒՐԱԿԻՆ հարակից շենքեր','(Հին եկեղեցուց մինչեւ Թթու ջուր)',
    'Երևան Սիթի','Կարմիր Խաչ','Էներգետիկ հարթակներ','Մեքենաշինարարների','գ.Գուգարք Արցախի պուրակին']
  const rows=notices(areas.map((area,i)=>({area,id:'new'+i,raw:area+' Արցախի պուրակին'})),'tmp/outages26')
  assert.deepEqual(rows.slice(0,areas.length).map(r=>r.landmarks.map(l=>l.key)),
    [['մհեր մկրտչյանի փողոց'],['բոշյան փողոց'],[],[],[],[],[]])
  assert.equal(rows[4].status,'Архив')
  assert.deepEqual(rows[5].zones,['Тарон'])
})
test('local archive exclusions, geographic context and integrity',{skip:!local},()=>{
  const db=new DatabaseSync('exports/streets/inventory.sqlite',{readOnly:true})
  const query=q=>db.prepare(q).all()
  assert.equal(query('PRAGMA integrity_check')[0].integrity_check,'ok')
  assert.equal(query('PRAGMA foreign_key_check').length,0)
  assert.equal(query("select * from mentions where notice='h179845-1'").length,0)
  assert.equal(query("select status from notices where id='e1'")[0].status,'Пушкинский перевал · исключено')
  assert.equal(query("select * from mentions where notice='e1'").length,0)
  const links=id=>db.prepare('select street from mentions where notice=? order by street').all(id).map(r=>r.street)
  assert.deepEqual(links('v11965'),['կարեն դեմիրճյան 1 նրբանցք','կարեն դեմիրճյան փողոց'])
  assert.deepEqual(links('g955-2'),['խնձորուտ 1 փողոց','խնձորուտ 2 փողոց'])
  assert.deepEqual(links('v12224'),['թևոսյան նրբանցք','թևոսյան փողոց','նարեկացի փողոց'])
  assert.deepEqual(links('h179897-1'),['տիգրան մեծի պողոտա'])
  assert.deepEqual(links('g875-1'),['նարեկացի փողոց'])
  assert.deepEqual(links('g1101-1'),['տարոն-4'])
  assert.deepEqual(links('e20'),[])
  assert.deepEqual(directZones('Մեքենաշինարարների'),['Тарон'])
  assert.deepEqual(directZones('Կարմիր Խաչ'),[])
  assert.deepEqual(links('aurora-0313'),['մհեր մկրտչյանի փողոց'])
  assert.deepEqual(links('h186074-1'),['բոշյան փողոց'])
  assert.equal(query("select zones from notices where id='g947-2'")[0].zones,'[]')
  assert.equal(query("select zones from notices where id='g947-1'")[0].zones,'["Тарон"]')
  assert.equal(query("select zones from notices where id='e20'")[0].zones,'["Варданлу, Хндзорут, Шаумян"]')
  assert.deepEqual(links('h184459-1'),[])
  assert.equal(query("select status from notices where id='h184459-1'")[0].status,'Пропущено')
  assert.equal(query("select villages from notices where id='g845-1'")[0].villages,'[]')
  assert.equal(query("select * from mentions where notice='v12455' and street like 'քոթեջ %'").length,2)
  assert.equal(query("select * from streets where candidate is not null and flags!='[]'").length,0)
  assert.ok(query("select * from notices where id='v15104'").length)
  db.close()
})
function viewer(fetch){
  const html=readFileSync('exports/streets/index.html','utf8')
  class Element {
    value='';selectedIndex=0;classList={add(){},remove(){}}
    add(){} replaceChildren(){this.firstElementChild=null}
    append(b){this.firstElementChild??=b}
    click(){this.onclick()}
    clientWidth=900;clientHeight=500
    showModal(){} close(){} setAttribute(){} focus(){}
  }
  const nodes={}
  const el=id=>nodes[id]??=new Element()
  const document={getElementById:el,createElement:()=>new Element(),querySelector:()=>null}
  // Give the simulated editor its own three pending streets, independent of live reviews.
  const fixture=fetch?`
    streets.forEach((s,i)=>{
      initial.changes[s.key]={...initial.changes[s.key],reviewed:i>=3}
      s.reviewed=i>=3
    })
    updateLists()
  `:''
  const run=new Function('document','Option','globalThis','window','fetch',html.split('<script>')[1].split('</script>')[0]+fixture)
  run(document,Element,fetch?{location:{origin:'http://127.0.0.1:4317'}}:{},{addEventListener(){}},fetch)
  return el
}
test('rapid reviews advance immediately, queue snapshots and retry failures',{skip:!local},async()=>{
  const requests=[]
  const el=viewer((url,opts)=>new Promise(resolve=>requests.push({...JSON.parse(opts.body),resolve})))
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  el('filter').selectedIndex=8
  el('filter').oninput()
  const first=el('detail').innerHTML
  el('review').click()
  assert.notEqual(el('detail').innerHTML,first)
  el('review').click()
  el('review').click()
  assert.equal(el('count').textContent,'Найдено 0')
  assert.equal(el('detail').textContent,'Нет совпадений')
  const selected=el('detail').innerHTML
  assert.equal(requests.length,1)
  requests[0].resolve({ok:true})
  await tick()
  assert.equal(requests.length,2)
  assert.equal(requests[1].previous,requests[0].data.modified)
  const count=r=>Object.values(r.data.changes).filter(e=>e.reviewed).length
  assert.equal(count(requests[1]),count(requests[0])+2)
  requests[1].resolve({ok:false,text:async()=>'test'})
  await tick()
  assert.equal(el('retry').hidden,false)
  el('retry').click()
  assert.deepEqual(requests[2].data,requests[1].data)
  requests[2].resolve({ok:true})
  await tick()
  assert.equal(el('state').textContent,'Сохранено в базе')
  assert.equal(el('detail').innerHTML,selected)
})
test('offline viewer renders filters, map and notice text',{skip:!local},()=>{
  const el=viewer()
  assert.match(el('plot').innerHTML,/<svg/)
  el('editStreet').click()
  assert.ok(el('native').value)
  el('boundaries').click()
  assert.match(el('handles').innerHTML,/data-point/)
  el('addArea').click()
  assert.equal(el('points').textContent,'Вершин · 0')
  el('undo').click()
  assert.match(el('handles').innerHTML,/data-edge/)
  el('zoom').click()
  el('query').value='v12455'
  el('query').oninput()
  assert.match(el('detail').innerHTML,/Քոթեջ/)
  el('query').value=''
  for(let i=1;i<=6;i++){
    el('filter').selectedIndex=i
    el('filter').oninput()
    if(i===4) assert.equal(el('count').textContent,'Найдено 0')
    else assert.ok(el('list').firstElementChild)
  }
  for(const reason of ['Спитак','Пушкинский перевал']){
    el('query').value=reason
    el('query').oninput()
    assert.ok(el('detail').innerHTML.includes(reason))
  }
  el('filter').selectedIndex=10
  el('query').value='h180094-2'
  el('query').oninput()
  assert.match(el('detail').innerHTML,/Базум/)
  el('filter').selectedIndex=11
  el('query').value=''
  el('query').oninput()
  assert.equal(el('count').textContent,'Найдено 4')
})

test('rebuild preserves names, manual districts and edited GeoJSON',{skip:!local},t=>{
  const dir=mkdtempSync('tmp/inventory-test-')+'/'
  t.after(()=>{
    for(const name of ['edits.json','neighbourhoods.geojson','index.html','inventory.sqlite','streets.csv']){
      if(existsSync(dir+name)) unlinkSync(dir+name)
    }
    rmdirSync(dir)
  })
  const {features}=JSON.parse(readFileSync('exports/streets/edits.json'))
  const ring=features[0].geometry.coordinates[0]
  ring[1][0]+=0.00001
  features[0].properties.name='Проверка'
  const key='աղայան փողոց'
  const change={name:'Աղայան',ru:['Проверка имени'],zones:['Проверка','Второй район']}
  writeFileSync(dir+'edits.json',JSON.stringify({version:1,features,changes:{[key]:change}}))
  execFileSync(process.execPath,['scripts/geography/build.mjs'],{env:{...process.env,STREET_TEST_DIR:dir}})
  assert.deepEqual(JSON.parse(readFileSync(dir+'neighbourhoods.geojson')).features,features)
  const db=new DatabaseSync(dir+'inventory.sqlite',{readOnly:true})
  const s=db.prepare('select * from streets where id=?').get(key)
  assert.equal(s.name,change.name)
  assert.deepEqual(JSON.parse(s.ru),change.ru)
  assert.equal(s.manual,1)
  assert.deepEqual(JSON.parse(s.zones),change.zones)
  assert.deepEqual(JSON.parse(db.prepare('select geometry from zones where name=?').get('Проверка').geometry).coordinates[0],ring)
  assert.ok(db.prepare('select * from mentions where street=?').get(key))
  for(const [alias,parent] of [['Գարեգին Նժդեհ փ.','գարեգին նժդեհի փողոց'],['Լոռու խճուղի','լոռվա խճուղի'],['T. Mets St','տիգրան մեծի պողոտա'],['Mashtots street','մաշտոցի փողոց']]){
    assert.ok(JSON.parse(db.prepare('select aliases from streets where id=?').get(parent).aliases).includes(alias))
    assert.equal(db.prepare('select id from streets where id=?').get(normalize(alias)),undefined)
  }
  assert.ok(!matcher('Լոռու խճուղի').test(normalize('Լոռու մարզի')))
  assert.ok(matcher('Լոռու խճուղի').test(normalize('Լոռու խճուղու')))
  for(const name of ['Amaranotsayin','улица Вардананц, 86-1/9','Ազատամարտիկների փուրակ']){
    assert.equal(db.prepare('select id from streets where id=?').get(normalize(name)),undefined)
  }
  const parent='մյասնիկյան փողոց'
  const aliases=JSON.parse(db.prepare('select aliases from streets where id=?').get(parent).aliases)
  assert.ok(aliases.includes('1-й тупик Мясникяна'))
  assert.equal(db.prepare('select count(distinct branch) n from objects').get().n,25)
  const vardanants='վարդանանց փողոց'
  const names=JSON.parse(db.prepare('select aliases from streets where id=?').get(vardanants).aliases)
  for(const n of [3,4]){
    const label=`${n}-й переулок Вардананц`
    assert.equal(names.filter(name=>name===label).length,1)
    for(const prefix of ['Վարդանանց','Վարդանանց փողոցի']){
      const alias=`${prefix} ${n}-րդ նրբանցք`
      assert.ok(names.includes(alias))
      assert.equal(db.prepare('select id from streets where id=?').get(normalize(alias)),undefined)
    }
    assert.equal(db.prepare('select count(*) n from objects where street=? and branch=? and kind=?').get(vardanants,label,'road').n,2)
  }
  const lanes=db.prepare('select branch,count(*) n from objects where street=? and branch is not null and kind=? group by branch order by branch')
    .all('գարեգին նժդեհի փողոց','address')
  assert.deepEqual(lanes.map(row=>row.n),[5,6,4,1])
  assert.equal(db.prepare('select count(*) n from objects where street=? and branch=? and kind=?')
    .get('ճավճավաձե փողոց','переулок Чавчавадзе','address').n,4)
  assert.equal(db.prepare('select count(*) n from objects where street=? and branch=? and kind=?')
    .get('չերնիշևսկի փողոց','1-й тупик Чернышевского','address').n,11)
  assert.equal(db.prepare('select id from streets where id=?').get('մյասնիկյան փողոցի 3 փակուղի'),undefined)
  for(const [street,count] of [[parent,3],['աբովյանի փողոց',2],['նարեկացի փողոց',6]]){
    assert.equal(db.prepare('select count(distinct branch) n from objects where street=?').get(street).n,count)
  }
  assert.ok(db.prepare('select id from streets where id=?').get('մյասնիկյան 1 նրբանցք'))
  assert.equal(db.prepare('select id from streets where id=?').get('մյասնիկյան 1 փակուղի'),undefined)
  const link=db.prepare('select branches from mentions where street=? and notice=?').get(parent,'v15430')
  assert.deepEqual(JSON.parse(link.branches),['1-й тупик Мясникяна','2-й тупик Мясникяна'])
  db.close()
})
