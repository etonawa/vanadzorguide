// Run against the local archive with the editor stopped.
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,writeFileSync} from 'node:fs'
import {matchingBundle} from '../geography/build.mjs'
import {dir} from '../geography/dictionary.mjs'
const db=new DatabaseSync(dir+'monitor/outages.sqlite',{readOnly:true})
const rows=db.prepare(`SELECT source_id AS id,utility,start,end,status,payload,
 (SELECT json_group_array(street) FROM outage_streets WHERE outage=o.id) streets,
 (SELECT json_group_array(district) FROM outage_districts WHERE outage=o.id) zones,
 unresolved,updated_at AS updated FROM outages o ORDER BY id`).all()
db.close()
mkdirSync('tmp',{recursive:true})
writeFileSync('tmp/dictionary.mjs','export default '+JSON.stringify(matchingBundle())+'\n')
writeFileSync('tmp/archive.json',JSON.stringify(rows))
