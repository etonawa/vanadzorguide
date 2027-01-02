const gas='https://armenia-am.gazprom.com/notice/announcement/'
export const sources={
  ena:['electricity','https://www.ena.am/Info.aspx?id=5&lang=1',5],
  water:['water','https://customers.vjur.am/',5],
  vtar:['gas',gas+'vtar/',10],
  plan:['gas',gas+'plan/',30],
  connections:['gas',gas+'textpage202/',30]
}
const local=/վանաձոր|վանաձր|գուգարք|դարպաս|դարբաս|vanadzor|ванадзор/iu
const months='հունվար փետրվար մարտ ապրիլ մայիս հունիս հուլիս օգոստոս սեպտեմբեր հոկտեմբեր նոյեմբեր դեկտեմբեր'.split(' ')
const monthDay=new RegExp('('+months.join('|')+')[ա-ֆ]*\\s+(\\d{1,2})(?!\\d)','giu')
const plain=s=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
const pad=n=>String(n).padStart(2,'0')
function calendar(m,base){
  const month=months.indexOf(m[1].toLowerCase())+1
  const diff=month-Number(base.slice(5,7))
  return (Number(base.slice(0,4))+(diff < -6?1:diff>6?-1:0))+'-'+pad(month)+'-'+pad(m[2])
}
function iso(s){return s.split('.').reverse().join('-')}
function notices(name,raw,id,today,source){
  const utility=sources[name][0]
  const published=raw.match(/^\d\d\.\d\d\.\d{4}/)?.[0]
  const base=published?iso(published):today
  const text=raw.replace(/[։]/gu,':').replace(/(\d\d)\.(\d\d)(?![.\d])/g,'$1:$2')
  const intervals=[...text.matchAll(/(\d{1,2}:\d\d)\s*(?:-|–|—|֊|ից|մինչև)[^:]{0,65}?(\d{1,2}:\d\d)/gu)]
  if(!intervals.length){
    const start=/(\d{1,2}:\d\d)/.exec(text)
    if(!start) throw Error('Missing start')
    intervals.push(start)
  }
  return intervals.flatMap((m,i)=>{
    const dates=[...text.slice(0,m.index).matchAll(monthDay)]
    const date=dates.length?calendar(dates.at(-1),base):today
    const until=[...m[0].matchAll(monthDay)].at(-1)
    const end_date=until?calendar(until,date):date
    const part=text.slice(m.index+m[0].length,intervals[i+1]?.index)
    const place=part.search(local)
    if(place<0&&intervals.length>1) return []
    const area=(place<0?raw:part.slice(place)).split(/ ջրամատակարարում| գազասպառողների| գազամատակարարում|[։:]\s+[Ա-Ֆ][ա-ֆ]+ (?:գյուղ|քաղաք)/u)[0].trim()
    const start=m[1].padStart(5,'0')
    return [{utility,id:(id||name+'-'+(published||dates.length?date:'undated')+'-'+start+'-'+area)+(intervals.length>1?'-'+i:''),
      raw,area,date,start,end:m[2]?.padStart(5,'0')||null,end_date,source,
      dateInferred:!dates.length,cancelled:/չեղարկ|չի իրականացվի/iu.test(raw)}]
  })
}
export function parsePage(name,html,today,source=sources[name][1]){
  const rows=[],ids=[]
  if(name==='ena'){
    const table=html.match(/<table[^>]*_vtarayin"[^>]*>([\s\S]*?)<\/table>/i)?.[1]
    const plan=html.match(/_attenbody">([\s\S]*?)<h4[^>]*_titleVtarayin/i)?.[1]
    if(!table?.includes('Անջատման')||plan===undefined) throw Error('Unexpected ENA layout')
    for(const line of table.split(/<\/tr>/i)){
      if(!local.test(line))continue
      const cells=[...line.matchAll(/<td[^>]*>(.*?)<\/td>/gis)].map(m=>plain(m[1]))
      const stamp=cells[0]?.match(/^(\d\d\.\d\d\.\d{4}) (\d\d:\d\d)$/)
      if(!stamp||!cells[1]) throw Error('Unexpected ENA row')
      const date=iso(stamp[1]),start=stamp[2],area=cells[1]
      rows.push({id:'ena-'+date+'-'+start.replace(':','')+'-'+area,utility:'electricity',date,start,area,source,raw:cells.join(' ')})
    }
    const raw=plain(plan)
    if(local.test(raw))rows.push(...notices(name,raw,null,today,source))
  }else if(name==='water'){
    for(const block of html.split(/id="accordion(?=\d+")/).slice(1)){
      const id=block.split('"',1)[0]
      const body=block.split('id="accord'+id+'"')[1]
      if(!body)throw Error('Unexpected water panel')
      ids.push(id)
      const raw=plain(block.slice(block.indexOf('>')+1).split(/<\/div>\s*<\/div>\s*<\/div>\s*<\/div>/)[0])
      if(local.test(raw)) rows.push(...notices(name,raw,'vj-'+id,today,source+'#accord'+id)
        .map(r=>({...r,portal_id:id})))
    }
    if(!ids.length)throw Error('No water panels')
  }else{
    const segment=html.split('<h1>')[1]?.split('<div noindex="true"')[0]
    if(!segment||!/(Գազամատակարարման|Նոր բաժանորդների)/u.test(segment))throw Error('Unexpected gas layout')
    const body=plain(segment.split('</h1>')[1]||'')
    for(const raw of body.split(/(?=\d\d\.\d\d\.\d{4})/)){
      if(local.test(raw))rows.push(...notices(name,raw,null,today,source))
    }
  }
  return {rows,ids}
}

export const channels={water:'VeoliaJur',gas:'gazpromarmenianotice'}
// Invoke only after an operator page fails. Never use reposts or other channels.
export function fallback(utility,html){
  const channel=channels[utility], rows=[]
  if(!channel||!html.includes('data-post="'+channel+'/'))throw Error('Unavailable fallback')
  for(const part of html.split('data-post="'+channel+'/').slice(1)){
    const id=part.match(/^\d+/)?.[0]
    const time=Date.parse(part.match(/datetime="([^"]+)"/)?.[1])
    const raw=plain(part.match(/<div class="tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/)?.[1]||'')
    if(!local.test(raw)||!id||!Number.isFinite(time))continue
    const day=new Date(time+14400000).toISOString().slice(0,10)
    const source='https://t.me/'+channel+'/'+id
    rows.push(...notices(utility==='water'?'water':'connections',raw,'tg-'+channel+'-'+id,day,source))
  }
  return {rows,ids:[]}
}
