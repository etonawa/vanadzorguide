import { readFileSync } from 'node:fs'
import { dir,importSnapshot,closeDictionary } from './dictionary.mjs'

// Explicit, insert-only migration. Rebuilds never consult the JSON extract.
try{
  importSnapshot(readFileSync(dir+'osm.json'))
  console.log('Verified OSM snapshot in dictionary.sqlite')
}finally{closeDictionary()}
