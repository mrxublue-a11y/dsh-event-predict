import { SCAN_META_KIND } from '../shared/contract.js'
import { researchCutoff } from '../shared/cutoff.js'
import { SlError } from '../host/errors.js'
import { createDataStore } from './repository.js'
import { lookupGovernanceDisclosures } from './governance-disclosures.js'
import { loadMacroRegime, macroRegimeGapMessage } from './macro-regime.js'
import { candidateSource, eventSignals, matchPrecedents, selectCandidates } from './scan-evidence.js'
import { exclusiveMarket, issuerListings, matchListedEntities } from './scan-entities.js'

const scanContexts = new WeakMap()
export function attachScanContext(scan, context) {
  if (scan && context) scanContexts.set(scan, context)
  return scan
}
export function readScanContext(scan) {
  return scan ? scanContexts.get(scan) ?? null : null
}

// 两条链共享半导体设备环节。关联命中保留独立标记，不增加关键词。
const RELATED_INDUSTRIES = new Map([
  ['semiconductor', 'ai-compute'],
  ['ai-compute', 'semiconductor'],
])
const BASIS_ORDER = { verified: 0, classification: 1, 'industry-consensus': 2 }
const normalize = text => text.normalize('NFKC').toLowerCase()

function keywordMatch(input, keyword) {
  const needle = normalize(keyword)
  if (!/^[a-z0-9 ]+$/.test(needle)) return input.includes(needle)
  return new RegExp('(^|[^a-z0-9])' + needle + '($|[^a-z0-9])').test(input)
}

function disclosedBy(row, cutoff) {
  const source = candidateSource(row, row.source)
  const date = source?.publishedAt
  if (!date || date.startsWith('0000-') || date > cutoff) return false
  // Parsing alone accepts calendar overflows such as February 30.
  const time = Date.parse(date + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date
}

async function readIndustry(store, id, cutoff) {
  const chainFile = 'chains/' + id + '.json'
  const coverageFile = 'coverage/' + id + '.json'
  const [chain, coverage] = await Promise.all([store.readJSON(chainFile), store.readJSON(coverageFile)])
  const missing = []
  if (!chain) missing.push(chainFile + ' 缺失')
  if (!coverage) missing.push(coverageFile + ' 缺失')
  if (!chain) return { nodes: [], companies: [], missing }
  if (chain.industry !== id || !Array.isArray(chain.nodes) || !Array.isArray(chain.instruments)) {
    throw new SlError('SL_IO', chainFile + ' 与产业目录不一致或缺少节点和标的')
  }
  if (coverage && (coverage.industry !== id || !Array.isArray(coverage.segments))) {
    throw new SlError('SL_IO', coverageFile + ' 与产业目录不一致或缺少覆盖环节')
  }

  const nodes = chain.nodes.map(node => cutoff
    ? { id: node.id, name: node.name, segment: node.segment, industry: id }
    : { ...structuredClone(node), industry: id })
  const segments = new Map(nodes.map(node => [node.id, node.segment]))
  const criteria = new Map((coverage?.segments ?? []).filter(s => typeof s?.criterion === 'string' && s.criterion).map(s => [s.nodeId, s.criterion]))
  const sources = new Map()
  function company(row, nodeId, level, basis) {
    if (!segments.has(nodeId)) throw new SlError('SL_IO', id + ' 公司映射引用了未知节点 ' + nodeId)
    if (row.source) sources.set(nodeId + '/' + row.ticker, row.source)
    return { ticker: row.ticker, name: row.name, market: row.market, industry: id,
      segment: segments.get(nodeId), nodeId, level, basis }
  }

  // 正式覆盖包含保留的模板公司及扩展公司，且已移除或迁移被纠正的映射。
  // Apply the evidence boundary to each original company-node row. Filtering
  // after ticker deduplication could expose a later filing or hide an earlier one.
  const eligible = rows => cutoff ? rows.filter(row => disclosedBy(row, cutoff)) : rows
  const companies = coverage
    ? coverage.segments.flatMap(({ nodeId, tickers }) => eligible(tickers).map(row => company(row, nodeId, row.level, row.basis)))
    : eligible(chain.instruments).map(row => company(row, row.node, 1, 'industry-consensus'))
  return { nodes, companies, missing, sources, edges: chain.edges ?? [], meta: chain.meta ?? null, criteria }
}

function dedupeCompanies(rows) {
  const byTicker = new Map()
  for (const row of rows) {
    const key = row.ticker.toUpperCase()
    const prev = byTicker.get(key)
    if (!prev || row.level < prev.level ||
        (row.level === prev.level && BASIS_ORDER[row.basis] < BASIS_ORDER[prev.basis])) {
      byTicker.set(key, row)
    }
  }
  return [...byTicker.values()].sort((a, b) => a.industry.localeCompare(b.industry) ||
    a.nodeId.localeCompare(b.nodeId) || a.ticker.localeCompare(b.ticker))
}

export async function scanEvent(dataDir, event, captureCoverage) {
  // Host 传入固定快照目录；直接调用时可只传事件原文。
  if (arguments.length === 1) {
    event = dataDir
    dataDir = undefined
  }
  if (typeof event !== 'string' || event.length < 1 || event.length > 4000) {
    throw new SlError('SL_ARGS', 'event 必须是 1..4000 字符串')
  }
  const cutoff = researchCutoff(event)
  const store = createDataStore(dataDir)
  const [catalog, aliases, rawPrecedents] = await Promise.all([
    store.readJSON('chains/index.json'),
    store.readJSON('aliases.json'),
    store.readJSON('event-precedents.json'),
  ])
  if (!Array.isArray(catalog?.industries) || !catalog.industries.length) {
    throw new SlError('SL_IO', 'chains/index.json 缺少产业目录')
  }
  if (aliases && !Array.isArray(aliases.aliases)) throw new SlError('SL_IO', 'aliases.json 缺少别名列表')
  const input = normalize(event)
  const precedents = matchPrecedents(input, rawPrecedents, cutoff, keywordMatch)
  const aliasHits = (aliases?.aliases ?? []).filter(row => keywordMatch(input, row.alias))
  const signals = eventSignals(input)
  const matches = new Map()
  for (const { id, keywords } of catalog.industries) {
    matches.set(id, keywords.filter(keyword => keywordMatch(input, keyword)))
  }
  // Resolve identities against the current snapshots, including template rows only
  // where formal coverage is missing. The data store reuses unchanged JSON by stat.
  const views = new Map(await Promise.all(catalog.industries.map(async ({ id }) => [id, await readIndustry(store, id, cutoff)])))
  const allRecords = [...views.values()].flatMap(view => view.companies)
  const listedHits = matchListedEntities(event, allRecords)
  const listings = issuerListings(allRecords)
  const market = exclusiveMarket(input)
  if (market) {
    for (const hit of [...listedHits.values()]) {
      const peer = listings.get(hit.id)?.find(row => row.market === market)
      if (peer && !listedHits.has(peer.ticker)) listedHits.set(peer.ticker, {
        kind: 'instrument', id: peer.ticker, alias: hit.alias, matchLabel: '指定市场对应的同一发行人',
      })
    }
  }
  const entityHits = [...aliasHits, ...listedHits.values()]
  if (entityHits.length) {
    for (const [id, { nodes, companies }] of views) {
      const nodeIds = new Set(nodes.map(node => node.id))
      const tickers = new Set(companies.map(company => company.ticker.toUpperCase()))
      const keywords = matches.get(id)
      const seen = new Set(keywords.map(normalize))
      for (const { kind, id: target, alias } of entityHits) {
        const found = kind === 'node' ? nodeIds.has(target) : kind === 'instrument' && tickers.has(target.toUpperCase())
        if (found && !seen.has(normalize(alias))) {
          seen.add(normalize(alias))
          keywords.push(alias)
        }
      }
    }
  }

  const direct = new Set(catalog.industries.filter(({ id }) => matches.get(id).length ||
    signals.some(signal => signal.industry === id && signal.kind === 'node')).map(row => row.id))
  const industries = []
  for (const { id, name } of catalog.industries) {
    const matchedKeywords = matches.get(id)
    const reasons = signals.filter(signal => signal.industry === id).map(signal => signal.reason)
    if (direct.has(id)) industries.push({ id, name, matchedKeywords, matchType: 'direct', reasons })
    else if (reasons.length) industries.push({ id, name, matchedKeywords, matchType: 'scenario', reasons })
    else if (direct.has(RELATED_INDUSTRIES.get(id))) industries.push({
      id, name, matchedKeywords, related: true, matchType: 'related', reasons: ['与命中行业共享半导体设备环节'],
    })
  }
  const selected = industries.map(({ id }) => views.get(id))
  const nodes = selected.flatMap(view => view.nodes)
  const companies = dedupeCompanies(selected.flatMap(view => view.companies))
  const selectedViews = new Map(industries.map((industry, i) => [industry.id, selected[i]]))
  // A sector word embedded in an issuer's name is not a separate mention of
  // that sector. An additional mention outside the name still supplies context.
  let context = input
  for (const entity of [...listedHits.values()].sort((a, b) => b.alias.length - a.alias.length)) {
    context = context.replaceAll(normalize(entity.alias), ' ')
  }
  const contextualAliases = entityHits.filter(item => item.kind !== 'node' || keywordMatch(context, item.alias))
  const candidates = selectCandidates(context, selectedViews, industries, contextualAliases,
    context === input ? signals : eventSignals(context), keywordMatch, { listings, market }).map(row => {
    const record = selectedViews.get(row.industry).sources.get(row.nodeId + '/' + row.ticker)
    const source = candidateSource(row, record)
    return source ? { ...row, source } : row
  })
  // 缺失文件也可能使别名无法归属，因此报告所有实际查询过的视图的缺口。
  const missing = [...views.values()].flatMap(view => view.missing)
  if (!aliases) missing.push('aliases.json 缺失')
  if (!industries.length) missing.push('未命中本地产业/环节关键词')
  else if (!companies.length && !cutoff) missing.push('命中的产业暂无公司覆盖')
  if (cutoff && !candidates.length) missing.push('截至 ' + cutoff + '，本地未找到符合事件及日期条件的公司证据。历史市场实际覆盖情况仍待核实。')

  const [governanceDisclosures, macroRegime] = await Promise.all([
    lookupGovernanceDisclosures(store, event, cutoff),
    loadMacroRegime(dataDir, { cutoff }),
  ])
  if (governanceDisclosures?.length === 0) {
    missing.push('本地收录的公司治理公告中没有匹配该人物、职务与期间的记录。本次没有联网检索，仍需核对监管或公司公告。')
  }
  if (!macroRegime) {
    missing.push(macroRegimeGapMessage(cutoff))
  }
  const result = {
    kind: SCAN_META_KIND, ...(cutoff ? { researchCutoff: cutoff } : {}), industries, nodes, companies, candidates,
    macroRegime: macroRegime ?? null,
    ...(governanceDisclosures && { governanceDisclosures }),
    totals: { industries: industries.length, nodes: nodes.length, companies: companies.length },
    missing,
  }
  // The scan tool freezes the original, date-filtered memberships before ticker deduplication.
  // Other callers keep the original canonical payload.
  attachScanContext(result, { views: selectedViews, precedents })
  captureCoverage?.(result, selectedViews, precedents)
  return result
}
