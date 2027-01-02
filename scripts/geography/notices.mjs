import { records } from './dictionary.mjs'
import { createParser } from './parser.mjs'
export { normalize } from './parser.mjs'

export const rules=Object.fromEntries(["excluded_names","excluded_locations","notice_reviews","extra_excerpts","notice_districts","landmarks","district_patterns","direct_districts","aliases","street_patterns","ignored_fragments"]
  .map(name=>[name,records(name)]))
rules.aliases=rules.aliases.filter(r=>r.kind==='notice')
export const parser=createParser(name=>rules[name])
export const {exclusion,landmarkLinks,aliasLinks,matchingArea,directZones,parse,noticePatterns,expandStreetLists,matcher,unresolved}=parser
export const notices=parse
