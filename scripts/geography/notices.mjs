import { readFileSync, readdirSync } from 'node:fs'

const village = /Գուգարք|Դարպաս/iu
const ignoredLocations = [
  {name:'Пушкинский перевал',aliases:['Պուշկինի լեռնանցք','Պուշկինի լեռնանցկ']},
  {name:'Տ-5-45'},
  {name:'Տ-5-43'},
  {name:'Տ-5-39'}
]
function locationKey(value) {
  return normalize(value).replace(/^(?:ք )?վանաձոր /u,'')
    .replace(/\s*[-֊‐‑–—]\s*/gu,'-')
}
function ignoredLocation(value) {
  const key=locationKey(value)
  return ignoredLocations.find(({name,aliases=[]})=>
    [name,...aliases].some(label=>locationKey(label)===key)
  )?.name
}

// Exclude a whole notice only if every listed location is out of scope.
export function exclusion({id,area}) {
  if(id==='h179845-1') return 'Спитак'
  const locations=(area??'').split(/[,;\n]|\s+և\s+/u)
    .map(part=>part.trim()).filter(part=>part&&!/^(?:ք )?վանաձոր$/u.test(normalize(part)))
  const reasons=locations.map(ignoredLocation)
  return reasons.length && reasons.every(Boolean) ? [...new Set(reasons)].join(', ') : null
}
const reviewNotes = new Map([
  ['h180094-1','Указана только часть Ванадзора'],
  ['h184459-1','Упомянуты Ванадзор и несколько сёл. Расположение энергетических площадок не установлено.'],
  ['e22','VANADZOR, 37 · нет названия улицы'],
  ['g947-2','Атарбекяна · нет подтверждённого соответствия в справочнике'],
  ['g1101-1','Машиностроителей · квартал в Тароне. Местоположение «Կարմիր Խաչ» не подтверждено.']
])
const skipped=new Set(['h180094-1','e22','g947-2','h184459-1'])
// Match only Vanadzor excerpts. Individual business names are ambiguous.
export function landmarkLinks(area){
  const text=normalize(area.replace(/[()՝:;`]/gu,' '))
  if(village.test(text)) return []
  const links=[]
  const park=text.match(/(?:^| )(արցախի պուրակ(?:ին|ի|ը|ում|ից)?)(?= |$)/u)
  if(park) links.push({key:'մհեր մկրտչյանի փողոց',term:park[1],note:'Парк Арцах · район улицы Мгера Мкртчяна'})
  const route=text.match(/(?:^| )(հին եկեղեցուց մինչև թթու ջուր(?:ը)?)(?= |$)/u)
  if(route) links.push({key:'բոշյան փողոց',term:route[1],note:'От старой церкви до минерального источника · улица Бошяна'})
  return links
}
// Only use the local excerpt. A single post can cover several places and time slots.
export function directZones(area){
  const text=normalize(area)
  const zones=[]
  if(/(?:^| )բազում թաղ/u.test(text)) zones.push('Базум')
  if(/(?:^| )խնձորուտ թաղ/u.test(text)) zones.push('Варданлу, Хндзорут, Шаумян')
  if(/(?:^| )(?:տարոն(?:[ -][234])?|մեքենաշինարարներ(?:ի)?)(?= |$)/u.test(text)) zones.push('Тарон')
  return zones
}
export function notices(archive, cache) {
  const rows = archive.map(({id,area,raw,source,utility}) => {
    const reason=exclusion({id,area})
    return {id, source, utility, area, raw, status:reason?reason+' · исключено':'Архив'}
  })
  const ids = new Set(rows.map(r=>r.id.split('-')[0]))
  const read = path => readFileSync(cache+'/'+path,'utf8')
  for (const file of readdirSync(cache+'/cache').filter(f=>/^[gv]\d+\.json$/.test(f))) {
    const water=file.startsWith('v')
    for (const p of JSON.parse(read('cache/'+file))) {
      const id=file[0]+p.id
      if (ids.has(id)||!p.date.startsWith('2026')||!village.test(p.text)) continue
      ids.add(id)
      rows.push({id,utility:water?'water':'gas',source:'https://t.me/'+(water?'VeoliaJur':'gazpromarmenianotice')+'/'+p.id,
        raw:p.text,area:'',status:'Проверить село'})
    }
  }
  for (const id of readdirSync(cache).filter(f=>/^h\d+$/.test(f))) {
    const html=read(id)
    if (!/"datePublished":"2026/.test(html)) continue
    const lines=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
      .split(/<\/(?:p|li|div)>/).map(s=>s.replace(/<[^>]+>/g,'').replace(/&(?:nbsp|emsp);/g,' ').trim())
      .filter(s=>village.test(s)).map(s=>s.replaceAll('&laquo;','«').replaceAll('&raquo;','»').replaceAll('&ndash;','–'))
    if (lines.length) rows.push({id:id+'-village',source:'https://hetq.am/hy/article/'+id.slice(1),
      utility:'electricity',area:'',raw:lines.join('\n'),status:'Проверить село'})
  }
  // Keep village context separate from the original Vanadzor excerpt.
  for (const row of rows) {
    row.review=reviewNotes.get(row.id)??''
    if(skipped.has(row.id)) row.status='Пропущено'
    row.zones=row.status==='Архив'?directZones(row.area):[]
    row.landmarks=row.status==='Архив'?landmarkLinks(row.area):[]
    row.review=[row.review,...row.landmarks.map(l=>l.note)].filter(Boolean).join(' · ')
    row.villages = row.id==='g845-1' ? [] : [...new Set(row.raw.match(/Գուգարք|Դարպաս/gu)||[])]
    if (row.id==='v12455') row.extra=row.raw.match(/գ\.Գուգարք .*?(?=ջրամատակարարումը)/u)?.[0]
  }
  return rows
}

export const normalize = s => s.toLowerCase().replace(/եւ/g,'և').replace(/(\d+)-(ին|րդ)/g,'$1')
  .replace(/[.․՝,։«»]/g,' ').replace(/\s+/g,' ').trim()

// Mentions are search hints only. Never infer affected buildings from a name.
const variants=new Map([
  ['Կարեն Դեմիրճյան փողոց','Կ Դեմիրճյան փողոց'],
  ['Կարեն Դեմիրճյան 1-ին նրբանցք','Կ Դեմիրճյանի 1-ին նրբանցք'],
  ['Դերենիկ Դեմիրճյան փողոց','Դ Դեմիրճյան փողոց'],
  ['Տիգրան Մեծի պողոտա','Տ Մեծի պողոտա'],
  ['Թևոսյան փողոց','Թեվոսյան փողոց'],
  ['Թևոսյան նրբանցք','Թեվոսյան նրբանցք'],
  ['Նարեկացի փողոց','Նարեկացու փողոց'],
  ...[2,3,4].map(n=>['Տարոն-'+n,'Տարոն '+n])
])
export function noticePatterns(names) {
  return [...new Set(names)].flatMap(name=>[name,variants.get(name)].filter(Boolean)).map(matcher).filter(Boolean)
}

// Expand shared prefixes before splitting the address list at commas.
export function expandStreetLists(area){
  return area.replace(/Խնձորուտ(?:ի| թաղամասի)?\s+(\d+(?:-(?:ին|րդ))?(?:(?:,\s*|\s+և\s+)\d+(?:-(?:ին|րդ))?)*)\s*(?:փողոց[ա-ֆ]*|փ[.․])/giu,
    (_,list)=>list.match(/\d+/g).map(n=>'Խնձորուտ '+n+' փողոց').join(', '))
}
export function matcher(name) {
  if (ignoredLocation(name)) return null
  // Լոռու alone can introduce the province, so require the highway marker.
  if(normalize(name)==='լոռու խճուղի') return /(?:^| )(լոռու խճ(?:ուղ[ա-ֆ]*)?)(?= |$)/u
  const key=normalize(name).replace(/ (փողոց|պողոտա|խճուղի|նրբանցք|փակուղի)$/u,'')
  const numbered=key.match(/^խնձորուտի? (\d+)$/u)
  if(numbered) return new RegExp('(?:^| )(խնձորուտի? '+numbered[1]+')(?= |$)','u')
  if(key==='նարեկացու') return /(?:^| )(նարեկացու)(?= |$)(?! \d+ (?:փողոց|նրբ|փակ))/u
  if(/^\d+$/u.test(key) && normalize(name).endsWith(' փողոց'))
    return new RegExp('^('+key+' (?:փողոց[ա-ֆ]*|փ))(?= |$)','u')
  if (!/^[ա-ֆև][ա-ֆև \d-]{3,}$/u.test(key)) return null
  const stem=key.replace(/ի$/u,'')
  const type=normalize(name).slice(key.length).trim()
  const suffix={նրբանցք:'նրբ',փակուղի:'փակ'}[type]
  return new RegExp('(?:^| )('+stem+'ի?)(?![ա-ֆև0-9-])'+
    (suffix?'(?= '+suffix+')':type?'(?! (?:նրբ|փակ))':''),'u')
}
