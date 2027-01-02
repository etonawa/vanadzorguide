import { DatabaseSync } from 'node:sqlite'
import { mkdirSync,mkdtempSync } from 'node:fs'

// Isolated runs start with exactly two database snapshots and no exports.
export function sandbox(prefix,withData=true){
  const base='exports/streets/'
  mkdirSync(base,{recursive:true})
  const dir=mkdtempSync(base+'.'+prefix+'-')+'/'
  if(withData){
    mkdirSync(dir+'monitor')
    for(const file of ['dictionary.sqlite','monitor/outages.sqlite']){
      const db=new DatabaseSync(base+file,{readOnly:true})
      try{db.prepare('VACUUM INTO ?').run(dir+file)}
      finally{db.close()}
    }
  }
  return dir
}
