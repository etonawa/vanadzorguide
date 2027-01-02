export const normalize = s => s.toLowerCase().replace(/եւ/g,'և').replace(/(\d+)-(ին|րդ)/g,'$1')
  .replace(/[.․՝,։«»]/g,' ').replace(/\s+/g,' ').trim()

export function createParser(records){
  const village = /Գուգարք|Դարպաս/iu
  const excludedNames=records('excluded_names')
  const ignoredLocations=records('excluded_locations').map(({name,pattern})=>({
    name,pattern:pattern?new RegExp(pattern,'u'):undefined,
    keys:new Set([name,...excludedNames.filter(v=>v.location===name).map(v=>v.alias)].map(locationKey))
  }))
  function locationKey(value) {
    return normalize(value).replace(/^(?:ք )?վանաձոր /u,'')
      .replace(/\s*[-֊‐‑–—]\s*/gu,'-')
  }
  function ignoredLocation(value) {
    const key=locationKey(value)
    return ignoredLocations.find(({keys,pattern})=>
      pattern?.test(key)||keys.has(key)
    )?.name
  }

  // Exclude a whole notice only if every listed location is out of scope.
  function exclusion({id,area}) {
    if(reviews.get(id)?.decision==='exclude') return reviews.get(id).note
    const locations=expandStreetLists(area??'').split(/[,;\n]|\s+և\s+/u)
      .map(part=>part.trim()).filter(part=>part&&!/^(?:ք )?վանաձոր$/u.test(normalize(part)))
    const reasons=locations.map(ignoredLocation)
    return reasons.length && reasons.every(Boolean) ? [...new Set(reasons)].join(', ') : null
  }
  const reviews=new Map(records('notice_reviews').map(r=>[r.id,r]))
  const excerpts=new Map(records('extra_excerpts').map(r=>[r.id,new RegExp(r.pattern,'u')]))
  const districtOverrides=records('notice_districts')
  const landmarks=records('landmarks').map(r=>({...r,re:new RegExp('(?:^| )('+r.pattern+')(?= |$)','u')}))
  // Match only Vanadzor excerpts. Individual business names are ambiguous.
  function landmarkLinks(area){
    const text=normalize(area.replace(/[()՝:;`]/gu,' '))
    if(village.test(text)) return []
    const links=[]
    for(const {re,street_id:key,note} of landmarks){
      const match=text.match(re)
      if(match) links.push({key,term:match[1],note})
    }
    return links
  }
  // Only use the local excerpt. A single post can cover several places and time slots.
  const locationAliases=records('district_patterns').map(r=>({
    re:new RegExp(r.pattern,'gu'),zone:r.zone??undefined,target:r.target,search:r.search??undefined
  }))
  const direct=records('direct_districts').map(r=>({...r,re:new RegExp(r.pattern,'u')}))
  function aliasLinks(area,text=normalize(area)){
    return locationAliases.flatMap(({re,zone,target,search})=>
      [...text.matchAll(re)].map(m=>({term:m[1],zone,target:target??zone,search})))
  }
  // The provider prefixes these two Darpas addresses with Taron-3.
  // Keep the original wording in the archive, remove only this prefix for matching.
  function matchingArea(area){
    return area.replace(/«?Տարոն[ -]3»?\s+թաղամասի\s+(?=Դարպաս [23](?:\s|,|$))/giu,'')
  }
  function directZones(area,text=normalize(matchingArea(area)),aliases=aliasLinks(area,text)){
    const zones=direct.filter(r=>r.re.test(text)).map(r=>r.zone)
    return [...new Set([...zones,...aliases.map(p=>p.zone).filter(Boolean)])]
  }
  function parse(archive) {
    const rows = archive.map(({id,area,raw,source,utility,villageExcerpt,cancelled,investigation,hold,scheduleSource,start,end}) => {
      const reason=exclusion({id,area})
      const status=cancelled?'Отменено':reason?reason+' · исключено':hold?'На проверке':villageExcerpt?'Проверить село':'Архив'
      return {id,source,utility,area,raw,status,investigation,schedule:scheduleSource&&start&&end?start+'–'+end:undefined}
    })
    // Keep village context separate from the original Vanadzor excerpt.
    for (const row of rows) {
      // Reviewed village excerpts can include other towns and time slots.
      // Never run the city street matcher over the full provider post.
      const villageOnly=row.status==='Проверить село' && reviews.get(row.id)?.decision==='village'
      row.review=reviews.get(row.id)?.decision==='exclude'?'':reviews.get(row.id)?.note??''
      if(row.status!=='Отменено' && reviews.get(row.id)?.decision==='skip') row.status='Пропущено'
      const text=normalize(row.area)
      row.aliases=row.status==='Архив'?aliasLinks(row.area,text):[]
      row.zones=row.status==='Архив'?directZones(row.area,normalize(matchingArea(row.area)),row.aliases):[]
      row.landmarks=row.status==='Архив'?landmarkLinks(row.area):[]
      for(const {id,term,zone,search} of districtOverrides)
        if(row.id===id && row.zones.includes(zone)) row.aliases.push({term,zone,target:zone,search})
      // Only infer the spelling from a Vanadzor excerpt listing nearby villages.
      if(row.status==='Архив' && /(?:Լեռնապատ|Լեռնաջուր|Ազնվաձոր)/iu.test(row.area)
          && /(?:^| )դարբաս(?= |$)/u.test(text)){
        row.aliases.push({term:'դարբաս',zone:'Дарпас',target:'Дарпас'})
        if(!row.zones.includes('Дарпас')) row.zones.push('Дарпас')
        row.review='Դարբաս — предположительно Дарпас по контексту списка сёл.'
      }
      row.review=[row.investigation,row.schedule&&'По данным портала '+row.schedule,row.review,...row.landmarks.map(l=>l.note)].filter(Boolean).join(' · ')
      row.villages = [...new Set(row.raw.match(/Գուգարք|Դարպաս/gu)||[])]
      if(villageOnly && row.villages.length){
        row.status='Архив'
        row.zones=row.villages.map(v=>v==='Գուգարք'?'Гугарк':'Дарпас')
      }
      if(row.zones.includes('Дарпас')&&!row.villages.includes('Դարպաս')) row.villages.push('Դարպաս')
      if(excerpts.has(row.id)) row.extra=row.raw.match(excerpts.get(row.id))?.[0]
    }
    return rows
  }

  // Mentions are search hints only. Never infer affected buildings from a name.
  const variants=new Map()
  for(const {original,alias} of records('aliases')){
    if(!variants.has(original)) variants.set(original,[])
    variants.get(original).push(alias)
  }
  function noticePatterns(names) {
    const labels=names.flatMap(name=>[name].concat(variants.get(name)??[]))
    return [...new Set(labels.flatMap(name=>[name,name.replaceAll('եվ','և'),name.replaceAll('և','եվ')]))]
      .map(matcher).filter(Boolean)
  }

  // Expand shared prefixes before splitting the address list at commas.
  function expandStreetLists(area){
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
  const streetPatterns=new Map(records('street_patterns').map(r=>[r.label,new RegExp(r.pattern,'u')]))
  function matcher(name) {
    if (ignoredLocation(name)) return null
    const label=normalize(name)
    const pattern=streetPatterns.get(label)
    if(pattern) return pattern
    const key=label.replace(/ (փողոց|պողոտա|խճուղի|նրբանցք|փակուղի)$/u,'')
    const numbered=key.match(/^խնձորուտի? (\d+)$/u)
    if(numbered) return new RegExp('(?:^| )(խնձորուտի? '+numbered[1]+')(?= |$)','u')
    if(key==='նարեկացու') return /(?:^| )(նարեկացու)(?= |$)(?! \d+ (?:փողոց|փակ))/u
    if(/^\d+$/u.test(key) && label.endsWith(' փողոց'))
      return new RegExp('^('+key+' (?:փողոց[ա-ֆ]*|փ))(?= |$)','u')
    if (!/^[ա-ֆև][ա-ֆև \d-]{3,}$/u.test(key)) return null
    const stem=key.replace(/ի$/u,'')
    const type=label.slice(key.length).trim()
    const suffix={նրբանցք:'նրբ',փակուղի:'փակ'}[type]
    return new RegExp('(?:^| )('+stem+'ի?)(?![ա-ֆև0-9-])'+
      (suffix?'(?= '+suffix+')':type?'(?! (?:նրբ|փակ))':''),'u')
  }


  const ignored=records('ignored_fragments')

  // Review local address fragments only. A provider's full text can contain
  // other towns and independent service windows.
  function unresolved(row,groups){
    const missing=new Set()
    for(const {text,terms} of groups){
      // One review decision, not a permanent exclusion for future reports.
      if(ignored.some(r=>row.id===r.id && text===r.fragment)) continue
      if(row.landmarks.some(l=>text.includes(normalize(l.term)))) continue
      let rest=' '+text+' '
      for(const {term} of row.aliases) rest=rest.replaceAll(' '+term+' ','  ')
      for(const term of [...terms].sort((a,b)=>b.length-a.length)){
        rest=rest.replaceAll(' '+term+' ','  ')
      }
      // A house code after a recognized street belongs to the same address.
      if(terms.size) rest=rest.replace(/ փողոցի ց\d+\/\d+ ջէկ(?= )/gu,' ')
      if(directZones(text,text).length) rest=rest.replace(/(?:^| )(?:բազում|խնձորուտ)(?= թաղ)|(?:^| )տարոն(?:[ -][234])?(?= |$)/gu,' ')
      if(row.zones.includes('Тарон') && !/գուգարք|դարպաս/iu.test(text))
        rest=rest.replace(/ (?:քշհ-\d+(?:-ի)?|առդա|քոթեջային)(?= )/gu,' ')
      for(const part of rest.split(/\s+և\s+/u)){
        const phrase=part.replace(/\s+/gu,' ').trim()
          .replace(/(?:^| )(?:գազասպառող|ջրամատակարար|հարակից|բազմաբնակարան|շենք|հասցե|առանձնատ|բնակիչ|մասնակի|ամբողջությամբ|պարփակված|տարբեր նշանակության|թիվ |ոչ բնակիչ).*$/u,'')
        const value=phrase.replace(/(\d)([ա-ֆ])/gu,'$1 $2')
          .replace(/\/(?:կենտ|զույգ)\/|(?:^| )(?:տներ(?:ի)?|իրենց նրբանցքներով|կոտորակներ(?:ի)?|բազմաբանակարան|օգոստոսի)(?= |$)/gu,' ')
          .replace(/(?:^| )(?:փողոց|թաղամաս|նրբանցք|փակուղ|պողոտա|խճուղ|նրբացք|թաղանաս)[ա-ֆև]*(?= |$)/gu,' ')
          .replace(/(?:^| )(?:փ|փող|նրբ|խճ|թաղ|փակ|պող|ն|կենտ|զույգ|համարի|տների)(?= |$)/gu,' ').trim()
        if(!/[ա-ֆև]{3}/u.test(value)||/^(?:տնակ(?:ի|ային ավան)?|խնձորուտ|հրապարակ[ի]?|ձեռնարկությունների)$/u.test(value)) continue
        if(/(?:սպը|պոակ|աձ-|արտադրամաս|ռեստորան|սուպերմարկետ|լցակայան|կազմակերպությ|անվան|գյուղ|մասնաճյուղ|ընկերությ|հիմնադրամ|սեփականատեր|գործարան|ավտոտնակ|վարչություն|թույլտվությ|հաշվառման|ծառայությ|դատախազություն|հապհ|հաահ)/u.test(value)) continue
        if(row.landmarks.some(l=>l.key==='բոշյան փողոց')&&value==='ռիվերոն') continue
        missing.add(phrase)
      }
    }
    return [...missing]
  }
  return {exclusion,landmarkLinks,aliasLinks,matchingArea,directZones,parse,noticePatterns,expandStreetLists,matcher,unresolved}
}
