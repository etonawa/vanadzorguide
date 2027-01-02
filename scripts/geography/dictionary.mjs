import { DatabaseSync } from 'node:sqlite'
import { existsSync,readFileSync } from 'node:fs'
import { gzipSync,gunzipSync } from 'node:zlib'

export const dir=process.env.STREET_TEST_DIR||'exports/streets/'
const path=dir+'dictionary.sqlite'
// Parser-only tests can run without the private map or archive.
const db=new DatabaseSync(existsSync(path)?path:':memory:')
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
function transaction(fn){
  db.exec('BEGIN IMMEDIATE')
  try{
    fn()
    db.exec('COMMIT')
  }catch(error){
    db.exec('ROLLBACK')
    throw error
  }
}
transaction(()=>{
  const version=db.prepare('PRAGMA user_version').get().user_version
  if(version===3) return
  if(version<0||version>3) throw Error('Unsupported dictionary version '+version)
  if(version===0){
    for(const file of ['dictionary.sql','seed.sql'])
      db.exec(readFileSync(new URL(file,import.meta.url),'utf8'))
  }
  if(version<2) db.exec(`
    CREATE TABLE identities(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,source_key TEXT NOT NULL,UNIQUE(kind,source_key));
    CREATE INDEX alias_lookup ON aliases(original,kind);
    CREATE INDEX neighborhood_lookup ON street_neighborhoods(neighborhood,street_id);
    PRAGMA user_version=2;
  `)
  db.exec(`
    CREATE TABLE osm_snapshot(id INTEGER PRIMARY KEY CHECK(id=1), gzip BLOB NOT NULL);
    PRAGMA user_version=3;
  `)
})

export function importSnapshot(bytes){
  if(!metadata()) throw Error('Restore dictionary.sqlite with editor data before importing OSM')
  const data=JSON.parse(bytes)
  if(data.remark||!data.elements?.length||!data.osm3s?.timestamp_osm_base) throw Error('Invalid OSM extract')
  transaction(()=>{
    db.prepare('INSERT INTO osm_snapshot VALUES(1,?)').run(gzipSync(bytes))
    if(!snapshotBytes().equals(bytes)) throw Error('OSM snapshot verification failed')
  })
}
function snapshotBytes(){
  const row=db.prepare('SELECT gzip FROM osm_snapshot').get()
  if(!row) throw Error('Missing OSM snapshot in dictionary.sqlite. Run npm run streets:import-osm once.')
  return gunzipSync(row.gzip)
}
export function osmSnapshot(){return JSON.parse(snapshotBytes())}

// Preserve the original first-match order for overlapping patterns.
export function records(table){
  return db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()
}
export function aliasMap(kind){
  const map=new Map()
  for(const row of records('aliases')){
    if(row.kind!==kind) continue
    if(!map.has(row.original)) map.set(row.original,[])
    map.get(row.original).push(row.alias)
  }
  return map
}

function metadata(){
  return JSON.parse(db.prepare('SELECT metadata FROM editor_state').get()?.metadata??'null')
}
export function editorState(){
  const state=metadata()
  if(!state) throw Error('Restore dictionary.sqlite with editor data before building')
  state.changes=Object.fromEntries(records('street_edits').map(r=>[r.street_id,JSON.parse(r.patch)]))
  state.features=db.prepare('SELECT feature FROM neighborhoods WHERE feature IS NOT NULL ORDER BY position')
    .all().map(r=>JSON.parse(r.feature))
  return state
}

export function saveCatalog({features,changes,...state},streets,previous,writeEdits){
  transaction(()=>{
    if((metadata()?.modified??0)!==previous) throw Error('База изменилась. Обновите страницу.')
    db.exec('DELETE FROM street_neighborhoods; DELETE FROM streets')
    if(writeEdits || !metadata()){
      db.exec('DELETE FROM neighborhoods; DELETE FROM street_edits')
      db.prepare('INSERT OR REPLACE INTO editor_state VALUES(1,?)').run(JSON.stringify(state))
      const edit=db.prepare('INSERT INTO street_edits VALUES(?,?)')
      for(const [id,patch] of Object.entries(changes)) edit.run(id,JSON.stringify(patch))
      const polygon=db.prepare('INSERT INTO neighborhoods VALUES(?,?,?)')
      features.forEach((f,i)=>polygon.run(f.properties.name,i,JSON.stringify(f)))
    }
    const rows=JSON.stringify(streets.map(s=>[s.key,s.village||null,s.original,s.name,s.ru,+s.reviewed,s.zones]))
    db.prepare(`INSERT INTO streets SELECT value->>0,value->>1,value->>2,value->>3,value->4,value->>5 FROM json_each(?)`).run(rows)
    db.prepare(`INSERT OR IGNORE INTO neighborhoods(name) SELECT DISTINCT z.value FROM json_each(?) s,json_each(s.value->6) z`).run(rows)
    db.prepare(`INSERT INTO street_neighborhoods SELECT s.value->>0,z.value FROM json_each(?) s,json_each(s.value->6) z`).run(rows)
  })
}
export function assignIds(streets,features){
  const names=[...new Set([...features.map(f=>f.properties.name),...streets.flatMap(s=>s.zones)])]
  const keys=[...streets.map(s=>['street',s.key]),...names.map(n=>['district',n])]
  db.prepare('INSERT OR IGNORE INTO identities(kind,source_key) SELECT value->>0,value->>1 FROM json_each(?)').run(JSON.stringify(keys))
  const ids=new Map(records('identities').map(r=>[r.kind+':'+r.source_key,r.id]))
  for(const s of streets) s.uid=ids.get('street:'+s.key)
  const zones=new Map(names.map(n=>[n,ids.get('district:'+n)]))
  return zones
}

let attached=false
export function saveChanges({changes,features,...state},previous,keys,updates){
  if(!attached){
    db.prepare('ATTACH ? AS inventory').run(dir+'inventory.sqlite')
    attached=true
  }
  transaction(()=>{
    if(metadata()?.modified!==previous) throw Error('База изменилась. Обновите страницу.')
    db.prepare('UPDATE editor_state SET metadata=? WHERE id=1').run(JSON.stringify(state))
    const put=db.prepare('INSERT INTO street_edits VALUES(?,?) ON CONFLICT(street_id) DO UPDATE SET patch=excluded.patch')
    const remove=db.prepare('DELETE FROM street_edits WHERE street_id=?')
    for(const key of keys){
      if(Object.hasOwn(changes,key)) put.run(key,JSON.stringify(changes[key]))
      else remove.run(key)
    }
    const street=db.prepare('UPDATE main.streets SET name=?,ru=?,reviewed=? WHERE id=?')
    const inventory=db.prepare('UPDATE inventory.streets SET name=?,ru=?,reviewed=?,zones=?,flags=?,manual=?,candidate=? WHERE id=?')
    const unlink=db.prepare('DELETE FROM street_neighborhoods WHERE street_id=?')
    const district=db.prepare('INSERT OR IGNORE INTO neighborhoods(name) VALUES(?)')
    const link=db.prepare('INSERT INTO street_neighborhoods VALUES(?,?)')
    for(const [old,s] of updates){
      const values=[s.name,JSON.stringify(s.ru),+s.reviewed]
      street.run(...values,s.key)
      inventory.run(...values,JSON.stringify(s.zones),JSON.stringify(s.flags),+s.manual,s.candidate??null,s.key)
      if(JSON.stringify(old.zones)!==JSON.stringify(s.zones)){
        unlink.run(s.key)
        for(const zone of s.zones){
          district.run(zone)
          link.run(s.key,zone)
        }
      }
    }
  })
}

export function closeDictionary(){db.close()}
export const initialRevision=metadata()?.modified??0
