import { dir,osmSnapshot,assignIds,saveChanges,editorState,saveCatalog,initialRevision,records,aliasMap } from './dictionary.mjs'
import { mergeDeadEnds } from './deadends.mjs'
import { digest,patternsFor,compileIndex,matchRow } from './match.mjs'
import { isDeepStrictEqual } from 'node:util'
import { applyStreet, validateEdits, migrateKeys, tavrosAlias } from './edits.mjs'
import { streetIdentity } from './settlements.mjs'
import { readFileSync,writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { locator } from './zones.mjs'
import { notices, normalize, parser,rules } from './notices.mjs'

function readArchive(){
  const db=new DatabaseSync(dir+'monitor/outages.sqlite',{readOnly:true})
  try{
    return db.prepare('SELECT payload FROM outages ORDER BY id').all().map(r=>JSON.parse(r.payload))
  }finally{db.close()}
}
const osm=osmSnapshot()
if (osm.remark || !osm.elements.length) throw Error(osm.remark || 'Empty extract')
let edits=editorState()
let revision=initialRevision
validateEdits(edits)
if(!edits.features.length) throw Error('Missing neighbourhood boundaries in dictionary.sqlite')
const map={type:'FeatureCollection',features:edits.features}
const locate=locator(map.features)
export const archiveInput=readArchive()
const rows=notices(archiveInput)
// Provider IDs are unique within a utility. Preserve existing editor IDs
// unless a new provider reuses one of them.
const usedIds=new Set()
for(const row of rows){
  while(usedIds.has(row.id)) row.id=row.utility+'/'+row.id
  usedIds.add(row.id)
}
const inventory=new Map()
const cities=new Map([['Վանաձոր','Ванадзор'],['Դարպաս','Дарпас'],['Darpas','Дарпас'],['Գուգարք','Гугарк'],['Гугарк','Гугарк']])
const unique=a=>[...new Set(a.filter(Boolean))]
const aliases=aliasMap('osm')
const canonical=new Map([...aliases].flatMap(([name,variants])=>variants.map(v=>[normalize(v),name])))
const excludedHighways=new Set(records('excluded_highways').map(r=>normalize(r.name)))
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
const excludedAddresses=new Set(records('excluded_addresses').map(r=>r.osm))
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
for(const {name,ru:noticeRu,zone,inferred} of records('additional_streets')){
  const noticeZones=zone?[zone]:[]
  const key=normalize(name)
  if(!inventory.has(key)) inventory.set(key,{key,name,village:'',legacy:[],aliases:[],
    objects:[],mentions:[],noticeRu,noticeZones,inferred})
}
const sourceStreets=[...inventory.values()]
const upgrade=edits.settlementKeys!==1 || Object.hasOwn(edits.changes,'tigran mets ave') || Object.hasOwn(edits.changes,tavrosAlias)
migrateKeys(edits,sourceStreets)
const entries=[]
const inputs=new Map()
for (const s of sourceStreets) {
  const objects=s.objects
  s.original=s.name
  s.originalRu=unique([s.noticeRu,...objects.map(o=>o.ru)])
  s.roads=objects.filter(o=>o.kind==='road').length
  s.addresses=objects.length-s.roads
  applyStreet(s,edits.changes[s.key])
  inputs.set(s.key,{original:s.original,aliases:s.aliases,village:s.village})
  entries.push({key:s.key,village:s.village,patterns:patternsFor(s,parser)})
}
const index=compileIndex(entries)
for(const row of rows){
  for(const [key,term] of matchRow(row,index,parser))
    inventory.get(key).mentions.push({id:row.id,term})
}
mergeDeadEnds(inventory,edits.changes)
for(const row of rows) for(const {key,term} of row.landmarks){
  const street=inventory.get(key)
  if(!street.mentions.some(m=>m.id===row.id)) street.mentions.push({id:row.id,term})
}
const streets=[...inventory.values()]
streets.sort((a,b)=>b.mentions.length-a.mentions.length||b.addresses-a.addresses)
const byKey=new Map(streets.map(s=>[s.key,s]))
const parents=new Map(streets.flatMap(s=>(s.branchKeys??[]).map(key=>[key,s])))
let districts=assignIds(streets,map.features)
for(const entry of entries) entry.id=(parents.get(entry.key)??byKey.get(entry.key)).uid

let compiled
export function matchingBundle(){return compiled}
function compile(){
  for(const entry of entries){
    const source=inputs.get(entry.key)
    const name=edits.changes[entry.key]?.name??source.original
    entry.patterns=patternsFor({...source,name},parser)
  }
  const directory=streets.map(s=>({id:s.uid,name:s.ru[0]||s.name,village:s.village,zones:s.zones}))
  const bundle={format:1,rules,entries,directory,districts:Object.fromEntries(districts)}
  const version=digest(bundle)
  compiled={version,...bundle}
}

export function persist(data){
  if(!isDeepStrictEqual(data.features,map.features)){
    const recalc=locator(data.features)
    for(const street of streets) applyStreet(street,data.changes[street.key],recalc)
    map.features=data.features
    districts=assignIds(streets,map.features)
    writeInventory(data)
  }else{
    const keys=[...new Set([...Object.keys(edits.changes),...Object.keys(data.changes)])]
      .filter(k=>!isDeepStrictEqual(edits.changes[k],data.changes[k]))
    const updates=[]
    let changed=false,newZone=false
    for(const key of keys){
      const old=byKey.get(key)
      if(!old) continue
      const next={...old}
      applyStreet(next,data.changes[key])
      updates.push([old,next])
      changed ||= old.name!==next.name || !isDeepStrictEqual(old.ru,next.ru) || !isDeepStrictEqual(old.zones,next.zones)
      newZone ||= next.zones.some(z=>!districts.has(z))
    }
    saveChanges(data,revision,keys,updates)
    for(const [old,next] of updates) Object.assign(old,next)
    if(newZone) districts=assignIds(streets,map.features)
    if(!changed){
      edits=data
      revision=data.modified
      return
    }
  }
  edits=data
  revision=data.modified
  compile()
}
if(upgrade) edits.modified=Math.max(Date.now(),(edits.modified??0)+1)
writeInventory(edits)
compile()
function writeInventory(edits){
  const db=new DatabaseSync(dir+'inventory.sqlite')
  db.exec('BEGIN; CREATE TABLE IF NOT EXISTS reviews(street TEXT PRIMARY KEY, decision TEXT, note TEXT);')
  db.exec('DROP TABLE IF EXISTS mentions; DROP TABLE IF EXISTS objects; DROP TABLE IF EXISTS streets; DROP TABLE IF EXISTS notices; DROP TABLE IF EXISTS zones; DROP TABLE IF EXISTS metadata;')
  function table(name,schema,values) {
    db.exec('CREATE TABLE '+name+'('+schema+')')
    // Bind arrays of rows so a full import needs one statement per table.
    const columns=values[0].map((_,i)=>"json_extract(value,'$["+i+"]')")
    db.prepare('INSERT INTO '+name+' SELECT '+columns.join(',')+' FROM json_each(?)').run(JSON.stringify(values))
  }
  table('metadata','key TEXT PRIMARY KEY,value TEXT',[
    ['osm',osm.osm3s],['map','dictionary.sqlite/neighborhoods'],['query','[out:json][timeout:70];(way[highway][name](40.75,44.39,40.87,44.58);nwr["addr:street"](40.75,44.39,40.87,44.58););out geom;']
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
  db.exec('CREATE INDEX mentions_by_notice ON mentions(notice,street); COMMIT')
  console.log(db.prepare('PRAGMA integrity_check').get())
  db.close()
  saveCatalog(edits,streets,revision,edits.modified!==revision)
  revision=edits.modified??0
}

export function currentEdits(){return edits}
export function viewerData(){
  return {streets:streets.map(({objects,...s})=>({...s,objects:objects.length?[{zones:s.autoZones,city:objects.some(o=>o.city),
    outside:objects.some(o=>o.outside),near:objects.some(o=>o.near),overlap:objects.some(o=>o.overlap)}]:[]})),rows,initial:edits,date:osm.osm3s.timestamp_osm_base}
}
export function geometry(){return Object.fromEntries(streets.map(s=>[s.key,s.objects]))}

export function exportFiles(){
  writeFileSync(dir+'matcher.json',JSON.stringify(compiled))
  writeFileSync(dir+'edits.json',JSON.stringify(edits,null,2))
  const csv=[['Ключ','Село','Название','Русские варианты','Псевдонимы','Участки','Адресные объекты','Районы','Задано вручную','Предварительно','Проверено','Флаги','Упоминания'],
    ...streets.map(s=>[s.key,s.village,s.name,s.ru,s.aliases,s.roads,s.addresses,s.zones,s.manual?"Да":"Нет",s.candidate,s.reviewed?"Да":"Нет",s.flags,s.mentions.map(m=>m.id)])]
  writeFileSync(dir+'streets.csv','\uFEFF'+csv.map(row=>row.map(v=>'"'+String(Array.isArray(v)?v.join(' · '):v??'').replaceAll('"','""')+'"').join(';')).join('\r\n'))
  writeFileSync(dir+'index.html',template()
    .replace('/*DATA*/',()=>JSON.stringify({streets,rows,initial:edits,date:osm.osm3s.timestamp_osm_base}).replaceAll('<','\\u003c')))
  writeFileSync(dir+'neighbourhoods.geojson',JSON.stringify(map,null,2))
}

export function template(){
  const template=new URL('./viewer.html',import.meta.url)
  const source=file=>readFileSync(new URL(file,import.meta.url),'utf8').replace(/^export (function|const) /gm,'$1 ')
  const code=source('edits.mjs')+'\nconst createLocator=(()=>{'+source('zones.mjs')+'\nreturn locator})()\n'+source('editor.js')+'\n'+source('atlas.js')
  return readFileSync(template,'utf8').replace('/*EDITOR*/',()=>code)
}
if(import.meta.main) exportFiles()
