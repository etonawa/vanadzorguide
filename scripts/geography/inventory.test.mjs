import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { locator } from './zones.mjs'
import { exclusion,matcher,normalize,directZones,notices,noticePatterns,aliasLinks } from './notices.mjs'
import { validateRing,migrateKeys } from './edits.mjs'
import { addressGroups,streetIdentity } from './settlements.mjs'
import { unresolved } from './coverage.mjs'
import { align, shareEdges } from './align.mjs'
import { checkMap } from './check-map.mjs'
import { sandbox } from './fixtures.mjs'
import { unlinkSync,rmdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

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
test('unnumbered branch names and abbreviated Sevak match their reviewed streets',()=>{
  const matches=(name,text)=>noticePatterns([name]).some(re=>re.test(normalize(text)))
  for(const [name,terms] of [
    ['Լազյան փողոց',['Լազյան փակ.','Լազյան փակուղու']],
    ['Կարեն Դեմիրճյան փողոց',['Կ.Դեմիրճյանի նրբանցքի']],
    ['Մյասնիկյան փողոց',['Մյասնիկյան նրբ.']],
    ['Պարույր Սևակի փողոց',['Պ. Սևակի','Պ.Սեվակի']],
    ['Ստեփան Զորյան փողոց',['Զորյան նրբ.']],
    ['Տերյանի փողոց',['Վ.Տերյանի փակ.']],
    ['Բաթումի փողոց',['Բաթումի նրբ.','Բաթումի փակուղու']]
  ]) for(const term of terms) assert.ok(matches(name,term),term)
  assert.ok(!matches('Կարեն Դեմիրճյան փողոց','Դ.Դեմիրճյանի նրբանցքի'))
  assert.ok(!matches('Մյասնիկյան 1-ին նրբանցք','Մյասնիկյան նրբ.'))
})
test('new notice IDs use the local wording, not past review decisions',()=>{
  const areas=['ԱՐՑԱԽԻ ՊՈՒՐԱԿԻՆ հարակից շենքեր','(Հին եկեղեցուց մինչեւ Թթու ջուր)',
    'Երևան Սիթի','Կարմիր Խաչ','Էներգետիկ հարթակներ','Մեքենաշինարարների','գ.Գուգարք Արցախի պուրակին']
  const rows=notices(areas.map((area,i)=>({area,id:'new'+i,raw:area+' Արցախի պուրակին'})))
  assert.deepEqual(rows.map(r=>r.landmarks.map(l=>l.key)),
    [['մհեր մկրտչյանի փողոց'],['բոշյան փողոց'],[],[],[],[],[]])
  assert.equal(rows[4].status,'Архив')
  assert.deepEqual(rows[5].zones,['Тарон'])
})
test('aliases resolve to streets and districts before removing street words',()=>{
  assert.equal(aliasLinks('Հ. հրապարակ')[0].target,'площадь Айка')
  assert.equal(aliasLinks('Հ.Թումանյանի Հրապարակ')[0].target,'площадь Туманяна')
  assert.deepEqual(directZones('Հ.Թումանյանի Հրապարակի'),['Кентрон'])
  for(const name of ['ՄՄՇ','ММШ','Մեքենաշինարարների']){
    assert.deepEqual(directZones(name),['Тарон'])
    assert.equal(aliasLinks(name)[0].target,'квартал Машиностроителей')
  }
  assert.equal(aliasLinks('Канака')[0].target,'Тарон')
  assert.deepEqual(directZones('Կանակա'),['Тарон'])
  assert.deepEqual(directZones('Բուլղարական ավանի'),['Базум'])
  assert.equal(exclusion({area:'Բազումի 15-րդ և 9-րդ փողոցների'}),'Село Базум')
  assert.equal(exclusion({area:'Բազումի 15փ., Նաիրի'}),null)
  assert.deepEqual(directZones('Բազում թաղամաս'),['Базум'])
  assert.equal(exclusion({area:'Բազում թաղամաս'}),null)
  assert.ok(exclusion({area:'Բազում, Ազնվաձոր, Լեռնապատ, Լեռնաջուր գյուղեր'}))
  assert.equal(exclusion({area:'Լեռնապատ, Տարոն-4'}),null)
  assert.deepEqual(directZones('Ածխահատների փողոցների'),['Тарон'])
  assert.equal(aliasLinks('Ածխահատների')[0].target,'квартал Шахтёров')
  assert.deepEqual(directZones('Լագերի 8, 9 փողոցներ'),['Лагер'])
  assert.deepEqual(directZones('Շահումյան փողոցի'),[])
  assert.equal(aliasLinks('Գ.Շահումյան փողոցների')[0].target,'село Шаумян')
  assert.deepEqual(directZones('Մին.Էներգո'),['Тарон'])
  assert.equal(aliasLinks('Մին. Էներգո')[0].target,'квартал Энергетиков')
  assert.deepEqual(directZones('Էներգետիկների փողոց'),[])
})
test('skipping a single fragment does not hide unknown names in future notices',()=>{
  const row={id:'h186491-1',aliases:[],landmarks:[],zones:[]}
  const groups=addressGroups('Թևոսյան, Ռոբոտների տնակային ավան, Անծանոթ փողոց')
    .map(g=>({...g,terms:new Set(g.text==='թևոսյան'?[g.text]:[])}))
  assert.deepEqual(unresolved(row,groups),['անծանոթ փողոց'])
  assert.deepEqual(unresolved({...row,id:'future'},groups),['ռոբոտների տնակային ավան','անծանոթ փողոց'])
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
  assert.equal(exclusion({area:'Ալրաղաց'}),'Мельница')
  assert.equal(exclusion({area:'Թևոսյան, Ալրաղաց'}),null)
  assert.deepEqual(directZones('Կ․Դեմիրճյան փողոցի ց6/6 ՋԷԿ'),[])
  for(const term of ['ՋԷԿ C6-6','ՋԷԿ տնակներ','ՋԷԿ տնակների'])
    assert.deepEqual(directZones(term),['Тарон'])
  for(const id of ['v12763','v12794','v12836','v12845']){
    assert.ok(links(id).includes('բուսաբանական փողոց'))
    assert.ok(links(id).includes('մուրացանի փողոց'))
    assert.equal(db.prepare('select unresolved from notices where id=?').get(id).unresolved,'[]')
  }
  assert.equal(query("select unresolved from notices where id='g1014-1'")[0].unresolved,'[]')
  assert.equal(query("select unresolved from notices where id='h186491-1'")[0].unresolved,'[]')
  assert.ok(links('h186491-1').includes('թևոսյան փողոց'))
  for(const key of ['չապաևի փողոց','աճառյան նրբանցք','նելսոն ստեփանյան փողոց'])
    assert.ok(links('g980-1').includes(key))
  assert.ok(links('v12763').includes('չապաևի փողոց'))
  assert.ok(links('g998-1').includes('քիմիագործների փողոց'))
  assert.ok(links('g998-1').includes('երկաթուղայինների փողոց'))
  for(const id of ['g980-1','g1014-1']) assert.ok(links(id).includes('իսակովի փողոց'))
  assert.ok(links('v12974').includes('զեյթուն փողոց'))
  assert.ok(links('v13217').includes('գրիգոր լուսավորիչ փողոց'))
  assert.ok(links('g998-1').includes('շիրակացու փողոց'))
  for(const id of ['v12974','v13217','v13825','g980-1','g998-1'])
    assert.equal(db.prepare('select unresolved from notices where id=?').get(id).unresolved,'[]',id)
  assert.deepEqual(links('v15481').filter(k=>k.startsWith('քիմիագործների ')),['քիմիագործների 1 փողոց','քիմիագործների 2 փողոց'])
  assert.ok(links('v15070').includes('տարոն-4 բելառուսների'))
  for(const id of ['v13795','v14947','v15070','v15141']){
    const row=db.prepare('select aliases,unresolved from notices where id=?').get(id)
    assert.match(row.aliases,/квартал Энергетиков/)
    assert.equal(row.unresolved,'[]')
  }
  assert.doesNotMatch(query("select unresolved from notices where id='v15070'")[0].unresolved,/բազումի/)
  assert.equal(query("select unresolved from notices where id='v13102'")[0].unresolved,'[]')
  assert.deepEqual(JSON.parse(query("select zones from notices where id='h180472-1'")[0].zones),['Тарон','Дарпас'])
  assert.ok(links('v12369').includes('մռավյանի փողոց'))
  assert.ok(links('v12763').includes('մռավյանի փողոց'))
  assert.equal(query("select * from streets where id='սպանդարյան փողոց'").length,0)
  for(const id of ['g940-1','v12820','h182734-1','v12763','v12794','v12836','v12845']){
    assert.equal(links(id).filter(k=>k==='ստեփան զորյան փողոց').length,1)
    assert.doesNotMatch(db.prepare('select unresolved from notices where id=?').get(id).unresolved,/սպանդարյան/)
  }
  assert.equal(links('v11806').filter(k=>k.startsWith('տավրոսի ')).length,9)
  assert.equal(links('g1031-1').filter(k=>k.startsWith('տավրոսի ')).length,5)
  assert.ok(links('v12244').includes('տավրոսի 4 փողոց 2 նրբանցք'))
  for(let n=11;n<=19;n++) assert.ok(links('v12244').includes('տավրոսի '+n+' փողոց'))
  assert.equal(query("select unresolved from notices where id='v12244'")[0].unresolved,'[]')
  for(const id of ['g892-1','g950-1','v14141'])
    assert.ok(links(id).includes('սանկտ-պետերբուրգի փողոց'))
  assert.equal(query("select unresolved from notices where id='g950-1'")[0].unresolved,'[]')
  assert.deepEqual(links('e20'),[])
  assert.deepEqual(directZones('Մեքենաշինարարների'),['Тарон'])
  assert.deepEqual(directZones('Կարմիր Խաչ'),[])
  assert.deepEqual(links('aurora-0313'),['մհեր մկրտչյանի փողոց'])
  assert.deepEqual(links('h186074-1'),['բոշյան փողոց'])
  assert.equal(query("select zones from notices where id='g947-2'")[0].zones,'[]')
  assert.equal(query("select status from notices where id='g947-2'")[0].status,'Архив')
  assert.deepEqual(links('g947-2'),['սարոյան փողոց'])
  assert.deepEqual(links('g947-1'),[])
  assert.equal(query("select status from notices where id='g947-1'")[0].status,'Пропущено')
  assert.equal(query("select zones from notices where id='g947-1'")[0].zones,'["Тарон"]')
  assert.equal(query("select zones from notices where id='e20'")[0].zones,'["Варданлу, Хндзорут, Шаумян"]')
  assert.deepEqual(links('h184459-1'),[])
  for(const key of ['սայաթ-նովա փողոց','զորավար անդրանիկի փողոց','երևանյան խճուղի'])
    assert.ok(links('v13661').includes(key))
  assert.equal(query("select unresolved from notices where id='v13661'")[0].unresolved,'[]')
  for(const key of ['կարբիշեվի փողոց','բանիյո փողոց','գրիգոր լուսավորիչ փողոց','գարեգին նժդեհի փողոց',
    'մխիթար գոշ փողոց','գորկու փողոց','մխիթար հերացու փողոց','մարտի 8 փողոց','կիլիկիա փողոց','ստեփան զորյան փողոց'])
    assert.ok(links('v12763').includes(key),key)
  assert.equal(query("select status from notices where id='h184459-1'")[0].status,'Пропущено')
  assert.equal(query("select villages from notices where id='g845-1'")[0].villages,'["Դարպաս"]')
  assert.equal(query("select zones from notices where id='g845-1'")[0].zones,'["Дарпас"]')
  assert.deepEqual(links('g845-1'),[])
  assert.deepEqual(links('v12455').filter(k=>k.startsWith('քոթեջ ')),[1,2,3].map(n=>'քոթեջ '+n+' փողոց / Гугарк'))
  for(const id of ['g845-1','v12455','g829-1','g875-1','v12179','v14297'])
    assert.equal(db.prepare('select unresolved from notices where id=?').get(id).unresolved,'[]',id)
  assert.ok(links('g829-1').includes('կարեն դեմիրճյան փողոց'))
  assert.ok(links('h186491-1').includes('էլեկտրաֆիկացիայի փողոց'))
  assert.equal(query("select * from streets where candidate is not null and flags!='[]'").length,0)
  for(const [zone,ids] of [
    ['Гугарк',['g1005','g1116','v15211','v15220']],
    ['Дарпас',['v15104']]
  ]) for(const id of ids){
    const r=db.prepare('select status,zones from notices where id=?').get(id)
    assert.equal(r.status,id.startsWith('g')?'Пропущено':'Архив')
    assert.deepEqual(JSON.parse(r.zones),[zone])
    assert.deepEqual(links(id),[])
  }
  db.close()
})
let viewerHtml
function viewer(fetch){
  if(!viewerHtml){
    const dir=sandbox('viewer')
    try{
      const script=fileURLToPath(new URL('./build.mjs',import.meta.url))
      execFileSync(process.execPath,[script],{cwd:dir,env:{...process.env,STREET_TEST_DIR:'./'}})
      viewerHtml=readFileSync(dir+'index.html','utf8')
    }finally{cleanFixture(dir)}
  }
  const html=viewerHtml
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
  const first=el('detail').innerHTML
  el('review').click()
  assert.notEqual(el('detail').innerHTML,first)
  el('review').click()
  el('review').click()
  assert.match(el('detail').innerHTML,/снять отметку/)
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
test('notice filters show street links, local gaps and separate district matches',{skip:!local},()=>{
  const el=viewer()
  const show=(i,q='')=>{
    el('filter').value=i
    el('query').value=q
    el('filter').oninput()
    return el('detail').innerHTML
  }
  show('allNotices')
  const archive=new DatabaseSync('exports/streets/monitor/outages.sqlite',{readOnly:true})
  const count=archive.prepare('SELECT count(*) n FROM outages').get().n
  const flagged=archive.prepare("SELECT source_id, unresolved FROM outages WHERE json_extract(payload,'$.investigation') IS NOT NULL").all()
  archive.close()
  assert.ok(count>=204)
  assert.equal(el('count').textContent,'Найдено '+count)
  const full=show('allNotices','h179897-1')
  assert.match(full,/<\/pre><h3>Распознанные улицы · 1<\/h3>.*Տիգրան Մեծի պողոտա/u)
  assert.match(show('allNotices','e20'),/Нет привязок к улицам.*Хндзорут/su)
  assert.match(show('allNotices','h184459-1'),/Пропущено/)
  assert.match(show('allNotices','h186491-1'),/«Робот» пропущен.*Ռոբոտների տնակային ավան/su)
  for(const {source_id,unresolved} of flagged){
    show('investigation',source_id)
    assert.notEqual(el('count').textContent,'Найдено 0',source_id)
    if(JSON.parse(unresolved).length){
      show('partial',source_id)
      assert.notEqual(el('count').textContent,'Найдено 0',source_id)
    }
  }
  assert.doesNotMatch(show('allNotices','v12179'),/Местные названия|предположительно|Канака/)
  assert.equal(show('allNotices','v13147').split('квартал Машиностроителей').length,2)
  assert.match(show('allNotices','Канака'),/Тарон/)
  assert.match(show('allNotices','g1137-1'),/Նաիրի փողոց/u)
  assert.match(show('allNotices','v13102'),/Кентрон.*площадь Туманяна/u)
  for(const id of ['h179897-1','h184459-1','e1 ','v15104','h186074-1','e20']){
    show('partial',id)
    assert.equal(el('count').textContent,'Найдено 0',id)
  }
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
  for(const i of ['mentions','unmatched','villages','excluded']){
    el('filter').value=i
    el('filter').oninput()
    if(i==='unmatched') assert.equal(el('count').textContent,'Найдено 0')
    else assert.ok(el('list').firstElementChild)
  }
  for(const reason of ['Спитак','Пушкинский перевал']){
    el('query').value=reason
    el('query').oninput()
    assert.ok(el('detail').innerHTML.includes(reason))
  }
  el('filter').value='districts'
  el('query').value='h180094-2'
  el('query').oninput()
  assert.match(el('detail').innerHTML,/Базум/)
  el('filter').value='skipped'
  el('query').value=''
  el('query').oninput()
  assert.match(el('detail').innerHTML,/Пропущено/)
})

function cleanFixture(dir){
    for(const name of ['edits.json','neighbourhoods.geojson','index.html','matcher.json','dictionary.sqlite','inventory.sqlite','streets.csv']){
      if(existsSync(dir+name)) unlinkSync(dir+name)
    }
    unlinkSync(dir+'monitor/outages.sqlite')
    rmdirSync(dir+'monitor')
    rmdirSync(dir)
}
test('rebuild preserves names, manual districts and edited GeoJSON',{skip:!local},t=>{
  const dir=sandbox('inventory-test')
  t.after(()=>cleanFixture(dir))
  const fixture=new DatabaseSync(dir+'dictionary.sqlite')
  const features=fixture.prepare('SELECT feature FROM neighborhoods WHERE feature IS NOT NULL ORDER BY position').all().map(r=>JSON.parse(r.feature))
  const ring=features[0].geometry.coordinates[0]
  ring[1][0]+=0.00001
  features[0].properties.name='Проверка'
  const key='աղայան փողոց'
  const change={name:'Աղայան',ru:['Проверка имени'],zones:['Проверка','Второй район']}
  fixture.prepare('UPDATE neighborhoods SET feature=? WHERE position=0').run(JSON.stringify(features[0]))
  fixture.prepare('INSERT OR REPLACE INTO street_edits VALUES(?,?)').run(key,JSON.stringify(change))
  fixture.close()
  // No repository-relative inputs are reachable from this working directory.
  const script=fileURLToPath(new URL('./build.mjs',import.meta.url))
  const rebuild=()=>execFileSync(process.execPath,[script],{cwd:dir,env:{...process.env,STREET_TEST_DIR:'./'}})
  rebuild()
  const dictionary=new DatabaseSync(dir+'dictionary.sqlite')
  assert.deepEqual(JSON.parse(dictionary.prepare('SELECT patch FROM street_edits WHERE street_id=?').get(key).patch),change)
  dictionary.prepare('INSERT INTO aliases VALUES(?,?,?)').run('notice','Աղայան փողոց','Տիգրան Մեծի պողոտա')
  dictionary.close()
  unlinkSync(dir+'edits.json')
  rebuild()
  assert.deepEqual(JSON.parse(readFileSync(dir+'edits.json')).changes[key],change)
  assert.deepEqual(JSON.parse(readFileSync(dir+'neighbourhoods.geojson')).features,features)
  const db=new DatabaseSync(dir+'inventory.sqlite',{readOnly:true})
  assert.ok(db.prepare('SELECT 1 FROM mentions WHERE street=? AND notice=?').get(key,'v12820'))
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
