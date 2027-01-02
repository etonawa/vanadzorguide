let edits=initial
const storageKey='vanadzor-streets-v1'
const hosted=globalThis.location?.origin==='http://127.0.0.1:4317'
const copy=value=>JSON.parse(JSON.stringify(value))
const split=value=>[...new Set(value.split(';').map(s=>s.trim()).filter(Boolean))]
const districtNames=()=>[...new Set([...map.features.map(f=>f.properties.name),...streets.flatMap(s=>s.zones)])]
function download(name,value){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function updateLists(preferred){
  $('stats').textContent='Проверено '+streets.filter(s=>s.reviewed).length+' из '+streets.length+' · '+streets.filter(s=>s.edited).length+' изменено'
  const z=$('zone').value
  $('zone').length=1
  for(const name of districtNames()) $('zone').add(new Option(name,name))
  $('zone').value=z
  refresh(preferred)

}
function apply(data){
  const features=data.features??map.features
  const recalc=JSON.stringify(features)!==JSON.stringify(map.features)?createLocator(features):null
  map.features=features
  edits=data
  for(const s of streets) applyStreet(s,data.changes[s.key],recalc)
}
// Every request contains a full snapshot. While one is in flight, only the
// newest pending snapshot is needed. Responses never change the selection.
let confirmed=initial.modified??0, saving=false, failed=false
async function flush(){
  if(saving||!hosted||edits.modified===confirmed) return
  saving=true
  failed=false
  $('retry').hidden=true
  $('state').textContent='Сохранение…'
  try{
    while(edits.modified!==confirmed){
      const data=edits
      const response=await fetch('/save',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({previous:confirmed,data})})
      if(!response.ok) throw Error(await response.text())
      confirmed=data.modified
    }
    $('state').textContent='Сохранено в базе'
  }catch(e){
    failed=true
    $('state').textContent='Не сохранено · '+e.message
    $('retry').hidden=false
  }finally{saving=false}
}
function save(data,dialog,preferred){
  try{
    validateEdits(data)
    migrateKeys(data,streets)
    data.features??=map.features
    data.modified=Math.max(Date.now(),(edits.modified??0)+1)
    if(!hosted){
      const existing=JSON.parse(localStorage.getItem(storageKey))
      if(existing?.modified>(edits.modified??0)) throw Error('Другая вкладка сохранила изменения. Обновите страницу.')
      localStorage.setItem(storageKey,JSON.stringify(data))
      $('state').textContent='Сохранено в браузере · скачайте копию'
    }
    apply(data)
    dialog?.close()
    if(!failed) void flush()
    updateLists(preferred)
  }catch(e){alert(e.message)}
}
function toggleReview(s){
  const next=copy(edits)
  const edit={...next.changes[s.key],reviewed:!s.reviewed}
  if(!edit.reviewed && !s.edited) delete next.changes[s.key]
  else next.changes[s.key]=edit
  save(next,null,s.reviewed?s:nextStreet(s))
}
function startEditor(){
  $('retry').onclick=flush
  if(hosted) window.addEventListener('beforeunload',event=>{
    if(edits.modified!==confirmed){event.preventDefault();event.returnValue=''}
  })
  $('state').textContent=hosted?'Локальная база':'Хранение в браузере'
  if(!hosted && globalThis.location) try{
    const cached=JSON.parse(localStorage.getItem(storageKey))
    if(cached?.modified>(initial.modified??0)){
      validateEdits(cached)
      migrateKeys(cached,streets)
      apply(cached)
    }
  }catch{ $('state').textContent='Не удалось прочитать локальные правки' }
  $('backup').onclick=()=>download('edits.json',edits)
  $('restore').onclick=()=>$('file').click()
  $('file').onchange=async e=>{
    try{
      const data=JSON.parse(await e.target.files[0].text())
      validateEdits(data)
      if(confirm('Заменить текущие правки и границы данными из файла?')){await loadMap();save(data)}
    }catch(err){alert(err.message)}
    e.target.value=''
  }
  $('boundaries').onclick=async()=>{
    try{if(roads===null) await loadMap();openAtlas()}catch(error){alert(error.message)}
  }
  if(hosted){
    $('exportFiles').hidden=false
    $('preview').hidden=false
    $('exportFiles').onclick=async()=>{
      if(saving||failed) return alert('Дождитесь сохранения правок')
      try{
        const response=await fetch('/export',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
        $('state').textContent=await response.text()
      }catch(error){alert(error.message)}
    }
  }
  updateLists()
}
function editStreet(s){
  const dialog=$('streetEditor')
  $('original').textContent='OSM · '+[s.original,...s.originalRu].join(' / ')
  $('reviewed').checked=true
  $('native').value=s.name
  $('russian').value=s.ru.join('; ')
  $('custom').value=''
  $('calculated').textContent='По карте · '+(s.autoZones.join(' / ')||'вне зон')
  $('auto').checked=!s.manual
  const names=districtNames()
  $('choices').innerHTML=names.map((name,i)=>'<label><input type="checkbox" value="'+i+'" '+(s.zones.includes(name)?'checked':'')+'> '+esc(name)+'</label>').join('')
  $('choices').onchange=$('custom').oninput=()=>{$('auto').checked=false}
  $('auto').onchange=()=>{
    if(!$('auto').checked) return
    for(const el of $('choices').querySelectorAll('input')) el.checked=s.autoZones.includes(names[el.value])
    $('custom').value=''
  }
  $('streetForm').onsubmit=e=>{
    e.preventDefault()
    const next=copy(edits), change={}
    const name=$('native').value.trim(), ru=split($('russian').value)
    if(name!==s.original) change.name=name
    if(JSON.stringify(ru)!==JSON.stringify(s.originalRu)) change.ru=ru
    if(!$('auto').checked) change.zones=[...new Set([...Array.from($('choices').querySelectorAll(':checked'),el=>names[el.value]),...split($('custom').value)])]
    if($('reviewed').checked||Object.keys(change).length) change.reviewed=$('reviewed').checked
    if(Object.keys(change).length) next.changes[s.key]=change
    else delete next.changes[s.key]
    save(next,dialog,e.submitter?.id==='advance'?nextStreet(s):s)
  }
  $('cancelStreet').onclick=()=>dialog.close()
  $('resetStreet').onclick=()=>{
    const next=copy(edits)
    delete next.changes[s.key]
    save(next,dialog,s)
  }
  dialog.showModal()
}
