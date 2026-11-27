// These rules locate research leads. They assign neither impact direction nor conviction.
const specificTerms = [
  { industry: 'pork', nodes: ['farming'], pattern: /生猪|活猪|毛猪|商品猪|肉猪|(?:待?出栏|待宰|调运)的猪/u, label: '活体猪养殖与出栏' },
  { industry: 'semiconductor', nodes: ['semicap'], pattern: /半导体(?:前道)?设备|晶圆(?:制造)?设备|光刻机|刻蚀机/u, label: '半导体前道设备' },
  { industry: 'semiconductor', nodes: ['silicon-wafer', 'fab-chemicals'], pattern: /半导体(?:设备[和与及、])?材料|晶圆(?:制造)?材料/u, label: '半导体材料' },
  { industry: 'copper', nodes: ['mining'], pattern: /铜矿(?=[^，,。；;！？!?\n]{0,18}(?:罢工|停工|停产|减产|暂停生产|复产))/u, label: '铜矿采选和矿山生产' },
]

// Require both a monetary authority and a rate action in the same clause.
const centralBank = /美联储|联邦储备委员会|美国联储|中国人民银行|央行|\bfed(?:eral reserve)?\b/iu
const rateAction = /降息|加息|(?:上调|下调|调降|调升|提高|降低)(?:政策|基准|联邦基金|目标)?利率/u
const rateChannels = [
  { industry: 'gold', nodes: ['mining'], label: '实际利率与美元可能影响金价，需核对实际利率、汇率和矿企金价敞口' },
  { industry: 'nonbank-finance', nodes: ['insurance', 'management'], label: '收益率曲线和资产价格可能影响投资收益，需核对资产负债结构及市场地域' },
]

export function eventSignals(input) {
  const signals = []
  for (const { industry, nodes, pattern, label } of specificTerms) {
    const term = input.match(pattern)?.[0]
    if (term) signals.push({ industry, nodes, kind: 'node', reason: '原文“' + term + '”对应' + label })
  }
  const clause = input.split(/[，,。；;！？!?\n]/u).find(part => centralBank.test(part) && rateAction.test(part))
  if (clause) {
    const term = clause.match(centralBank)[0] + ' / ' + clause.match(rateAction)[0]
    for (const { industry, nodes, label } of rateChannels) {
      signals.push({ industry, nodes, kind: 'scenario', reason: '政策情景线索（' + term + '），' + label })
    }
  }
  return signals
}

export const CANDIDATE_LIMIT = 24
const priorities = ['entity', 'node', 'scenario', 'industry']

const isIsoDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
  !value.startsWith('0000-') && Number.isFinite(Date.parse(value + 'T00:00:00Z')) &&
  new Date(Date.parse(value + 'T00:00:00Z')).toISOString().slice(0, 10) === value

export function matchPrecedents(input, rawPrecedents, cutoff, matchTerm) {
  if (!Array.isArray(rawPrecedents) || !rawPrecedents.length) return []
  const matchesGroups = groups => Array.isArray(groups) && groups.length > 0 &&
    groups.every(group => Array.isArray(group) && group.some(term => typeof term === 'string' && matchTerm(input, term)))
  const hits = []
  for (const row of rawPrecedents) {
    if (!row || typeof row.title !== 'string' || !isIsoDay(row.date)) continue
    if (cutoff && row.date > cutoff) continue
    if (!matchesGroups(row.criteria) && !matchesGroups(row.mechanism?.criteria)) continue
    const windows = (row.windows ?? []).filter(w =>
      typeof w?.observation === 'string' && isIsoDay(w.published) && (!cutoff || w.published <= cutoff)
    ).map(w => ({ label: w.label || '', published: w.published, observation: w.observation }))
    hits.push({
      id: row.id || '',
      title: row.title,
      date: row.date,
      similarity: row.similarity || '',
      limit: row.limit || '',
      question: row.mechanism?.question || '',
      source: row.source?.url ? { title: row.source.title || row.title, url: row.source.url, date: row.source.date || row.date } : null,
      windows,
    })
    if (hits.length >= 4) break
  }
  return hits
}

// Scope a citation to the exact issuer and node row used for this lead. Never fill
// a missing publication date from a snapshot date, report year or admission date.
export function candidateSource(company, record) {
  if (!record || (record.companyTicker && record.companyTicker !== company.ticker)) return null
  const source = {}
  for (const [field, limit] of Object.entries({ standard: 64, companyTicker: 24, document: 144, section: 120 })) {
    if (typeof record[field] === 'string' && record[field].length > 0 && record[field].length <= limit) source[field] = record[field]
  }
  if (typeof record.url === 'string' && record.url.length <= 320 && /^https?:\/\//iu.test(record.url)) source.url = record.url
  if (typeof record.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(record.publishedAt)) source.publishedAt = record.publishedAt
  if (Number.isSafeInteger(record.page) && record.page > 0) source.page = record.page
  if (typeof record.locator === 'string' && record.locator.length) {
    if (record.locator.length <= 160) source.locator = record.locator
    else source.locatorPrefix = [...record.locator].slice(0, 160).join('')
  }
  if (!source.standard && !source.document && !source.url) return null
  source.kind = (company.basis === 'verified' && source.companyTicker === company.ticker &&
    source.standard === '公司官方信息披露' && source.document && source.url) ? 'issuer-disclosure' : 'coverage-reference'
  return source
}

export function selectCandidates(input, views, industries, aliases, signals, matchTerm, { listings, market }) {
  const rows = []
  const named = new Map(aliases.filter(row => row.kind === 'instrument').map(row => [row.id.toUpperCase(), row]))
  for (const { id, related, matchedKeywords } of industries) {
    const { nodes, companies } = views.get(id)
    const focused = new Map()
    for (const node of nodes) {
      const term = [node.name, ...(node.aliases || [])].find(word => word && matchTerm(input, word))
        || aliases.find(alias => alias.kind === 'node' && alias.id === node.id)?.alias
      if (term) focused.set(node.id, { kind: 'node', reason: '命中环节名称或别名“' + term + '”' })
    }
    for (const signal of signals.filter(item => item.industry === id)) {
      for (const nodeId of signal.nodes) {
        if (!focused.has(nodeId) || signal.kind === 'node') focused.set(nodeId, signal)
      }
    }
    const nodeNames = new Map(nodes.map(node => [node.id, node.name]))
    const directRows = []
    for (const company of companies) {
      const entity = named.get(company.ticker.toUpperCase())
      const evidence = entity ? { kind: 'entity', reason: '命中' + (entity.matchLabel || '标的别名') + '“' + entity.alias + '”' } : focused.get(company.nodeId)
      if (evidence) directRows.push({ ...company, nodeName: nodeNames.get(company.nodeId), kind: evidence.kind, reason: evidence.reason })
    }
    if (directRows.length || focused.size || related || named.size || !matchedKeywords.length) {
      rows.push(...directRows)
    } else {
      for (const company of companies) {
        rows.push({ ...company, nodeName: nodeNames.get(company.nodeId), kind: 'industry',
          reason: '只命中行业词“' + matchedKeywords[0] + '”，公司对事件的敞口待核' })
      }
    }
  }
  const eligible = market ? rows.filter(row => row.market === market) : rows
  // Keep the explicitly requested security first, then the closest business
  // match. With equivalent evidence, use the unqualified home-market listing.
  const representative = new Map()
  for (const row of eligible) {
    const group = listings.get(row.ticker)
    if (!group) continue
    const hit = named.get(row.ticker.toUpperCase())
    const explicit = hit && (hit.matchLabel === '证券代码' || hit.matchLabel === '公司名称和股份类别' ||
      (hit.matchLabel === '覆盖公司名称' && group[0].ticker !== row.ticker))
    const order = priorities.indexOf(row.kind) * 4 + (explicit ? 0 : 2) + (row.ticker === group[0].ticker ? 0 : 1)
    const key = group[0].ticker
    if (!representative.has(key) || representative.get(key).order > order) representative.set(key, { ticker: row.ticker, order })
  }
  const distinct = eligible.filter(row => {
    const group = listings.get(row.ticker)
    return !group || representative.get(group[0].ticker).ticker === row.ticker
  })
  // Research leads are sampled across nodes, with stronger coverage first within each node.
  // A multi-node company keeps the reason from the most specific match.
  const selected = new Map()
  for (const kind of priorities) {
    const groups = new Map()
    const ordered = distinct.filter(row => row.kind === kind).sort((a, b) =>
      a.level - b.level || (a.basis === 'verified' ? 0 : 1) - (b.basis === 'verified' ? 0 : 1) ||
      a.ticker.localeCompare(b.ticker))
    for (const row of ordered) {
      const key = row.industry + '/' + row.nodeId
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(row)
    }
    while (groups.size) {
      for (const [key, group] of groups) {
        while (group.length) {
          const candidate = group.shift()
          const ticker = candidate.ticker.toUpperCase()
          if (selected.has(ticker)) continue
          const otherListings = listings.get(candidate.ticker)?.filter(row => row.ticker !== candidate.ticker)
          selected.set(ticker, otherListings ? { ...candidate, otherListings } : candidate)
          break
        }
        if (!group.length) groups.delete(key)
        if (selected.size === CANDIDATE_LIMIT) return [...selected.values()]
      }
    }
  }
  return [...selected.values()]
}
