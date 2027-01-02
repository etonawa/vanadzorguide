export function validateRing(ring) {
  if(!Array.isArray(ring)||ring.length<4||ring.length>3001||
    ring.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>90)||
    String(ring[0])!==String(ring.at(-1))) throw Error('Проверьте координаты и замкните контур')
  const points=ring.slice(0,-1)
  if(new Set(points.map(String)).size!==points.length) throw Error('Вершины совпадают')
  const orient=([x,y],[a,b],[c,d])=>(a-x)*(d-y)-(b-y)*(c-x)
  const between=(a,b,c,d)=>Math.max(a,b)>=Math.min(c,d)&&Math.max(c,d)>=Math.min(a,b)
  let area=0
  for(let i=0;i<points.length;i++){
    const a=ring[i], b=ring[i+1]
    area+=orient(ring[0],a,b)
    for(let j=i+2;j<points.length;j++){
      if(!i&&j===points.length-1) continue
      const c=ring[j],d=ring[j+1]
      if(a.every((v,k)=>between(v,b[k],c[k],d[k])) &&
         orient(a,b,c)*orient(a,b,d)<=0 && orient(c,d,a)*orient(c,d,b)<=0)
        throw Error('Граница пересекает сама себя')
    }
  }
  if(Math.abs(area)<1e-12) throw Error('Нулевая площадь')
}

export function validateEdits(data) {
  if(data?.version!==1||!data.changes||typeof data.changes!=='object'||Array.isArray(data.changes)) throw Error('Неверный формат правок')
  const names=new Set()
  const text=v=>typeof v==='string'&&v.trim()&&v.length<=250
  if(data.features!==null){
    if(!Array.isArray(data.features)||!data.features.length) throw Error('Нет районов')
    for(const f of data.features){
      const name=f.properties.name
      if(!text(name)||names.has(name.toLowerCase())||f.type!=='Feature'||f.geometry.type!=='Polygon'||f.geometry.coordinates.length!==1) throw Error('Проверьте названия и контуры районов')
      names.add(name.toLowerCase())
      validateRing(f.geometry.coordinates[0])
    }
  }
  for(const e of Object.values(data.changes)){
    if(!e || (e.reviewed!==undefined && typeof e.reviewed!=='boolean') || (e.name!==undefined&&!text(e.name)) || ['ru','zones'].some(k=>e[k]!==undefined&&(!Array.isArray(e[k])||!e[k].every(text)))) throw Error('Проверьте название улицы и районы')
  }
}

export const tavrosAlias='տավրոսի 6 փողոց 1 նրբանցք'
// Legacy names sometimes covered several villages. Never copy a review
// onto every resulting street or silently discard conflicting overrides.
export function migrateKeys(data,streets){
  delete data.changes['tigran mets ave']
  if(Object.hasOwn(data.changes,tavrosAlias)){
    const key='տավրոսի 6 փողոց 1 փակուղի'
    data.changes[key]={...data.changes[tavrosAlias],...data.changes[key]}
    delete data.changes[tavrosAlias]
  }
  if(data.settlementKeys===1) return
  const changes={}
  for(const [old,edit] of Object.entries(data.changes)){
    if(streets.some(s=>s.branchKeys?.includes(old))){
      changes[old]=edit
      continue
    }
    const targets=streets.filter(s=>s.legacy.includes(old))
    const assigned=targets.filter(s=>s.village && edit.zones?.includes(s.village))
    const mapped=targets.filter(s=>s.objects.some(o=>o.zones.length))
    const choices=assigned.length?assigned:mapped.length?mapped:targets
    if(choices.length!==1) throw Error('Неоднозначные правки улицы '+old)
    const key=choices[0].key
    const merged=changes[key]??={}
    for(const [field,value] of Object.entries(edit)){
      if(field in merged && JSON.stringify(merged[field])!==JSON.stringify(value))
        throw Error('Противоречивые правки улицы '+key)
      merged[field]=value
    }
  }
  data.changes=changes
  data.settlementKeys=1
}

export function applyStreet(s,edit={},recalculate){
  if(recalculate) for(const o of s.objects){
    const parts=o.geometry.map(recalculate)
    o.zones=[...new Set(parts.flatMap(p=>p.zones))]
    for(const key of ['outside','near','overlap']) o[key]=parts.some(p=>p[key])
  }
  s.name=edit.name??s.original
  s.ru=edit.ru??s.originalRu
  s.autoZones=s.noticeZones??[...new Set(s.objects.flatMap(o=>o.zones))]
  s.zones=edit.zones??s.autoZones
  s.manual=edit.zones!==undefined
  s.edited=Object.keys(edit).some(k=>k!=='reviewed')
  s.reviewed=edit.reviewed??s.edited
  s.flags=[]
  if(s.inferred&&!s.manual) s.flags.push('Район определён предположительно по другим улицам в сообщении')
  if (!s.objects.length) s.flags.push('Из сообщений · нет на карте')
  else if (!s.roads) s.flags.push('Только адреса')
  if (s.objects.some(o=>o.outside)) s.flags.push('Вне контура')
  if (s.objects.some(o=>o.near)) s.flags.push('У границы')
  if (s.objects.some(o=>o.overlap)) s.flags.push('Наложение')
  if (s.autoZones.length>1) s.flags.push('Несколько зон')
  if (s.autoZones.some(z=>z.includes(','))) s.flags.push('Составная зона')
  if (s.ru.length>1) s.flags.push('Разные названия')
  if (!s.village && !s.objects.some(o=>o.city)) s.flags.push('Проверить населённый пункт')
  if (s.village && !s.zones.includes(s.village)) s.flags.push('Проверить село')
  if (!s.addresses) s.flags.push('Нет адресов')
  if (s.manual&&!s.zones.length) s.flags.push('Район не определён')
  s.candidate=!s.manual&&!s.flags.length?s.zones[0]:null
}
