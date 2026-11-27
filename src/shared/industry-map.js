import { researchCutoff } from './cutoff.js'

export const industryMapLimits = { industries: 10, nodes: 72, edges: 96, memberships: 100, bytes: 48 * 1024 }
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max
const count = v => Number.isSafeInteger(v) && v >= 0
const list = (v, n) => Array.isArray(v) && v.length <= n
const textList = (v, n, width) => list(v,n) && v.every(item=>text(item,width))
const keys = (v, allowed) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).every(key=>allowed.includes(key))
const validDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(v) &&
  !v.startsWith('0000') && Number.isFinite(Date.parse(v+'T00:00:00Z')) &&
  new Date(v+'T00:00:00Z').toISOString().slice(0,10) === v

export function industryMapBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

function safeUrl(text) {
  try {
    const url=new URL(text)
    return ['https:','http:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
}

function safeSource(s,cutoff) {
  if (!s) return !cutoff && s === undefined
  const lengths = {document:144,url:320,section:120,standard:64,locator:160,locatorPrefix:160}
  if (!keys(s,['kind','publishedAt','page',...Object.keys(lengths)]) ||
      !['issuer-disclosure','coverage-reference'].includes(s.kind) ||
      Object.entries(lengths).some(([field,max])=>s[field] !== undefined && !text(s[field],max)) ||
      (s.page !== undefined && !(count(s.page) && s.page > 0)) ||
      (s.publishedAt !== undefined && !validDate(s.publishedAt)) ||
      (cutoff && (!s.publishedAt || s.publishedAt > cutoff))) return false
  if (s.url && !safeUrl(s.url)) return false
  return true
}

// Read only the frozen projection. Never enrich an older report from today's coverage.
export function readIndustryMap(value, expected = {}) {
  if (!keys(value,['version','requestId','event','researchCutoff','totals','industries','missing']) ||
      value.version !== 1 || !text(value.requestId,96) || !/^[A-Za-z0-9_-]+$/u.test(value.requestId) ||
      !text(value.event,4000) || !list(value.industries,industryMapLimits.industries) ||
      !textList(value.missing,12,180) || !keys(value.totals,['industries','nodes','edges','companies','memberships','candidates'])) return null
  let cutoff
  try { cutoff=researchCutoff(value.event) } catch { return null }
  if (cutoff !== value.researchCutoff || ['requestId','event','researchCutoff'].some(key=>
    expected[key] !== undefined && expected[key] !== value[key])) return null
  const total=value.totals
  if (!['industries','nodes','edges','companies','memberships','candidates'].every(key=>count(total[key])) ||
      value.industries.length > total.industries || total.candidates > total.companies || total.companies > total.memberships) return null
  const industries=new Set(), companies=new Set(), candidateCompanies=new Set()
  let nodes=0, members=0, edges=0, knownMembers=0, knownNodes=0, knownEdges=0
  for (const chain of value.industries) {
    if (!keys(chain,['id','name','matchType','matchedKeywords','reasons','nodeCount','nodes','edgeCount','edges']) ||
        !text(chain.id,96) || industries.has(chain.id) || !text(chain.name,120) ||
        !['direct','scenario','related'].includes(chain.matchType) || !textList(chain.matchedKeywords,6,100) ||
        !textList(chain.reasons,4,140) || !count(chain.nodeCount) || !list(chain.nodes,industryMapLimits.nodes) ||
        chain.nodes.length > chain.nodeCount || !count(chain.edgeCount) || !list(chain.edges,industryMapLimits.edges) ||
        chain.edges.length > chain.edgeCount) return null
    industries.add(chain.id); knownNodes+=chain.nodeCount
    const ids=new Set()
    for (const node of chain.nodes) {
      if (!keys(node,['id','name','segment','companyCount','companies']) || !text(node.id,96) || ids.has(node.id) ||
          !text(node.name,120) || !text(node.segment,96) || !count(node.companyCount) ||
          !list(node.companies,industryMapLimits.memberships) || node.companies.length > node.companyCount) return null
      ids.add(node.id); nodes++; knownMembers+=node.companyCount
      const local=new Set()
      for (const row of node.companies) {
        if (!keys(row,['ticker','name','market','basis','role','reason','matchKind','source']) ||
            !text(row.ticker,32) || local.has(row.ticker) || !text(row.name,160) || !text(row.market,24) ||
            !text(row.basis,32) || !['candidate','also-mapped','coverage'].includes(row.role) || !safeSource(row.source,cutoff)) return null
        if (row.role === 'candidate') {
          if (candidateCompanies.has(row.ticker) || !['entity','node','scenario','industry'].includes(row.matchKind) || !text(row.reason,160)) return null
          candidateCompanies.add(row.ticker)
        } else if (row.reason !== undefined || row.matchKind !== undefined) return null
        local.add(row.ticker); companies.add(row.ticker); members++
      }
    }
    knownEdges+=chain.edgeCount
    const distinct=new Set()
    for (const edge of chain.edges) {
      if (!keys(edge,['from','to','relation','status','basis','tier','source','url','publishedAt','needsCalibration']) ||
          !ids.has(edge.from) || !ids.has(edge.to) || ![edge.relation,edge.status,edge.basis,edge.tier].every(x=>text(x,80)) ||
          !text(edge.source,320) || (edge.url !== undefined && (!text(edge.url,640) || !safeUrl(edge.url))) ||
          (edge.publishedAt !== undefined && !validDate(edge.publishedAt)) ||
          (cutoff && (!edge.publishedAt || edge.publishedAt > cutoff)) ||
          (edge.needsCalibration !== undefined && typeof edge.needsCalibration !== 'boolean')) return null
      const id=JSON.stringify([edge.from,edge.to,edge.relation,edge.source,edge.url])
      if (distinct.has(id)) return null
      distinct.add(id);edges++
    }
  }
  if (edges > industryMapLimits.edges || knownEdges > total.edges || nodes > industryMapLimits.nodes || members > industryMapLimits.memberships || knownNodes > total.nodes ||
      knownMembers > total.memberships || companies.size > total.companies || candidateCompanies.size > total.candidates ||
      industryMapBytes(value) > industryMapLimits.bytes) return null
  return structuredClone(value)
}
