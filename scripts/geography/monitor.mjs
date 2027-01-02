import { DatabaseSync } from 'node:sqlite'
import { readFileSync,writeFileSync,renameSync,existsSync,mkdirSync } from 'node:fs'
import { createMatcher,digest } from './match.mjs'

const json=JSON.stringify
const key=r=>r.utility+'/'+r.id
const hour=3600000
const defaultHours={electricity:1,water:4,gas:4}
function normalizeSchedule(input,knownDate,now){
  const r={...input}
  if(!r.date){
    r.date=knownDate||new Date(now+4*hour).toISOString().slice(0,10)
    r.dateInferred=true
  }
  const start=schedule(r.date,r.start)
  const end=schedule(r.end_date||r.date,r.end)
  if(start!==null&&end!==null&&end<=start){
    r.end=null
    r.end_date=null
  }
  return r
}
function revision(r){
  const stamp=r.revisedAt??r.published
  return typeof stamp==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(stamp)?Date.parse(stamp):NaN
}
function schedule(date,time){
  if(!date||!time) return null
  const value=Date.parse(date+'T'+time+':00+04:00')
  if(!Number.isFinite(value)) throw Error('Invalid schedule '+date+' '+time)
  return value
}
function config(bundle){
  const {aliases,street_patterns,...general}=bundle.rules
  // Alias effects are already included in the compiled street patterns.
  return {rules:digest([bundle.format,general]),entries:structuredClone(bundle.entries)}
}
function affected(previous,next){
  if(!previous||previous.rules!==next.rules) return ()=>true
  const changed=new Map()
  for(const {id,key,village,patterns} of [...previous.entries,...next.entries]){
    for(const p of patterns){
      const k=json([id,key,village,p])
      if(changed.has(k)) changed.delete(k)
      else changed.set(k,[village,p])
    }
  }
  const patterns=[...changed.values()].map(([v,p])=>[v,new RegExp(p,'u')])
  return fragments=>JSON.parse(fragments).some(([v,t])=>patterns.some(([village,re])=>v===village&&re.test(t)))
}

export function openMonitor(dir){
  mkdirSync(dir,{recursive:true})
  const db=new DatabaseSync(dir+'outages.sqlite')
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
  db.exec(readFileSync(new URL('./monitor.sql',import.meta.url),'utf8'))
  const state=db.prepare('SELECT * FROM matcher_state').get()
  let version=state?.version,previous=state&&JSON.parse(state.config)
  const hashes=new Map(db.prepare("SELECT utility,source_id AS id,hash,payload->>'$.date' date,payload->>'$.revisedAt' revisedAt,payload->>'$.published' published FROM outages").all()
    .map(r=>[key(r),{hash:r.hash,date:r.date,revision:revision(r)}]))
  let match,loaded,expires=0,published=false,statisticsDay,statisticsDirty=true
  const upsert=db.prepare(`
    INSERT INTO outages(utility,source_id,hash,payload,fragments,start,end,status,unresolved,version,first_seen_at,updated_at)
    SELECT value->>'$.r.utility',value->>'$.r.id',value->>'$.hash',value->'$.r',value->'$.result.fragments',
      value->>'$.start',value->>'$.end',value->>'$.status',value->'$.result.unresolved',?,?,?
    FROM json_each(?) WHERE true
    ON CONFLICT(utility,source_id) DO UPDATE SET
      hash=excluded.hash,payload=excluded.payload,fragments=excluded.fragments,start=excluded.start,end=excluded.end,
      status=excluded.status,unresolved=excluded.unresolved,version=excluded.version,
      updated_at=CASE WHEN outages.hash=excluded.hash THEN outages.updated_at ELSE excluded.updated_at END
    RETURNING id,utility,source_id`)
  function replaceLinks(table,ids,links){
    db.prepare('DELETE FROM '+table+' WHERE outage IN (SELECT value FROM json_each(?))').run(ids)
    if(links.length) db.prepare("INSERT INTO "+table+" SELECT value->>0,value->>1 FROM json_each(?)").run(json(links))
  }
  function ingest(input,bundle,now=Date.now()){
    const pending=new Map()
    for(const item of input){
      const saved=hashes.get(key(item))
      const queued=pending.get(key(item))
      const r=normalizeSchedule(item,queued?.r.date||saved?.date,now)
      if(typeof r.id!=='string'||!r.id||!['electricity','gas','water'].includes(r.utility)||typeof r.area!=='string'||typeof r.raw!=='string')
        throw Error('Invalid outage '+r.id)
      if(revision(r)<revision(queued?.r??{})||revision(r)<saved?.revision) continue
      const hash=digest(r)
      if(hash!==saved?.hash) pending.set(key(r),{r,hash})
      else pending.delete(key(r))
    }
    let next
    if(version!==bundle.version){
      next=config(bundle)
      const needs=affected(previous,next)
      if(hashes.size && digest(previous)!==digest(next)){
        const candidates=[]
        for(const row of db.prepare('SELECT id,utility,source_id,hash,fragments FROM outages').all()){
          const k=row.utility+'/'+row.source_id
          if(!pending.has(k)&&needs(row.fragments))
            candidates.push(row.id)
        }
        for(const {payload,hash} of db.prepare('SELECT payload,hash FROM outages WHERE id IN (SELECT value FROM json_each(?))').all(json(candidates))){
          const r=JSON.parse(payload)
          pending.set(key(r),{r,hash})
        }
      }
    }
    if(pending.size||next){
      if(loaded!==bundle.version){
        match=createMatcher(bundle)
        loaded=bundle.version
      }
      const updates=[...pending.values()].map(({r,hash})=>{
        const result=match(r)
        const start=schedule(r.date,r.start),end=schedule(r.end_date||r.date,r.end)
        return {r,hash,result,start,end:end>start?end:null,status:r.cancelled?'Отменено':result.status}
      })
      db.exec('BEGIN IMMEDIATE')
      try{
        if(updates.length){
          const rows=upsert.all(bundle.version,now,now,json(updates))
          const ids=json(rows.map(r=>r.id))
          const results=new Map(updates.map(u=>[key(u.r),u.result]))
          for(const field of ['streets','zones']){
            const links=rows.flatMap(r=>results.get(r.utility+'/'+r.source_id)[field].map(v=>[r.id,v]))
            replaceLinks(field==='streets'?'outage_streets':'outage_districts',ids,links)
          }
        }
        if(next) db.prepare('INSERT OR REPLACE INTO matcher_state VALUES(1,?,?)').run(bundle.version,json(next))
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      for(const {r,hash} of updates) hashes.set(key(r),{hash,date:r.date,revision:revision(r)})
      if(next){previous=next;version=bundle.version}
      published=false
      statisticsDirty ||= updates.length>0
    }
    // Keep analytics off the request path and out of routine feed updates.
    const day=Math.floor((now+4*3600000)/86400000)
    if(statisticsDirty&&day!==statisticsDay){
      const counts=db.prepare("SELECT utility,strftime('%Y-%m',start/1000,'unixepoch','+4 hours') month,count(*) n FROM outages WHERE status='Архив' AND start IS NOT NULL GROUP BY 1,2").all()
      writeChanged(dir+'statistics.json',counts)
      statisticsDirty=false
      statisticsDay=day
    }
    if(!published||now>=expires){
      const result=publish(db,dir,bundle,now,!published)
      expires=result.expires
      published=true
      return {matched:pending.size,published:result.changed}
    }
    return {matched:0,published:false}
  }
  return {ingest,close:()=>db.close()}
}

function writeChanged(file,value){
  const data=json(value)
  if(existsSync(file)&&readFileSync(file,'utf8')===data) return false
  writeFileSync(file+'.tmp',data)
  renameSync(file+'.tmp',file)
  return true
}
function publish(db,dir,bundle,now,refresh){
  const streets=new Map(bundle.directory.map(s=>[s.id,s]))
  const rows=db.prepare("SELECT id,utility,start,end FROM outages WHERE status='Архив' AND start IS NOT NULL AND (end>? OR (end IS NULL AND start>?)) ORDER BY start,id")
    .all(now,now-Math.max(...Object.values(defaultHours))*hour)
  // Keep estimates out of the operator's end field.
  const outages=rows.map(r=>({...r,streets:[],zones:[],expires:r.end??r.start+defaultHours[r.utility]*hour}))
    .filter(r=>r.expires>now)
  const byId=new Map(outages.map(r=>[r.id,r]))
  const ids=json([...byId.keys()])
  if(outages.length) for(const {outage,street} of db.prepare('SELECT * FROM outage_streets WHERE outage IN (SELECT value FROM json_each(?))').all(ids)){
    const r=byId.get(outage)
    r.streets.push(street)
    r.zones.push(...streets.get(street).zones)
  }
  if(outages.length) for(const {outage,district} of db.prepare('SELECT * FROM outage_districts WHERE outage IN (SELECT value FROM json_each(?))').all(ids))
    byId.get(outage).zones.push(district)
  for(const r of outages){
    r.zones=[...new Set(r.zones)]
    if(r.utility==='electricity'&&!r.streets.length&&!r.zones.length) r.city='Ванадзор'
  }
  const directory=digest([bundle.directory,bundle.districts])
  if(refresh){
    writeChanged(dir+'streets-'+directory+'.json',bundle.directory)
    writeChanged(dir+'neighborhoods-'+directory+'.json',bundle.districts)
  }
  const changed=writeChanged(dir+'current.json',{directory,outages})
  return {changed,expires:outages.reduce((min,r)=>Math.min(min,r.expires),Infinity)}
}
