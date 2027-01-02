import {normalize} from './notices.mjs'
import {applyStreet} from './edits.mjs'

// Only these reviewed branches belong under a parent in the inventory.
const branches=[
  ...[3,4].flatMap(n=>['Վարդանանց','Վարդանանց փողոցի'].map(prefix=>
    ['Վարդանանց փողոց',`${prefix} ${n}-րդ նրբանցք`,`${n}-й переулок Вардананц`])),
  ['Գարեգին Նժդեհի փողոց','Գարեգին Նժդեհ 1-ին նրբանցք','1-й переулок Гарегина Нжде'],
  ['Գարեգին Նժդեհի փողոց','Գարեգին Նժդեհ 2-րդ նրբանցք','2-й переулок Гарегина Нжде'],
  ['Գարեգին Նժդեհի փողոց','Գարեգին Նժդեհի 3-րդ նրբանցք','3-й переулок Гарегина Нжде'],
  ['Գարեգին Նժդեհի փողոց','Գարեգին Նժդեհի 4-րդ նրբանցք','4-й переулок Гарегина Нжде'],
  ['Ճավճավաձե փողոց','Ճավճավաձե նրբ.','переулок Чавчавадзе'],
  ['Չերնիշևսկի փողոց','Չերնիշևսկու 1-ին փակուղի','1-й тупик Чернышевского'],
  ['Բանակի փողոց','Բանակի 1-ին փակուղի','1-й тупик Банаки'],
  ['Մյասնիկյան փողոց','Մյասնիկյան 1-ին փակուղի','1-й тупик Мясникяна'],
  ['Մյասնիկյան փողոց','Մյասնիկյան 2-րդ փակուղի','2-й тупик Мясникяна'],
  ['Մյասնիկյան փողոց','Մյասնիկյան փողոցի 3-րդ փակուղի','3-й тупик Мясникяна'],
  ['Աբովյանի փողոց','Խաչատուր Աբովյան 1-ին փակուղի','1-й тупик Абовяна'],
  ['Աբովյանի փողոց','Խաչատուր Աբովյանի 2-րդ փակուղի','2-й тупик Абовяна'],
  ...[1,2,3,4,5,6].map(n=>['Նարեկացի փողոց',`Նարեկացի ${n}-${n===1?'ին':'րդ'} փակուղի`,`${n}-й тупик Нарекаци`]),
  ['Լանջային փողոց','Լանջային փակ.','тупик Ланджаин'],
  ['Կամոյի փողոց','Կամոյի 1-ին փակուղի','1-й тупик Камо'],
  ['Կամոյի փողոց','Կամոյի 2-րդ փակուղի','2-й тупик Камо'],
  ['Տերյանի փողոց','Վահան Տերյան 1-ին նրբանցք','1-й тупик Теряна'],
  ['Սարոյան փողոց','mv-Saroyan Tupik','тупик Сарояна']
]

// Group after matching so one notice can identify multiple branches on a street.
export function mergeDeadEnds(inventory,changes){
  for(const [name,alias,ru] of branches){
    const parent=inventory.get(normalize(name)),child=inventory.get(normalize(alias))
    if(!parent||!child) continue
    parent.aliases=[...new Set([...parent.aliases,alias,ru,child.name,...child.ru,...child.aliases])]
    // Keep old edit keys separate so imports cannot rename the parent.
    parent.branchKeys??=[]
    parent.branchKeys.push(child.key)
    for(const obj of child.objects) parent.objects.push({...obj,branch:ru})
    for(const mention of child.mentions){
      let link=parent.mentions.find(m=>m.id===mention.id)
      if(!link){
        link={...mention}
        parent.mentions.push(link)
      }
      link.branches??=[]
      if(!link.branches.includes(ru)) link.branches.push(ru)
    }
    parent.roads+=child.roads
    parent.addresses+=child.addresses
    applyStreet(parent,changes[parent.key])
    inventory.delete(child.key)
  }
}
