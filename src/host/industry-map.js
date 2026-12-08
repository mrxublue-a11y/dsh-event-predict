import { randomUUID } from 'node:crypto'
import { candidateSource } from '../core/scan-evidence.js'
import { industryMapBytes, industryMapLimits, readIndustryMap } from '../shared/industry-map.js'

const priority = { verified:0, classification:1, 'industry-consensus':2 }
const clip = (v,n) => [...v].slice(0,n).join('')
const texts = (values,limit,max) => (values ?? []).filter(x=>typeof x === 'string' && x).slice(0,limit).map(x=>clip(x,max))
const identity = (industry,nodeId) => JSON.stringify([industry,nodeId])

function evidence(row,view) {
  const source=candidateSource(row,view.sources?.get(row.nodeId+'/'+row.ticker))
  if (!source) return undefined
  const {companyTicker, ...fields}=source
  return fields
}

export function templateEdges(view,cutoff) {
  const nodes=new Set(view.nodes.map(node=>node.id))
  const seen=new Set(), result=[]
  for (const raw of view.edges ?? []) {
    if (!nodes.has(raw.from) || !nodes.has(raw.to) || ![raw.relation,raw.status,raw.basis,raw.tier,raw.source].every(v=>typeof v==='string' && v)) continue
    const dates=[raw.publishedAt,raw.published_at,raw.source_published_at].filter(v=>v!==undefined)
    const date=dates[0]
    if (dates.some(v=>typeof v!=='string' || v!==date || !/^\d{4}-\d{2}-\d{2}$/u.test(v) ||
        v.startsWith('0000') || !Number.isFinite(Date.parse(v+'T00:00:00Z')) || new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)) continue
    if (cutoff && (!date || date>cutoff)) continue
    const key=JSON.stringify([raw.from,raw.to,raw.relation,raw.source,raw.source_url])
    if (seen.has(key)) continue
    seen.add(key)
    result.push({from:raw.from,to:raw.to,relation:raw.relation,status:raw.status,basis:raw.basis,tier:raw.tier,source:raw.source,
      ...(raw.source_url && {url:raw.source_url}),...(date && {publishedAt:date}),
      ...(typeof raw.needs_calibration==='boolean' && {needsCalibration:raw.needs_calibration})})
  }
  return result
}

export function buildIndustryMap(request,scan,views) {
  const candidates=new Map(scan.candidates.map(row=>[row.ticker,row]))
  const allNodes=[], allChains=[]
  const edgesByChain=new Map()
  let memberships=0, edgesTotal=0
  for (const industry of scan.industries) {
    const view=views.get(industry.id)
    const edges=templateEdges(view,scan.researchCutoff)
    edgesByChain.set(industry.id,edges);edgesTotal+=edges.length
    const chain={id:industry.id,name:industry.name,matchType:industry.matchType,
      matchedKeywords:texts(industry.matchedKeywords,6,100),reasons:texts(industry.reasons,4,140),nodeCount:view.nodes.length,nodes:[],edgeCount:edges.length,edges:[]}
    const local=new Map()
    for (const raw of view.nodes) {
      const node={id:raw.id,name:raw.name,segment:raw.segment,companyCount:0,companies:[]}
      const item={chain,node,rows:new Map(),view}
      local.set(raw.id,item); allNodes.push(item)
    }
    for (const row of view.companies) {
      const item=local.get(row.nodeId)
      const prior=item?.rows.get(row.ticker)
      if (item && (!prior || row.level < prior.level || (row.level === prior.level && priority[row.basis] < priority[prior.basis]))) {
        item.rows.set(row.ticker,row)
      }
    }
    for (const item of local.values()) { item.node.companyCount=item.rows.size; memberships+=item.rows.size }
    allChains.push(chain)
  }
  const graph={version:1,requestId:request.request_id,event:request.event,researchCutoff:scan.researchCutoff ?? null,
    totals:{...scan.totals,candidates:scan.candidates.length,memberships,edges:edgesTotal},industries:[],missing:texts(scan.missing,12,180)}
  const selectedNodes=new Set(scan.candidates.map(row=>identity(row.industry,row.nodeId)))
  const selectedChains=new Set(scan.candidates.map(row=>row.industry))
  const chainRank=chain=>selectedChains.has(chain.id)?0:chain.matchType === 'direct'?1:2
  const included=new Set(allChains.slice().sort((a,b)=>chainRank(a)-chainRank(b)).slice(0,industryMapLimits.industries))
  graph.industries=allChains.filter(chain=>included.has(chain))
  const eligible=allNodes.filter(item=>included.has(item.chain))
  const adjacent=new Set()
  for (const [id,edges] of edgesByChain) for (const edge of edges) {
    const from=identity(id,edge.from),to=identity(id,edge.to)
    if (selectedNodes.has(from)) adjacent.add(to)
    if (selectedNodes.has(to)) adjacent.add(from)
  }
  const nodeRank=item=>selectedNodes.has(identity(item.chain.id,item.node.id))?0:
    adjacent.has(identity(item.chain.id,item.node.id))?1:[...item.rows.keys()].some(ticker=>candidates.has(ticker))?2:3
  const kept=new Set(eligible.slice().sort((a,b)=>nodeRank(a)-nodeRank(b)).slice(0,industryMapLimits.nodes))
  // Preserve the catalog order within each chain. The hierarchy expresses membership, not flow.
  for (const item of eligible) if (kept.has(item)) item.chain.nodes.push(item.node)
  while (graph.industries.length && industryMapBytes(graph) > industryMapLimits.bytes) {
    const chain=graph.industries.at(-1)
    if (chain.nodes.length) chain.nodes.pop()
    else graph.industries.pop()
  }
  const visible=new Set(graph.industries.flatMap(chain=>chain.nodes))
  const rowsByNode=eligible.filter(item=>visible.has(item.node))
  const primary=[],other=[],background=[]
  for (const item of rowsByNode) {
    const extra=[]
    const ordered=[...item.rows.values()].sort((a,b)=>a.level-b.level || priority[a.basis]-priority[b.basis] || a.ticker.localeCompare(b.ticker))
    for (const row of ordered) {
      const hit=candidates.get(row.ticker)
      if (hit?.industry === row.industry && hit.nodeId === row.nodeId) primary.push({item,row,hit,role:'candidate'})
      else if (hit) other.push({item,row,role:'also-mapped'})
      else if (extra.length < 4) extra.push({item,row,role:'coverage'})
    }
    background.push(extra)
  }
  const nearbyEdges=[], remainingEdges=[]
  for (const chain of graph.industries) {
    const ids=new Set(chain.nodes.map(n=>n.id))
    for(const edge of edgesByChain.get(chain.id)) {
      if(!ids.has(edge.from) || !ids.has(edge.to)) continue
      const near=selectedNodes.has(identity(chain.id,edge.from)) || selectedNodes.has(identity(chain.id,edge.to))
      const group=near ? nearbyEdges : remainingEdges
      group.push({chain,edge})
    }
  }
  const ordered=[...primary,...nearbyEdges,...other,...remainingEdges]
  for (let i=0;i<4;i++) for (const group of background) if (group[i]) ordered.push(group[i])
  let count=0, edgeCount=0, bytes=industryMapBytes(graph)
  for (const {item,row,hit,role,chain,edge} of ordered) {
    if(edge) {
      const size=industryMapBytes(edge)+(chain.edges.length?1:0)
      if(edgeCount<industryMapLimits.edges && bytes+size<=industryMapLimits.bytes) {
        chain.edges.push(edge);bytes+=size;edgeCount++
      }
      continue
    }
    if (count >= industryMapLimits.memberships) continue
    const source=evidence(row,item.view)
    const company={ticker:row.ticker,name:row.name,market:row.market,basis:row.basis,role,
      ...(hit && {matchKind:hit.kind,reason:clip(hit.reason,160)}),...(source && {source})}
    const size=industryMapBytes(company)+(item.node.companies.length?1:0)
    if (bytes+size > industryMapLimits.bytes) continue
    item.node.companies.push(company);bytes+=size;count++
  }
  return readIndustryMap(graph)
}

// An opaque scan receipt exposes no extra model text. Only its owning execution
// can attach the original coverage to a draft. The final receipt embeds the map.
export function expandScanUniverse(scan, deep = false) {
  if (!scan?.candidates) return []
  if (!deep || scan.researchCutoff || !Array.isArray(scan.universe) || !scan.universe.length) return scan.candidates
  const seen = new Set(scan.candidates.map(row => row.ticker.toUpperCase()))
  const extra = []
  for (const row of scan.universe) {
    const key = row?.ticker?.toUpperCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    extra.push(row)
  }
  return extra.length ? [...scan.candidates, ...extra] : scan.candidates
}

export function authorizedPerspectiveSession(agentId, requestId, perspectiveId) {
  if (typeof agentId !== 'string' || !agentId || typeof requestId !== 'string' || !requestId) return null
  const root = 'session-event-predict-' + requestId
  if (!agentId.startsWith('session-event-predict-')) return agentId
  if (agentId === root) return root
  if (!perspectiveId) return null
  const suffix = agentId.slice(root.length)
  if (!suffix.startsWith('-lens-' + perspectiveId)) return null
  const tail = suffix.slice(('-lens-' + perspectiveId).length)
  return tail === '' || /^-try\d+$/u.test(tail) ? root : null
}

export function createScanSnapshots({now=Date.now,capacity=48,ttlMs=30*60000}={}) {
  const entries=new Map(), latest=new Map()
  const key=(args,exec,perspectiveId)=> {
    if (typeof args?.request_id !== 'string' || !args.request_id) return null
    const sessionId = perspectiveId
      ? authorizedPerspectiveSession(exec?.agent?.id, args.request_id, perspectiveId)
      : exec?.agent?.id
    return typeof sessionId === 'string' && sessionId ? JSON.stringify([sessionId, args.request_id, args.event]) : null
  }
  function remove(ref) {
    const entry=entries.get(ref)
    if (entry && latest.get(entry.id) === ref) latest.delete(entry.id)
    entries.delete(ref)
  }
  function prune() { for (const [ref,entry] of entries) if(entry.expires<=now()) remove(ref) }
  return {
    capture(args,exec,scan,map,context) {
      const id=key(args,exec)
      if (!id || !map || capacity <= 0) return null
      prune()
      if(entries.size>=capacity) remove(entries.keys().next().value)
      const ref=randomUUID()
      const precedents=context?.precedents?.length ? structuredClone(context.precedents) : undefined
      entries.set(ref,{id,map,context,perspectives:new Map(),expires:now()+ttlMs,
        ...(scan.publicResearch && {response:{...structuredClone(scan),industryMapRef:ref}}),
        scan:{candidates:structuredClone(scan.candidates),universe:structuredClone(scan.companies ?? []),industries:structuredClone(scan.industries ?? []),macroRegime:scan.macroRegime ? structuredClone(scan.macroRegime) : null,researchCutoff:scan.researchCutoff ?? null,industryMap:map,
          ...(precedents && {precedents}),
          ...(scan.publicResearch && {publicResearch:structuredClone(scan.publicResearch)}),
          ...(scan.governanceDisclosures?.length && {governanceDisclosures:structuredClone(scan.governanceDisclosures)})}})
      latest.set(id,ref)
      return ref
    },
    lookup(args,exec) { prune();return entries.get(latest.get(key(args,exec)))?.scan },
    lookupForPerspective(args,exec,perspectiveId) {
      prune()
      return entries.get(latest.get(key(args,exec,perspectiveId)))?.scan
    },
    savePerspective(args,exec,perspectiveId,payload) {
      prune()
      const entry=entries.get(latest.get(key(args,exec,perspectiveId)))
      if (!entry) return false
      entry.perspectives.set(perspectiveId,structuredClone(payload))
      return true
    },
    getPerspectives(args,exec) {
      prune()
      const entry=entries.get(latest.get(key(args,exec)))
      if (!entry?.perspectives?.size) return null
      return new Map([...entry.perspectives.entries()].map(([id,v])=>[id,structuredClone(v)]))
    },
    replay(args,exec) {
      prune()
      const entry=entries.get(latest.get(key(args,exec)))
      return entry?.response ? { response: structuredClone(entry.response), context: entry.context } : undefined
    },
    forPresentation(args,ref) {
      prune()
      const map=entries.get(ref)?.map
      return map?.requestId===args.request_id && map.event===args.event ? structuredClone(map) : null
    },
  }
}
