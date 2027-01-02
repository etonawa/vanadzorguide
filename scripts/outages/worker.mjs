import {parsePage,sources,channels,fallback} from './sources.mjs'
import {createMatcher,digest} from '../geography/match.mjs'
import bundle from './dictionary.mjs'

const hour=3600000
const today=now=>new Date(now+4*hour).toISOString().slice(0,10)
const timestamp=(date,time)=>time?Date.parse(date+'T'+time+':00+04:00'):null
const directory=new Map(bundle.directory.map(s=>[s.id,s]))
let match
async function download(url){
  const response=await fetch(url,{signal:AbortSignal.timeout(12000),headers:{Accept:'text/html'}})
  if(!response.ok)throw Error('HTTP '+response.status)
  return response.text()
}
async function collect(name,previous,now){
  const url=sources[name][1]
  const page=parsePage(name,await download(url),today(now))
  if(name==='water'&&previous.ids?.length){
    for(let n=2;!page.ids.some(id=>previous.ids.includes(id));n++){
      if(n>5)throw Error('Water archive gap')
      const next=url+'?page='+n
      const more=parsePage(name,await download(next),today(now),next)
      page.rows.push(...more.rows)
      page.ids.push(...more.ids)
    }
  }
  return page
}
async function update(db,name,prev,now,backup){
  const state=JSON.parse(prev?.state||'{}')
  const {rows,ids}=backup||await collect(name,state,now)
  const seen={},writes=[]
  for(const r of rows){
    const signature=digest([bundle.version,r.raw])
    seen[r.id]=signature
    if(state.seen?.[r.id]===signature)continue
    // Preserve archive identifiers when an operator republishes a known entry.
    const known=await db.prepare("SELECT id,payload FROM notices WHERE id=? OR (utility=? AND start=? AND (payload->>'$.area'=? OR payload->>'$.raw'=?)) OR (payload->>'$.portal_id'=? AND ? IS NOT NULL AND id NOT LIKE 'vj-%') LIMIT 1")
      .bind(r.id,r.utility,timestamp(r.date,r.start),r.area,r.raw,r.portal_id??null,r.portal_id??null).first()
    if(known){
      const old=JSON.parse(known.payload)
      if(backup&&!old.source?.startsWith('https://t.me/'))continue
      if(old.raw===r.raw && !old.live) continue
      if(!old.live && r.utility==='electricity'&&old.area===r.area)continue
      r.id=known.id
      if(r.dateInferred)r.date=old.date
    }
    r.live=true
    const start=timestamp(r.date,r.start)
    let end=timestamp(r.end_date||r.date,r.end)
    if(!Number.isFinite(start)||end!==null&&!Number.isFinite(end))throw Error('Invalid schedule')
    if(end!==null&&end<=start){r.end=null;r.end_date=null;end=null}
    match??=createMatcher(bundle)
    const result=match(r)
    writes.push(db.prepare('INSERT INTO notices VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET start=excluded.start,end=excluded.end,status=excluded.status,payload=excluded.payload,streets=excluded.streets,zones=excluded.zones,unresolved=excluded.unresolved,updated=excluded.updated')
      .bind(r.id,r.utility,start,end,result.status,JSON.stringify(r),JSON.stringify(result.streets),JSON.stringify(result.zones),JSON.stringify(result.unresolved),now))
  }
  writes.push(db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?,?,NULL,0,?)').bind(name,now,now,JSON.stringify({seen,ids:ids.slice(0,10)})))
  await db.batch(writes)
}
async function publish(env,now){
  const {results}=await env.DB.prepare("SELECT utility,start,end,streets,zones,payload->>'$.source' source FROM notices WHERE status='Архив' AND (end>? OR (end IS NULL AND start>?)) ORDER BY start").bind(now,now-4*hour).all()
  const outages=[]
  for(const r of results){
    const expires=r.end??r.start+(r.utility==='electricity'?1:4)*hour
    if(expires<=now)continue
    const streets=JSON.parse(r.streets).map(id=>directory.get(id)).filter(Boolean)
    const zones=[...new Set([...JSON.parse(r.zones),...streets.flatMap(s=>s.zones)])]
    const source=Object.values(sources).some(([,url])=>r.source?.startsWith(url))?r.source:null
    outages.push({utility:r.utility,start:r.start,end:r.end,expires,zones,streets:streets.map(s=>[s.name,s.village].filter(Boolean).join(' · ')),source})
  }
  const health=(await env.DB.prepare('SELECT name,ok,checked,failures FROM sources').all()).results
  const status=Object.entries(sources).map(([name,[utility,,minutes]])=>{
    const record=health.find(s=>s.name===name)
    return {utility,ok:record?.ok||null,failures:record?.failures||0,interval:minutes}
  })
  await env.FEED.put('current',JSON.stringify({generated:now,outages,status,zones:Object.keys(bundle.districts).sort()}))
}
export async function run(env,now){
  const db=env.DB
  const history=(await db.prepare('SELECT * FROM sources').all()).results
  const backups=new Set()
  for(const [name,[,,interval]] of Object.entries(sources)){
    const prev=history.find(r=>r.name===name)
    if(prev&&now-prev.checked<interval*60000-30000)continue
    try{await update(db,name,prev,now)}
    catch(e){
      console.error(name,e.message)
      await db.prepare("INSERT INTO sources VALUES(?,?,NULL,?,1,'{}') ON CONFLICT(name) DO UPDATE SET checked=excluded.checked,problem=excluded.problem,failures=sources.failures+1")
        .bind(name,now,e.message.slice(0,120)).run()
      const utility=sources[name][0]
      if(channels[utility])backups.add(utility)
    }
  }
  for(const utility of backups){
    const name='fallback-'+utility
    try{
      const html=await download('https://t.me/s/'+channels[utility])
      await update(db,name,history.find(r=>r.name===name),now,fallback(utility,html))
    }catch(e){console.error(name,e.message)}
  }
  await publish(env,now)
}
export default {
  async scheduled(event,env){await run(env,event.scheduledTime)},
  async fetch(request,env){
    if(request.method!=='GET'||new URL(request.url).pathname!=='/current.json') return new Response(null,{status:404})
    const data=await env.FEED.get('current')
    return new Response(data,{status:data?200:503,headers:{'Content-Type':'application/json','Cache-Control':data?'public,max-age=60':'no-store','Access-Control-Allow-Origin':'*'}})
  }
}
