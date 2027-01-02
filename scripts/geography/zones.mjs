const sub = ([x,y],[a,b]) => [x-a,y-b]
const cross = ([x,y],[a,b]) => x*b-y*a
const dot = ([x,y],[a,b]) => x*a+y*b
const project = ([x,y]) => [(x-44.5)*84400,(y-40.8)*111100]

function edges(points) {
  return points.slice(1).map((b,i) => [points[i],b])
}

function contains([x,y], boundary) {
  let inside = false
  for (const [[a,b],[c,d]] of boundary) {
    if ((b>y)!==(d>y) && x<a+(c-a)*(y-b)/(d-b)) inside = !inside
  }
  return inside
}

function distance(p,a,b) {
  const v = sub(b,a), w = sub(p,a)
  const t = Math.min(1,Math.max(0,dot(w,v)/(dot(v,v)||1)))
  return Math.hypot(w[0]-t*v[0],w[1]-t*v[1])
}

// Split every segment at polygon edges. Endpoints alone miss narrow crossings.
export function locator(features, margin=25) {
  const bounds = features.map(({geometry,properties}) => {
    if (geometry.type !== 'Polygon') throw Error('Expected polygon')
    const boundary=geometry.coordinates.flatMap(r=>edges(r.map(project)))
    const xs=boundary.map(([a])=>a[0]),ys=boundary.map(([a])=>a[1])
    return [properties.name,boundary,Math.min(...xs)-margin,Math.max(...xs)+margin,Math.min(...ys)-margin,Math.max(...ys)+margin]
  })
  return coords => {
    const points = coords.map(project)
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.max(...ys),bottom=Math.min(...ys)
    const zones=bounds.filter(([, ,x,X,y,Y])=>left<=X&&right>=x&&bottom<=Y&&top>=y)
    const names = new Set()
    let outside=false, overlap=false, near=false
    function inspect(p) {
      const hits = zones.filter(([,boundary]) => contains(p,boundary))
      for (const [name] of hits) names.add(name)
      outside ||= !hits.length
      overlap ||= hits.length>1
    }
    if (!points.length) throw Error('Missing coordinates')
    inspect(points[0])
    for (const [a,b] of edges(points.length===1 ? points.concat(points) : points)) {
      const v=sub(b,a), cuts=[0,1]
      for (const [,boundary] of zones) for (const [c,d] of boundary) {
        near ||= Math.min(distance(a,c,d),distance(b,c,d),distance(c,a,b),distance(d,a,b))<=margin
        const w=sub(d,c), den=cross(v,w)
        if (!den) continue
        const t=cross(sub(c,a),w)/den, u=cross(sub(c,a),v)/den
        if (t>=0 && t<=1 && u>=0 && u<=1) {
          cuts.push(t)
          near=true
        }
      }
      cuts.sort((a,b)=>a-b)
      for (let i=1;i<cuts.length;i++) {
        if (cuts[i]===cuts[i-1]) continue
        const t=(cuts[i]+cuts[i-1])/2
        inspect([a[0]+t*v[0],a[1]+t*v[1]])
      }
    }
    return {zones:[...names],outside,overlap,near}
  }
}
