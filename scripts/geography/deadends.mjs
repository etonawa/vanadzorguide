import { records } from './dictionary.mjs'
import {normalize} from './notices.mjs'
import {applyStreet} from './edits.mjs'

// Only these reviewed branches belong under a parent in the inventory.
const branches=records('branches')
// Group after matching so one notice can identify multiple branches on a street.
export function mergeDeadEnds(inventory,changes){
  for(const {parent:name,branch:alias,ru} of branches){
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
