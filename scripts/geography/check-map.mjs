import {validateRing} from './edits.mjs'
export function checkMap(features){
  const edges=new Map(),vertices=new Set()
  for(const f of features){
    const ring=f.geometry.coordinates[0]
    validateRing(ring)
    const area=ring.slice(1).reduce((n,[x,y],i)=>n+ring[i][0]*y-x*ring[i][1],0)
    for(let j=1;j<ring.length;j++){
      const [a,b]=area>0?[ring[j-1],ring[j]]:[ring[j],ring[j-1]]
      vertices.add(String(a))
      const key=[String(a),String(b)].sort().join('|')
      const e=edges.get(key)
      if(!e) edges.set(key,{a,b,count:1})
      else if(e.count!==1||String(e.a)!==String(b)) throw Error('Overlapping interiors at '+key)
      else e.count++
    }
  }
  const orient=([x,y],[a,b],[c,d])=>(a-x)*(d-y)-(b-y)*(c-x)
  const lines=[...edges.values()]
  for(const {a,b} of lines) for(const {a:c,b:d} of lines){
    if(orient(a,b,c)*orient(a,b,d)<0&&orient(c,d,a)*orient(c,d,b)<0) throw Error('Crossing '+[a,b,c,d])
  }
  return {vertices:vertices.size,edges:edges.size,shared:lines.filter(e=>e.count===2).length,
    euler:vertices.size-edges.size+features.length}
}
