import { addressGroups } from './settlements.mjs'
import { normalize,createParser } from './parser.mjs'
import { createHash } from 'node:crypto'

export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

export function patternsFor(s,parser){
  if(!s.village && /^\d+ փողոց$/u.test(normalize(s.original))) return []
  return [...new Set(parser.noticePatterns([s.name,s.original,...s.aliases]).map(re=>re.source))]
}

// Only index patterns with a mandatory literal prefix. Custom expressions
// without that guarantee remain in the fallback bucket for their settlement.
export function compileIndex(entries){
  const index=new Map()
  for(const entry of entries){
    if(!index.has(entry.village)) index.set(entry.village,new Map())
    const buckets=index.get(entry.village)
    entry.patterns.forEach((pattern,order)=>{
      const literal=pattern.match(/^(?:\(\?:\^\| \)|\^)\(([ա-ֆև0-9]{2})[ա-ֆև0-9 ]/u)
      const prefix=literal&&!pattern.includes('|',7)?literal[1]:''
      if(!buckets.has(prefix)) buckets.set(prefix,[])
      buckets.get(prefix).push({entry,order,re:new RegExp(pattern,'u')})
    })
  }
  return index
}

export function matchRow(row,index,parser,fragments=[]){
  const results=new Map()
  if(row.status!=='Архив') return results
  // An institution's namesake is not a street address.
  const area=row.utility==='gas'?row.area.replace(/«[^»]*անվան[^»]*»|[^,;]*անվան[^,;]*(?:դպրոց|քոլեջ)[^,;]*/giu,' '):row.area
  const groups=[...addressGroups(parser.expandStreetLists(area)),...addressGroups(row.extra||'')]
    .filter(g=>!parser.exclusion({area:g.text})).map(g=>({...g,terms:new Set()}))
  for(const {village,text,terms} of groups){
    fragments.push([village,text])
    const buckets=index.get(village)
    if(!buckets) continue
    const prefixes=new Set(['',...text.split(' ').map(w=>w.slice(0,2))])
    const candidates=[...prefixes].flatMap(p=>buckets.get(p)??[]).sort((a,b)=>a.order-b.order)
    for(const {entry,re} of candidates){
      const term=text.match(re)?.[1]
      if(!term) continue
      terms.add(term)
      if(!results.has(entry.key)) results.set(entry.key,term)
    }
  }
  row.unresolved=parser.unresolved(row,groups)
  const hasStreet=[...results.keys()].some(k=>!/^տարոն-[234](?: բելառուսների)?$| թաղամաս$/u.test(k))
  if(row.utility==='gas'&&!hasStreet&&!/(?:փողոց|նրբանց|փակուղ|խճուղ|պողոտ)/iu.test(area)){
    row.status='Пропущено'
    row.review=[row.review,'Газ · нет распознанных улиц'].filter(Boolean).join(' · ')
    if(row.unresolved.length) row.investigation ||= 'Проверить название улицы'
    results.clear()
    row.landmarks=[]
  }
  if(row.utility==='electricity'&&!results.size&&!row.landmarks.length&&!row.zones.length&&!row.villages.length){
    row.city='Ванадзор'
    row.review=[row.review,'Ванадзор · район не указан'].filter(Boolean).join(' · ')
    if(/^(?:(?:ք )?վանաձոր(?: քաղաք)?|vanadzor|ванадзор)?(?: ?(?:մասնակի|\d+))?$/u.test(normalize(row.area))) row.unresolved=[]
  }
  return results
}

export function createMatcher(bundle){
  const parser=createParser(name=>bundle.rules[name])
  const index=compileIndex(bundle.entries)
  const ids=new Map(bundle.entries.map(s=>[s.key,s.id]))
  return input=>{
    const [row]=parser.parse([input])
    const fragments=[]
    const hits=matchRow(row,index,parser,fragments)
    const streets=new Set([...hits.keys(),...row.landmarks.map(l=>l.key)].map(k=>ids.get(k)))
    if(streets.has(undefined)) throw Error('Unknown street in matching dictionary')
    return {fragments,status:row.status,streets:[...streets],zones:row.zones,unresolved:row.unresolved??[]}
  }
}
