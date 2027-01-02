function openAtlas(){
  const dialog=$('atlas'),canvas=$('canvas')
  let shapes=map.features.map((f,i)=>({from:f.properties.name,name:f.properties.name,
    points:copy(f.geometry.coordinates[0].slice(0,-1)),feature:f}))
  let active=0,selected=-1,drag=null,view,history=[],drawing=false
  const current=()=>shapes[active]
  const inverse=([x,y])=>[44.5+x/84400,40.8-y/111100]
  const remember=()=>history.push(copy({shapes,active,drawing}))
  const screen=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(canvas.getScreenCTM().inverse())
  const line=points=>'M'+points.map(p=>project(p).join(',')).join('L')
  const streetsLayer=streets.flatMap(s=>s.objects.filter(o=>o.kind==='road').map(o=>{
    const l=o.geometry[0]
    return '<path d="'+path(l)+'" stroke="#a1ada9" stroke-width="2" vector-effect="non-scaling-stroke" fill="none"><title>'+esc(s.ru[0]||s.name)+'</title></path>'
  })).join('')
  canvas.innerHTML='<g id="fills"></g><g>'+streetsLayer+'</g><g id="handles"></g>'
  function controls(){
    $('areas').innerHTML=shapes.map((s,i)=>'<option value="'+i+'">'+esc(s.name||'Новый район')+'</option>').join('')
    $('areas').value=active
    $('titleArea').value=current().name
    $('hint').textContent=drawing?'Щёлкайте по карте, чтобы добавить вершины. Сохранение замкнёт контур.':'Перетащите вершину или щёлкните по середине ребра, чтобы добавить точку. Тяните фон для перемещения карты. Масштаб меняется колёсиком.'
    render()
  }
  function fit(all){
    const points=(all?shapes.flatMap(s=>s.points):current().points).map(project)
    if(!points.length) return
    const limits=[0,1].map(i=>[Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))])
    view={x:(limits[0][0]+limits[0][1])/2,y:(limits[1][0]+limits[1][1])/2,
      scale:Math.max(.2,...limits.map(([a,b],i)=>(b-a+120)/(i?canvas.clientHeight:canvas.clientWidth)*1.12))}
    render()
  }
  function render(){
    const k=view.scale,w=canvas.clientWidth*k,h=canvas.clientHeight*k
    canvas.setAttribute('viewBox',[view.x-w/2,view.y-h/2,w,h].join(' '))
    const polygons=shapes.map((s,i)=>s.points.length<2?'':'<path d="'+line(s.points)+'Z" fill="'+(i===active?'#7fd8c5':'#e6e6d6')+'" fill-opacity=".52" stroke="'+(i===active?'#076e61':'#8b9987')+'" stroke-width="'+k*2+'"/>').join('')
    const labels=shapes.map(s=>{
      const pts=s.points.map(project)
      if(!pts.length) return ''
      const avg=i=>pts.reduce((n,p)=>n+p[i],0)/pts.length
      return '<text font-size="'+13*k+'" stroke-width="'+3*k+'" text-anchor="middle" x="'+avg(0)+'" y="'+avg(1)+'">'+esc(s.name)+'</text>'
    }).join('')
    const p=current().points.map(project)
    const handles=p.map(([x,y],i)=>{
      const [a,b]=p[(i+1)%p.length]
      return (p.length>2?'<circle data-edge="'+i+'" cx="'+(x+a)/2+'" cy="'+(y+b)/2+'" r="'+5*k+'" fill="#fff" stroke="#087468" stroke-width="'+k*1.5+'"/>':'')+
        '<circle data-point="'+i+'" cx="'+x+'" cy="'+y+'" r="'+7*k+'" fill="'+(i===selected?'#bb411b':'#096c60')+'" stroke="white" stroke-width="'+k*2+'"/>'
    }).join('')
    $('fills').innerHTML=polygons
    $('handles').innerHTML=labels+handles
    $('removePoint').disabled=selected<0||(!drawing&&p.length<=3)
    $('undo').disabled=!history.length
    $('points').textContent='Вершин · '+p.length
  }
  function zoom(factor,at=view){
    const scale=Math.min(100,Math.max(.05,view.scale*factor))
    for(const a of ['x','y']) view[a]=at[a]+(view[a]-at[a])*scale/view.scale
    view.scale=scale
    render()
  }
  canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?1.25:.8,screen(e))}
  $('plus').onclick=()=>zoom(.65)
  $('minus').onclick=()=>zoom(1.5)
  $('fit').onclick=()=>fit(false)
  $('city').onclick=()=>fit(true)
  canvas.onpointerdown=e=>{
    if(e.button!==0||drag) return
    const {edge,point}=e.target.dataset
    canvas.setPointerCapture(e.pointerId)
    selected=-1
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...view},moved:false}
    if(edge!==undefined){
      remember()
      selected=Number(edge)+1
      const pos=screen(e)
      current().points.splice(selected,0,inverse([pos.x,pos.y]))
      drag.inserted=true
    }else if(point!==undefined) selected=Number(point)
    render()
  }
  canvas.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId) return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(!drag.moved&&Math.hypot(dx,dy)<3) return
    if(selected>=0){
      if(!drag.moved&&!drag.inserted) remember()
      const pos=screen(e)
      current().points[selected]=inverse([pos.x,pos.y])
    }else{
      view.x=drag.start.x-dx*view.scale
      view.y=drag.start.y-dy*view.scale
    }
    drag.moved=true
    render()
  }
  canvas.onpointercancel=()=>{drag=null}
  canvas.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId) return
    if(drawing&&!drag.moved&&selected<0){
      remember()
      const pos=screen(e)
      selected=current().points.push(inverse([pos.x,pos.y]))-1
    }
    drag=null
    render()
  }
  $('removePoint').onclick=()=>{remember();current().points.splice(selected,1);selected=-1;render()}
  $('undo').onclick=()=>{
    if(!history.length) return
    ;({shapes,active,drawing}=history.pop())
    selected=-1
    controls()
  }
  $('titleArea').onchange=e=>{
    remember()
    current().name=e.target.value.trim()
    $('areas').options[active].text=current().name||'Новый район'
    render()
  }
  $('areas').onchange=e=>{
    active=Number(e.target.value)
    selected=-1
    drawing=current().points.length<3
    controls()
    fit(false)
  }
  $('addArea').onclick=()=>{
    remember()
    active=shapes.push({name:'',points:[]})-1
    drawing=true
    selected=-1
    controls()
    $('titleArea').focus()
  }
  $('deleteArea').onclick=()=>{
    if(shapes.length===1||!confirm('Удалить контур? Ручные назначения улиц сохранятся без контура.')) return
    remember()
    shapes.splice(active,1)
    active=0
    selected=-1
    drawing=current().points.length<3
    controls()
  }
  function finish(exportOnly){
    try{
      const next=copy(edits)
      next.features=shapes.map(({feature,name,points})=>({
        ...feature,type:'Feature',properties:{...feature?.properties,name},
        geometry:{type:'Polygon',coordinates:[[...points,points[0]]]}
      }))
      const renames=new Map(shapes.filter(s=>s.from).map(s=>[s.from,s.name]))
      for(const e of Object.values(next.changes)) if(e.zones) e.zones=[...new Set(e.zones.map(z=>renames.get(z)??z))]
      validateEdits(next)
      if(exportOnly) download('neighbourhoods.geojson',{...map,features:next.features})
      else save(next,dialog)
    }catch(e){alert(e.message)}
  }
  $('saveArea').onclick=()=>finish(false)
  $('geo').onclick=()=>finish(true)
  $('closeArea').onclick=()=>dialog.close()
  dialog.showModal()
  fit(true)
  controls()
}
