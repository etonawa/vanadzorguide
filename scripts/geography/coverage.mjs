import { directZones, normalize } from './notices.mjs'

// Review local address fragments only. A provider's full text can contain
// other towns and independent service windows.
export function unresolved(row,groups){
  const missing=new Set()
  for(const {text,terms} of groups){
    // One review decision, not a permanent exclusion for future reports.
    if(row.id==='h186491-1' && text==='ռոբոտների տնակային ավան') continue
    if(row.landmarks.some(l=>text.includes(normalize(l.term)))) continue
    let rest=' '+text+' '
    for(const {term} of row.aliases) rest=rest.replaceAll(' '+term+' ','  ')
    for(const term of [...terms].sort((a,b)=>b.length-a.length)){
      rest=rest.replaceAll(' '+term+' ','  ')
    }
    // A house code after a recognized street belongs to the same address.
    if(terms.size) rest=rest.replace(/ փողոցի ց\d+\/\d+ ջէկ(?= )/gu,' ')
    if(directZones(text).length) rest=rest.replace(/(?:^| )(?:բազում|խնձորուտ)(?= թաղ)|(?:^| )տարոն(?:[ -][234])?(?= |$)/gu,' ')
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
