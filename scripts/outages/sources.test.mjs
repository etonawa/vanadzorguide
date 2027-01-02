import test from 'node:test'
import assert from 'node:assert/strict'
import {parsePage,fallback} from './sources.mjs'

const today='2027-01-03'
const ena=content=>'<span id="test_attenbody"></span><h4 id="test_titleVtarayin"></h4><table id="test_vtarayin"><th>Անջատման</th>'+content+'</table>'
test('ENA accepts an empty table and rejects a challenge',()=>{
  assert.deepEqual(parsePage('ena',ena(''),today).rows,[])
  assert.throws(()=>parsePage('ena','<title>Checking your browser</title>',today))
  const line=area=>'<tr><td>02.01.2027 11:30</td><td>'+area+'</td></tr>'
  const {rows}=parsePage('ena',ena(line('ք.ՎԱՆԱՁՈՐ')+line('ք.ՍՊԻՏԱԿ')+line('գ.ԴԱՐՊԱՍ')),today)
  assert.equal(rows.length,2)
  assert.notEqual(rows[0].id,rows[1].id)
  assert.equal(rows[0].date,'2027-01-02')
})
test('gas uses the scheduled day across New Year, not the publication day',()=>{
  const raw='29.12.2026 հունվարի 5-ին ժամը 11:00-ից մինչև ժամը 13:00-ն Վանաձոր քաղաքի Բաթումի փողոցի գազամատակարարումը'
  const [row]=parsePage('connections','<h1>Նոր բաժանորդների միացում</h1>'+raw,today).rows
  assert.deepEqual([row.date,row.start,row.end],['2027-01-05','11:00','13:00'])
})
test('water panel retains its ID and explicit overnight date',()=>{
  const raw='<div id="accordion21234"><div id="accord21234">հունվարի 3-ին ժամը 17:00-ից մինչև հունվարի 4-ը ժամը 08:00-ն Վանաձոր քաղաքի Բաթումի փողոցի ջրամատակարարումը</div></div>'
  const [row]=parsePage('water',raw,today).rows
  assert.deepEqual([row.id,row.date,row.end_date,row.end],['vj-21234',today,'2027-01-04','08:00'])
  assert.ok(!row.area.includes('ջրամատակարարումը'))
})
test('fallback accepts only the configured utility channel',()=>{
  const html='<div data-post="VeoliaJur/23900"><div class="tgme_widget_message_text">հունվարի 3-ին 11:00-13:00 Վանաձոր քաղաքի Բաթումի</div><time datetime="2027-01-03T10:00:00+04:00"></time></div>'
  assert.equal(fallback('water',html).rows[0].start,'11:00')
  assert.throws(()=>fallback('gas',html))
  assert.throws(()=>fallback('electricity',html))
})
