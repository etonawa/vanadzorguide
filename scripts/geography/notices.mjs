import { readFileSync, readdirSync } from 'node:fs'

const village = /Գուգարք|Դարպաս/iu
const ignoredLocations = [
  {name:'Мельница',aliases:['Ալրաղաց']},
  {name:'Село Базум',pattern:/^(?:բազում(?: գյուղ[ա-ֆ]*)?|բազումի (?:9|15) ?(?:փ|փողոց[ա-ֆ]*))$/u},
  {name:'Лернапат',pattern:/^լեռնապատ(?: գյուղ[ա-ֆ]*)?$/u},
  {name:'Азнвадзор',pattern:/^ազնվաձոր(?: գյուղ[ա-ֆ]*)?$/u},
  {name:'Лернаджур',pattern:/^լեռնաջուր(?: գյուղ[ա-ֆ]*)?$/u},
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
  return ignoredLocations.find(({name,aliases=[],pattern})=>
    pattern?.test(key)||[name,...aliases].some(label=>locationKey(label)===key)
  )?.name
}

// Exclude a whole notice only if every listed location is out of scope.
export function exclusion({id,area}) {
  if(id==='h179845-1') return 'Спитак'
  const locations=expandStreetLists(area??'').split(/[,;\n]|\s+և\s+/u)
    .map(part=>part.trim()).filter(part=>part&&!/^(?:ք )?վանաձոր$/u.test(normalize(part)))
  const reasons=locations.map(ignoredLocation)
  return reasons.length && reasons.every(Boolean) ? [...new Set(reasons)].join(', ') : null
}
const reviewNotes = new Map([
  ['h180094-1','Указана только часть Ванадзора'],
  ['h184459-1','Упомянуты Ванадзор и несколько сёл. Расположение энергетических площадок не установлено.'],
  ['e22','VANADZOR, 37 · нет названия улицы'],
  ['g947-2','Атарбекяна — прежнее название улицы Сарояна (Димац).'],
  ['g1101-1','«Կարմիր Խաչ» отнесено к Тарону только в этом сообщении по прямому указанию Тарона-4.'],
  ['h186491-1','Посёлок «Робот» пропущен в этом сообщении. Район неизвестен.']
])
const skipped=new Set(['h180094-1','e22','h184459-1'])
// Only these reviewed excerpts can be assigned wholesale from a village mention.
const villageOnlyNotices=new Set([
  'g1005','g1116','v15211','v15220','h181419-village','h181455-village','h181639-village',
  'v15104','h181544-village','h181754-village','h182710-village','h184056-village'
])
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
const locationAliases=[
  {re:/(?:^| )(ջէկ (?:[cс]6-6|տնակներ(?:ի)?))(?= |$)/u,zone:'Тарон',search:'ТЭЦ'},
  {re:/(?:^| )(լագերի [89])(?= |$)/u,zone:'Лагер'},
  {re:/(?:^| )(գ շահումյան|շահումյան գյուղ[ա-ֆ]*)(?= |$)/u,zone:'Варданлу, Хндзорут, Шаумян',target:'село Шаумян'},
  {re:/(?:^| )(մին ?էներգո)(?= |$)/u,zone:'Тарон',target:'квартал Энергетиков',search:'Минэнерго'},
  {re:/(?:^| )((?:(?:հ|հովհաննես) )?թումանյանի? հրապարակ[ա-ֆ]*)(?= |$)/u,zone:'Кентрон',target:'площадь Туманяна'},
  {re:/(?:^| )(ածխահատներ(?:ի)?)(?= |$)/u,zone:'Тарон',target:'квартал Шахтёров'},
  {re:/(?:^| )(դարպաս [23])(?= |$)/u,zone:'Дарпас'},
  {re:/(?:^| )(բուլղարական (?:1 և 2 )?(?:ավան|թաղամաս)[ա-ֆ]*)(?= |$)/u,zone:'Базум',target:'Болгарский район'},
  {re:/(?:^| )(կանակա|канака)(?= |$)/u,zone:'Тарон',search:'Канака'},
  {re:/(?:^| )(մմշ|ммш|մեքենաշինարարներ(?:ի)?)(?= |$)/u,zone:'Тарон',target:'квартал Машиностроителей',search:'ММШ ՄՄՇ Մեքենաշինարարների'},
  {re:/(?:^| )((?:հ|հայկի?) հրապարակ[ա-ֆ]*)(?= |$)/u,target:'площадь Айка'},
  {re:/(?:^| )(բելառուսական թաղամաս[ա-ֆ]*|բել[աո]ռուսներ(?:ի)?)(?= |$)/u,zone:'Тарон'}
]
export function aliasLinks(area){
  const text=normalize(area)
  return locationAliases.flatMap(({re,zone,target,search})=>
    [...text.matchAll(new RegExp(re,'gu'))].map(m=>({term:m[1],zone,target:target??zone,search})))
}
// The provider prefixes these two Darpas addresses with Taron-3.
// Keep the original wording in the archive, remove only this prefix for matching.
export function matchingArea(area){
  return area.replace(/«?Տարոն[ -]3»?\s+թաղամասի\s+(?=Դարպաս [23](?:\s|,|$))/giu,'')
}
export function directZones(area){
  area=matchingArea(area)
  const text=normalize(area)
  const zones=[]
  if(/(?:^| )բազում թաղ/u.test(text)) zones.push('Базум')
  if(/(?:^| )խնձորուտ թաղ/u.test(text)) zones.push('Варданлу, Хндзорут, Шаумян')
  if(/(?:^| )տարոն(?:[ -][234])?(?= |$)/u.test(text)) zones.push('Тарон')
  return [...new Set([...zones,...aliasLinks(area).map(p=>p.zone).filter(Boolean)])]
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
    // The twelve reviewed village excerpts can include other towns and time slots.
    // Never run the city street matcher over the full provider post.
    const villageOnly=row.status==='Проверить село' && villageOnlyNotices.has(row.id)
    row.review=reviewNotes.get(row.id)??''
    if(skipped.has(row.id)) row.status='Пропущено'
    row.zones=row.status==='Архив'?directZones(row.area):[]
    row.landmarks=row.status==='Архив'?landmarkLinks(row.area):[]
    row.aliases=row.status==='Архив'?aliasLinks(row.area):[]
    if(row.id==='g1101-1' && row.zones.includes('Тарон'))
      row.aliases.push({term:'կարմիր խաչ',zone:'Тарон',target:'Тарон',search:'Красный Крест'})
    // Only infer the spelling from a Vanadzor excerpt listing nearby villages.
    if(row.status==='Архив' && /(?:Լեռնապատ|Լեռնաջուր|Ազնվաձոր)/iu.test(row.area)
        && /(?:^| )դարբաս(?= |$)/u.test(normalize(row.area))){
      row.aliases.push({term:'դարբաս',zone:'Дарпас',target:'Дарпас'})
      if(!row.zones.includes('Дарпас')) row.zones.push('Дарпас')
      row.review='Դարբաս — предположительно Дарпас по контексту списка сёл.'
    }
    row.review=[row.review,...row.landmarks.map(l=>l.note)].filter(Boolean).join(' · ')
    row.villages = [...new Set(row.raw.match(/Գուգարք|Դարպաս/gu)||[])]
    if(villageOnly && row.villages.length){
      row.status='Архив'
      row.zones=row.villages.map(v=>v==='Գուգարք'?'Гугарк':'Дарпас')
    }
    if(row.zones.includes('Дарпас')&&!row.villages.includes('Դարպաս')) row.villages.push('Դարպաս')
    if (row.id==='v12455') row.extra=row.raw.match(/գ\.Գուգարք .*?(?=ջրամատակարարումը)/u)?.[0]
  }
  return rows
}

export const normalize = s => s.toLowerCase().replace(/եւ/g,'և').replace(/(\d+)-(ին|րդ)/g,'$1')
  .replace(/[.․՝,։«»]/g,' ').replace(/\s+/g,' ').trim()

// Mentions are search hints only. Never infer affected buildings from a name.
const variants=new Map([
  ['Ներսիսյան փողոց','Ներսիսյան կոոպերատիվ'],
  ['Զեյթուն փողոց','Ձեյթունի փողոց'],
  ['Քոթեջ 2-րդ փողոց','Քոթեջային 2-րդ փողոց'],
  ['Տարոն-4 Բելառուսների',['Բելոռուսների','Բելառուսների','Բելառուսական թաղամաս']],
  ['Նաիրի փողոց','Հաղթանակի փողոց'],
  ['Աճառյան նրբանցք','Աճառյան'],
  ['Չապաևի փողոց',['Մելքոնյան փողոց','Մոնթե Մելքոնյան փողոց']],
  ['Երկաթուղայինների փողոց','Երկաթուղային փողոց'],
  ['Խորենացի փողոց','Խորենացու փողոց'],
  ['Հովսեփ Էմին փողոց','Հ Էմինի փողոց'],
  ['Վիկտոր Համբարձումյան փողոց','Համբարձումյան փողոց'],
  ['Իսրայել Օրի փողոց','Իսրայել Օրու փողոց'],
  ['Չերնիշևսկի փողոց','Չերնիշևսկու փողոց'],
  ['Նիզամի փողոց','Նիզամու փողոց'],
  ['Բարեկամություն փողոց','Բարեկամության փողոց'],
  ['Վերածնունդ փողոց','Վերածննդի փողոց'],
  ['Շիրակացու փողոց','Շիրակացի փողոց'],
  ['Սեբաստիայի փողոց','Սեբաստիա փողոց'],
  ['Մալաթիայի փողոց','Մալաթիա փողոց'],
  ['Սուխումի փողոց','Սուխումիի փողոց'],
  ['Ճավճավաձե փողոց','Ճավճավաձեյի փողոց'],
  ['Գրիբոյեդովի փողոց','Գրիբայեդովի փողոց'],
  ['Րաֆֆու փողոց','Ռաֆֆու փողոց'],
  ['Ֆիդայիների փողոց','Ֆիդայինների փողոց'],
  ['Նելսոն Ստեփանյան փողոց',['Ն Ստեփանյան փողոց','Ստեփանյան փողոց']],
  ['Ստեփանյան փողոց 1-ին նրբանցք','Ն Ստեփանյան փողոցի 1-ին նրբանցք'],
  ['Մարգարյան փողոցի նրբանցք','Մարգարյան նրբանցք'],
  ['Սասունցիների փողոց',['Սասունցիների նրբանցք','Սասունցիներ փողոց']],
  // Both orders of the parenthetical alias occur in g892-1 and g950-1.
  ['Սանկտ-Պետերբուրգի փողոց',['Սանկտ Պետերբուրգի փողոց','Լենինգրադյան փողոց']],
  ['Բանակի փողոց',['Բանակի փակուղի','Բանակի նրբանցք']],
  ['Մոսկովյան փողոց','Մոսկովյան փակուղի'],
  ['Մաշտոցի փողոց','Մաշտոցի նրբանցք'],
  ['Սունդուկյանի փողոց','Սունդուկյան փակուղի'],
  ['Հյուսիսային փողոց','Հյուսիսային նրբանցք'],
  ['Թևոսյան փողոց',['Թեվոսյան փողոց','Թևոսյան փակուղի']],
  ...[1,2,3,4,5,6].map(n=>['Նարեկացի '+n+(n===1?'-ին':'-րդ')+' փակուղի','Նարեկացու '+n+' փակուղի']),
  // Unnumbered branches explicitly assigned to their parent streets.
  ['Լազյան փողոց','Լազյան փակուղի'],
  ['Մյասնիկյան փողոց','Մյասնիկյան նրբանցք'],
  ['Պարույր Սևակի փողոց',['Պ Սևակի փողոց','Պ Սեվակի փողոց']],
  ['Տերյանի փողոց','Տերյանի փակուղի'],
  ['Բաթումի փողոց',['Բաթումի նրբանցք','Բաթումի փակուղի']],
  ['Կարբիշեվի փողոց',['Կարբիշևի փողոց','Կարբիշևի նրբանցք','Կարբիշևի փակուղի']],
  ['Բանիյո փողոց',['Բանյոյի փողոց','Բանյո փողոց']],
  ['Գրիգոր Լուսավորիչ փողոց',['Գր Լուսավորիչ փողոց','Գր Լուսավորչի փողոց','Գրիգոր Լուսավորչի փողոց']],
  ['Գարեգին Նժդեհի փողոց','Նժդեհի փողոց'],
  ['Մխիթար Գոշ փողոց','Գոշի փողոց'],
  ['Մխիթար Հերացու փողոց',['Հերացու փողոց','Հերացի փողոց']],
  ['Մարտի 8 փողոց','Մարտի 8-ի փողոց'],
  ['Կիլիկիա փողոց','Կիլիկիայի փողոց'],
  ['Ստեփան Զորյան փողոց',['Զորյան փողոց','Զորյան նրբանցք','Զորյյան փողոց']],
  ['Սայաթ-Նովա փողոց','Սայաթ-Նովայի փողոց'],
  ['Զորավար Անդրանիկի փողոց','Զ Անդրանիկի փողոց'],
  ['Երևանյան խճուղի','Երեվանյան խճուղի'],
  ['Կարեն Դեմիրճյան փողոց',['Կ Դեմիրճյան փողոց','Կ Դեմիրճյան նրբանցք','Կարեն Դեմիրճյան նրբանցք']],
  ['Կարեն Դեմիրճյան 1-ին նրբանցք','Կ Դեմիրճյանի 1-ին նրբանցք'],
  ['Դերենիկ Դեմիրճյան փողոց','Դ Դեմիրճյան փողոց'],
  ['Տիգրան Մեծի պողոտա','Տ Մեծի պողոտա'],
  ['Թևոսյան նրբանցք','Թեվոսյան նրբանցք'],
  ['Նարեկացի փողոց',['Նարեկացու փողոց','Նարեկացու 5-րդ փողոց']],
  ...[2,3,4].map(n=>['Տարոն-'+n,'Տարոն '+n])
])
export function noticePatterns(names) {
  const labels=names.flatMap(name=>[name].concat(variants.get(name)??[]))
  return [...new Set(labels.flatMap(name=>[name,name.replaceAll('եվ','և'),name.replaceAll('և','եվ')]))]
    .map(matcher).filter(Boolean)
}

// Expand shared prefixes before splitting the address list at commas.
export function expandStreetLists(area){
  // Require a named series and a street marker. House intervals stay intact.
  return matchingArea(area).replace(/[֊‐‑–—]/gu,'-').replace(/(\d+)-?(?:ին|րդ)(?![ա-ֆ])/giu,'$1')
    .replace(/Տավրոսի\s*,\s*(?=Տավրոսի\s+\d)/giu,'')
    .replace(/[()]/gu,' ')
    .replace(/(Տավրոս|Խնձորուտ|Բազումի|Քիմիագործների)(?:ի| թաղամասի)?\s+(\d+(?:\s*-\s*\d+)?(?:(?:,\s*|\s+և\s+)\d+(?:\s*-\s*\d+)?)*)\s*(?:փողոց[ա-ֆ]*|փ(?:[.․]|(?=\s|,|$)))/giu,
      (source,place,list)=>{
        const numbers=[]
        for(const part of list.split(/,|և/u)){
          const [start,end=start]=part.split('-').map(Number)
          if(start<1||end<start||end>99) return source
          for(let n=start;n<=end;n++) numbers.push(n)
        }
        const prefix=/Տավրոս/iu.test(place)?'Տավրոսի':place
        return numbers.map(n=>prefix+' '+n+' փողոց').join(', ')+' '
      })
    .replace(/Խնձորուտ\s+(\d+(?:,\s*\d+)+)(?=,\s*[ա-ֆ]+\s+փողոցներ)/giu,
      (_,list)=>list.split(',').map(n=>'Խնձորուտ '+n.trim()).join(', '))
    .replace(/(\d)(?=նրբ|փակ|փ[.․])/giu,'$1 ')
    .replace(/([.․])\s*(?=Տավրոսի\s+\d)/giu,'$1, ')
}
export function matcher(name) {
  if (ignoredLocation(name)) return null
  if(normalize(name)==='գր լուսավորչի փողոց')
    return /(?:^| )(գր լուսավորչի(?: 1 (?:նրբանցքի|նրբանցի|նրբ))?)(?= |$)/u
  if(normalize(name)==='նարեկացու 5 փողոց') return /(?:^| )(նարեկացու 5 (?:փողոց[ա-ֆ]*|փ))(?= |$)/u
  if(normalize(name)==='քիմիագործների փողոց') return /(?:^| )(քիմիագործների)(?= |$)(?! \d+ փողոց)/u
  if(normalize(name)==='թումանյան փողոց') return /(?:^| )(թումանյանի?)(?= |$)(?! (?:հրապարակ|նրբ|փակ))/u
  // Լոռու alone can introduce the province, so require the highway marker.
  if(normalize(name)==='լոռու խճուղի') return /(?:^| )(լոռու խճ(?:ուղ[ա-ֆ]*)?)(?= |$)/u
  if(normalize(name)==='երեվանյան խճուղի') return /(?:^| )(երեվանյան խճ(?:ուղ[ա-ֆ]*)?)(?= |$)/u
  const key=normalize(name).replace(/ (փողոց|պողոտա|խճուղի|նրբանցք|փակուղի)$/u,'')
  const numbered=key.match(/^խնձորուտի? (\d+)$/u)
  if(numbered) return new RegExp('(?:^| )(խնձորուտի? '+numbered[1]+')(?= |$)','u')
  if(key==='նարեկացու') return /(?:^| )(նարեկացու)(?= |$)(?! \d+ (?:փողոց|փակ))/u
  if(/^\d+$/u.test(key) && normalize(name).endsWith(' փողոց'))
    return new RegExp('^('+key+' (?:փողոց[ա-ֆ]*|փ))(?= |$)','u')
  if (!/^[ա-ֆև][ա-ֆև \d-]{3,}$/u.test(key)) return null
  const stem=key.replace(/ի$/u,'')
  const type=normalize(name).slice(key.length).trim()
  const suffix={նրբանցք:'նրբ',փակուղի:'փակ'}[type]
  return new RegExp('(?:^| )('+stem+'ի?)(?![ա-ֆև0-9-])'+
    (suffix?'(?= '+suffix+')':type?'(?! (?:նրբ|փակ))':''),'u')
}
