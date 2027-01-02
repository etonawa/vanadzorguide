import { mergeDeadEnds } from './deadends.mjs'
import { unresolved } from './coverage.mjs'
import { applyStreet, validateEdits, migrateKeys, tavrosAlias } from './edits.mjs'
import { streetIdentity,addressGroups } from './settlements.mjs'
import { readFileSync, writeFileSync,renameSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { locator } from './zones.mjs'
import { notices, normalize, noticePatterns, expandStreetLists, exclusion } from './notices.mjs'

const dir=process.env.STREET_TEST_DIR||'exports/streets/', archive='exports/outages-2026/'
const json=f=>JSON.parse(readFileSync(f,'utf8'))
const osm=json('exports/streets/osm.json')
if (osm.remark || !osm.elements.length) throw Error(osm.remark || 'Empty extract')
const edits=json(dir+'edits.json')
validateEdits(edits)
if(!edits.features) throw Error('Missing neighbourhood boundaries in edits.json')
const map={type:'FeatureCollection',features:edits.features}
const locate=locator(map.features)
const rows=notices(json(archive+'outages.json'),'tmp/outages26')
const inventory=new Map()
const cities=new Map([['Վանաձոր','Ванадзор'],['Դարպաս','Дарпас'],['Darpas','Дарпас'],['Գուգարք','Гугарк'],['Гугарк','Гугарк']])
const unique=a=>[...new Set(a.filter(Boolean))]
const aliases=new Map([
  // OSM way 183069615 pairs this Russian name with Բուսաբանական փողոց.
  ['Բուսաբանական փողոց',['Արաբկիրի փողոց','улица Арабкир']],
  ['Իսակովի փողոց',['Ձերժինսկու փողոց','Ձեռժինսկու փողոց','улица Дзержинского']],
  ['Շիրակացու փողոց',['Ֆրունզեյի փողոց','улица Фрунзе']],
  ['Ստեփան Զորյան փողոց',['Սպանդարյան փողոց','улица Спандаряна','Spandaryan']],
  // Vanadzor municipal renaming table, https://vanadzor.am/staticpage/4
  ['Սարոյան փողոց',['Աթարբեկյան փողոց','улица Атарбекяна','Atarbekyan']],
  ['Մռավյանի փողոց',['Մռավյանի փողոց','улица Мравяна','Մառի փողոց','Նիկողայոս Մառի փողոց']],
  ['Չապաևի փողոց',['Չապաևի փողոց','улица Чапаева','Չապաեւի փողոց','Չապաեվի փողոց']],
  ['Տավրոսի 6 փողոց 1-ին փակուղի',['Տավրոսի 6 փողոց 1-ին նրբանցք']],
  ['Էներգետիկների փողոց',['Էներգետիկների 5-րդ փողոց']],
  ['Գարեգին Նժդեհի փողոց',['Գարեգին Նժդեհ փ.']],
  ['Լոռվա խճուղի',['Լոռու խճուղի']],
  ['Տիգրան Մեծի պողոտա',['T. Mets St']],
  ['Մաշտոցի փողոց',['Mashtots street']],
  ['Նիզամի փողոց',['Նիզամի փողոցa']],
  ['Ճավճավաձե փողոց',['Չավչավաձե']],
  ['Մոսկովյան փողոց',['Улица Московян']],
  ['Տերյանի փողոց',['улица Теряна']]
])
const canonical=new Map([...aliases].flatMap(([name,variants])=>variants.map(v=>[normalize(v),name])))
const excludedHighways=new Set([
  'Սպիտակ-Վանաձոր մայրուղի',
  'Վանաձոր-Ալավերդի մայրուղի',
  'Վանաձոր-Ստեփանավան մայրուղի',
  'Վանաձոր-Դիլիջան մայրուղի'
].map(normalize))
function add(name,kind,element,geometry) {
  if(excludedHighways.has(normalize(name))) return
  const t=element.tags
  const city=t['addr:city']||''
  let scope=cities.get(city)||city
  if (city && !cities.has(city)) return
  // House 27 on Cottage 4 is inside Gugark but tagged with the city.
  if(kind==='address' && element.type==='way' && element.id===421304790 && name==='Քոթեջ 4'){
    scope='Гугарк'
    name='Քոթեջ 4-րդ փողոց'
  }
  const local=!scope||scope==='Ванадзор'
  if(local) name=canonical.get(normalize(name))??name
  const parts=geometry.map(locate)
  const zones=unique(parts.flatMap(p=>p.zones))
  if(name==='Քոլեջ 2-րդ փողոց' && (scope==='Гугарк'||(!scope&&zones.length===1&&zones[0]==='Гугарк'))) name='Քոթեջ 2-րդ փողոց'
  const {key,village,oldKey,name:label}=streetIdentity(name,scope,zones)
  if (!inventory.has(key)) inventory.set(key,{key,name:label,village,legacy:[],aliases:[...(aliases.get(label)??[])],objects:[],mentions:[]})
  const street=inventory.get(key)
  if(kind==='address' && t['addr:street']!==name && !street.aliases.includes(t['addr:street'])) street.aliases.push(t['addr:street'])
  if(!street.legacy.includes(oldKey)) street.legacy.push(oldKey)
  if(name!==label && !street.aliases.includes(name)) street.aliases.push(name)
  street.objects.push({
    osm:element.type+'/'+element.id,kind,geometry,city,
    ru:kind==='road'?t['name:ru']:undefined,
    number:kind==='address'?t['addr:housenumber']:undefined,
    zones,
    near:parts.some(p=>p.near),outside:parts.some(p=>p.outside),overlap:parts.some(p=>p.overlap)
  })
}
// Standalone premises whose address labels do not represent streets.
const excludedAddresses=new Set([
  'node/3908956268', 'node/6847921704',
  'way/969861185', 'way/1242257382',
  'node/2399437841', 'way/429352675'
])
for (const e of osm.elements) {
  const t=e.tags
  // Outlying 4th, 5th and 12th Streets. The Gugark streets have different way IDs.
  if (e.type==='way' && [188809343,188810934,1240512593].includes(e.id)) continue
  // The pump track's address created a separate Latin-script street record.
  if (e.type==='way' && e.id===1093547513 && t['addr:street']==='Myasnikyan') continue
  const lines=e.type==='node'?[[e]]:e.type==='way'?[e.geometry]:e.members.filter(m=>m.role==='outer').map(m=>m.geometry)
  const geometry=lines.map(l=>l.map(p=>[p.lon,p.lat]))
  if (!geometry.length) throw Error('Missing geometry '+e.id)
  const serviceArea=t.highway==='services' && t.area==='yes'
  if (e.type==='way' && t.highway && t.name && !serviceArea) add(t.name,'road',e,geometry)
  if (t['addr:street'] && !excludedAddresses.has(e.type+'/'+e.id)) add(t['addr:street'],'address',e,geometry)
}
// Confirmed in notices, without a mapped road or address in the current extract.
for(const [name,noticeRu,noticeZones,inferred] of [
  // Gas notice 699 lists Muratsan with seven Lager streets (2025-10-17).
  ['Մուրացանի փողոց','улица Мурацана',['Лагер'],true],
  ['Էլեկտրաֆիկացիայի փողոց','улица Электрификации',['Химзавод']],
  ['Քիմիագործների փողոց','улица Химиков',['Химзавод']],
  ['Գորկու փողոց','улица Горького',[]],
  ['Տավրոսի 16-րդ փողոց','16-я улица Тавроса',['Тарон']]
]){
  const key=normalize(name)
  if(!inventory.has(key)) inventory.set(key,{key,name,village:'',legacy:[],aliases:[],
    objects:[],mentions:[],noticeRu,noticeZones,inferred})
}
const sourceStreets=[...inventory.values()]
const upgrade=edits.settlementKeys!==1 || Object.hasOwn(edits.changes,'tigran mets ave') || Object.hasOwn(edits.changes,tavrosAlias)
migrateKeys(edits,sourceStreets)
const normalized=rows.filter(r=>r.status==='Архив').map(r=>[r,[...addressGroups(expandStreetLists(r.area)),...addressGroups(r.extra||'')]
  .filter(g=>!exclusion({area:g.text})).map(g=>({...g,terms:new Set()}))])
for (const s of sourceStreets) {
  const objects=s.objects
  s.original=s.name
  s.originalRu=unique([s.noticeRu,...objects.map(o=>o.ru)])
  s.roads=objects.filter(o=>o.kind==='road').length
  s.addresses=objects.length-s.roads
  applyStreet(s,edits.changes[s.key])
  const numbered=/^\d+ փողոց$/u.test(normalize(s.original))
  const patterns=numbered&&!s.village?[]:noticePatterns([s.name,s.original,...s.aliases])
  for (const [r,groups] of normalized) {
    let linked=false
    for(const {village,text,terms} of groups){
      if(s.village!==village) continue
      for(const re of patterns){
        const match=text.match(re)
        if (!match) continue
        terms.add(match[1])
        if(!linked) s.mentions.push({id:r.id,term:match[1]})
        linked=true
      }
    }
  }

}
mergeDeadEnds(inventory,edits.changes)
for(const [row,groups] of normalized) row.unresolved=unresolved(row,groups)
for(const row of rows) for(const {key,term} of row.landmarks){
  const street=inventory.get(key)
  if(!street.mentions.some(m=>m.id===row.id)) street.mentions.push({id:row.id,term})
}
const streets=[...inventory.values()]
streets.sort((a,b)=>b.mentions.length-a.mentions.length||b.addresses-a.addresses)
// Ordinary street edits reuse geometry and source matches from the last full build.
export function persist(data){
  const recalc=JSON.stringify(data.features)===JSON.stringify(map.features)?null:locator(data.features)
  for(const street of streets) applyStreet(street,data.changes[street.key],recalc)
  map.features=data.features
  writeInventory(data)
}
if(upgrade) edits.modified=Math.max(Date.now(),(edits.modified??0)+1)
writeInventory(edits)
if(upgrade){
  const file=dir+'edits.json'
  writeFileSync(file+'.tmp',JSON.stringify(edits,null,2))
  renameSync(file+'.tmp',file)
}
function writeInventory(edits){
  const db=new DatabaseSync(dir+'inventory.sqlite')
  db.exec('BEGIN; CREATE TABLE IF NOT EXISTS reviews(street TEXT PRIMARY KEY, decision TEXT, note TEXT);')
  db.exec('DROP TABLE IF EXISTS mentions; DROP TABLE IF EXISTS objects; DROP TABLE IF EXISTS streets; DROP TABLE IF EXISTS notices; DROP TABLE IF EXISTS zones; DROP TABLE IF EXISTS metadata;')
  function table(name,schema,values) {
    db.exec('CREATE TABLE '+name+'('+schema+')')
    const insert=db.prepare('INSERT INTO '+name+' VALUES ('+values[0].map(()=>'?').join(',')+')')
    for (const v of values) insert.run(...v.map(x=>x==null?null:typeof x==='object'?JSON.stringify(x):x))
  }
  table('metadata','key TEXT PRIMARY KEY,value TEXT',[
    ['osm',osm.osm3s],['map','edits.json'],['query','[out:json][timeout:70];(way[highway][name](40.75,44.39,40.87,44.58);nwr["addr:street"](40.75,44.39,40.87,44.58););out geom;']
  ])
  table('zones','name TEXT PRIMARY KEY,geometry TEXT',map.features.map(f=>[f.properties.name,f.geometry]))
  table('streets','id TEXT PRIMARY KEY,name TEXT,ru TEXT,roads INTEGER,addresses INTEGER,zones TEXT,candidate TEXT,flags TEXT,manual INTEGER,original TEXT,auto_zones TEXT,reviewed INTEGER,village TEXT,aliases TEXT',
    streets.map(s=>[s.key,s.name,s.ru,s.roads,s.addresses,s.zones,s.candidate,s.flags,+s.manual,s.original,s.autoZones,+s.reviewed,s.village||null,s.aliases]))
  table('objects','osm TEXT,kind TEXT,street TEXT REFERENCES streets(id),city TEXT,house TEXT,zones TEXT,near INTEGER,outside INTEGER,overlap INTEGER,geometry TEXT,branch TEXT, PRIMARY KEY(osm,kind)',
    streets.flatMap(s=>s.objects.map(o=>[o.osm,o.kind,s.key,o.city,o.number,o.zones,+o.near,+o.outside,+o.overlap,o.geometry,o.branch])))
  table('notices','id TEXT PRIMARY KEY,utility TEXT,source TEXT,status TEXT,area TEXT,raw TEXT,villages TEXT,review TEXT,zones TEXT,unresolved TEXT,aliases TEXT',
    rows.map(r=>[r.id,r.utility,r.source,r.status,r.area,r.raw,r.villages,r.review,r.zones,r.unresolved??[],r.aliases]))
  table('mentions','street TEXT REFERENCES streets(id),notice TEXT REFERENCES notices(id),term TEXT,branches TEXT,PRIMARY KEY(street,notice)',
    streets.flatMap(s=>s.mentions.map(m=>[s.key,m.id,m.term,m.branches??[]])))
  db.exec('COMMIT')
  console.log(db.prepare('PRAGMA integrity_check').get())
  db.close()
  const csv=[['Ключ','Село','Название','Русские варианты','Псевдонимы','Участки','Адресные объекты','Районы','Задано вручную','Предварительно','Проверено','Флаги','Упоминания'],
    ...streets.map(s=>[s.key,s.village,s.name,s.ru,s.aliases,s.roads,s.addresses,s.zones,s.manual?"Да":"Нет",s.candidate,s.reviewed?"Да":"Нет",s.flags,s.mentions.map(m=>m.id)])]
  writeFileSync(dir+'streets.csv','\uFEFF'+csv.map(row=>row.map(v=>'"'+String(Array.isArray(v)?v.join(' · '):v??'').replaceAll('"','""')+'"').join(';')).join('\r\n'))
  const template=new URL('./viewer.html',import.meta.url)
  const source=file=>readFileSync(new URL(file,import.meta.url),'utf8').replace(/^export (function|const) /gm,'$1 ')
  const code=source('edits.mjs')+'\nconst createLocator=(()=>{'+source('zones.mjs')+'\nreturn locator})()\n'+source('editor.js')+'\n'+source('atlas.js')
  writeFileSync(dir+'index.html',readFileSync(template,'utf8')
    .replace('/*EDITOR*/',()=>code)
    .replace('/*DATA*/',()=>JSON.stringify({streets,rows,initial:edits,date:osm.osm3s.timestamp_osm_base}).replaceAll('<','\\u003c')))
  writeFileSync(dir+'neighbourhoods.geojson',JSON.stringify(map,null,2))
  console.log(streets.length,streets.filter(s=>s.candidate).length,rows.length,rows.filter(r=>r.villages.length).map(r=>r.id))
}
