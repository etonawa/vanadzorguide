import { validateRing } from './edits.mjs'

const distance=([x,y],[a,b])=>Math.hypot((x-a)*84400,(y-b)*111100)

// One vertex per polygon per junction. Limit the diameter to avoid chains.
export function align(features,limit){
  if(!Number.isFinite(limit)||limit<=0) throw Error('Invalid tolerance')
  const result=structuredClone(features)
  const rings=result.map(f=>f.geometry.coordinates[0])
  rings.forEach(validateRing)
  const nodes=rings.flatMap((ring,i)=>ring.slice(0,-1).map((p,j)=>({p,i,j})))
  const groups=nodes.map(n=>[n])
  const pairs=[]
  nodes.forEach((a,i)=>{
    for(let j=0;j<i;j++){
      const b=nodes[j], d=distance(a.p,b.p)
      if(a.i!==b.i&&d<=limit) pairs.push({i,j,d})
    }
  })
  for(const {i,j} of pairs.sort((a,b)=>a.d-b.d)){
    const a=groups[i],b=groups[j]
    if(a===b||a.some(u=>b.some(v=>u.i===v.i||distance(u.p,v.p)>limit))) continue
    const merged=a.concat(b)
    for(let k=0;k<groups.length;k++) if(groups[k]===a||groups[k]===b) groups[k]=merged
  }
  const changes=[],skipped=[]
  for(const g of new Set(groups)){
    if(g.every(n=>!distance(n.p,g[0].p))) continue
    const centre=[0,1].map(k=>g.reduce((sum,n)=>sum+n.p[k],0)/g.length)
    const set=reset=>{
      for(const {i,j,p} of g){
        rings[i][j]=reset?p:centre
        if(!j) rings[i][rings[i].length-1]=rings[i][j]
      }
    }
    set(false)
    try{ for(const n of g) validateRing(rings[n.i]) }
    catch {set(true);skipped.push(g);continue}
    changes.push({centre,vertices:g.map(n=>({zone:features[n.i].properties.name,index:n.j,from:n.p,metres:distance(n.p,centre)}))})
  }
  return {features:result,changes,skipped}
}

// Copy intermediate bends to the opposite side, keeping the original vertices.
export function shareEdges(features,limit){
  const rings=features.map(f=>f.geometry.coordinates[0].slice(0,-1))
  const vertices=new Map(rings.flat().map(p=>[String(p),p]))
  const added=[]
  const updated=rings.map((ring,i)=>{
    const own=new Set(ring.map(String))
    const points=ring.flatMap((a,j)=>{
      const b=ring[(j+1)%ring.length]
      const dx=(b[0]-a[0])*84400,dy=(b[1]-a[1])*111100
      const extra=[]
      for(const [key,p] of vertices){
        if(own.has(key)) continue
        const x=(p[0]-a[0])*84400,y=(p[1]-a[1])*111100
        const t=(x*dx+y*dy)/(dx*dx+dy*dy)
        const metres=Math.hypot(x-t*dx,y-t*dy)
        if(t>0&&t<1&&metres<=limit){
          extra.push({p,t})
          added.push({zone:features[i].properties.name,edge:j,p,metres})
        }
      }
      return [a,...extra.sort((a,b)=>a.t-b.t).map(e=>e.p)]
    })
    points.push(points[0])
    validateRing(points)
    return points
  })
  return {features:features.map((f,i)=>({...f,geometry:{type:'Polygon',coordinates:[updated[i]]}})),added}
}
