import { normalize } from './notices.mjs'

const villages=['Гугарк','Дарпас']
export function streetIdentity(name,scope,zones){
  // Through routes keep their identity across polygon boundaries.
  const through=/^(?:տ|մ|հ)-\d| մայրուղի$/u.test(normalize(name))
  const inferred=!through && zones.length===1 && villages.includes(zones[0]) ? zones[0] : ''
  const village=scope ? (villages.includes(scope)?scope:'') : inferred
  const oldKey=normalize(name)+(scope&&scope!=='Ванадзор'?' / '+scope:'')
  if(village==='Гугарк' && normalize(name)==='6-я улица') name='6-րդ փողոց'
  return {name,village,oldKey,key:normalize(name)+(village?' / '+village:'')}
}

// Only an explicit location marker changes the scope of subsequent text.
// "Դարպաս 2" on its own is an address in Taron, not a village marker.
export function addressGroups(text){
  const groups=[]
  const marker=/(?:գ\s*[.․]\s*(Գուգարք|Դարպաս)|(?:ք\s*[.․]\s*)?Վանաձոր(?:\s+քաղաք[ա-ֆ]*)?|(Գուգարք|Դարպաս)\s+(?:գյուղ|բնակավայր)[ա-ֆ]*)/giu
  let start=0,village=''
  function add(end){
    for(const fragment of text.slice(start,end).split(/[,;\n]/u)){
      const value=normalize(fragment)
      if(value) groups.push({village,text:value})
    }
  }
  for(const m of text.matchAll(marker)){
    add(m.index)
    const name=(m[1]??m[2]??'').toLowerCase()
    village=name==='գուգարք'?'Гугарк':name==='դարպաս'?'Дарпас':''
    start=m.index+m[0].length
  }
  add(text.length)
  return groups
}
