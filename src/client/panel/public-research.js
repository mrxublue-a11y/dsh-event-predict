import { latestResearchDate, researchCutoff } from '../../shared/cutoff.js'

const searchLabels = {
  read: '已取得原文', partial: '部分资料可用', 'no-match': '未找到匹配原文',
  unavailable: '公开检索未完成', 'not-requested': '本次未检索公开报道',
}
const factLabels = {
  supported: '证据支持', reported: '据来源报道', disputed: '来源说法有分歧',
  unverified: '尚缺证据', hypothetical: '题设假设',
}
const bounded = (s, max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max

export function publicRequestMode(id) {
  if (typeof id !== 'string') return null
  if (id.startsWith('ep-r3-web-') || id.startsWith('ep-r4-web-')) return 'web'
  if (id.startsWith('ep-r3-local-') || id.startsWith('ep-r4-local-')) return 'local'
  return null
}

function articleUrl(text) {
  if (!bounded(text, 2048) || /[\s\\]/u.test(text)) return false
  try {
    const url = new URL(text)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /\.[a-z]{2,}$/iu.test(url.hostname) && !/\.(?:local|internal|localhost)$/iu.test(url.hostname)
  } catch { return false }
}

function isoDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const instant = new Date(value + 'T00:00:00Z')
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value
}

// Project the original receipt once, before it enters any display, saved history or export.
export function readPublicResearch(value, event, receiptCutoff, requestId) {
  if (!value || !Object.hasOwn(searchLabels, value.status) || !Array.isArray(value.documents) ||
      value.documents.length > 24 || !Array.isArray(value.notes) || value.notes.length > 80 ||
      typeof value.query !== 'string' || value.query.length > 2000 || typeof value.searchedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T/u.test(value.searchedAt) || !Number.isFinite(Date.parse(value.searchedAt))) return null
  let cutoff
  try { cutoff = researchCutoff(event) } catch { return null }
  if (typeof event !== 'string' || !event.trim() || cutoff !== (receiptCutoff ?? null)) return null
  const asOf = cutoff || latestResearchDate()
  if (publicRequestMode(requestId) === 'local' && value.status !== 'not-requested') return null
  const documents = [], seen = new Set(), notes = []
  for (const row of value.documents) {
    if (!row || !/^S[1-9]\d*$/u.test(row.id) || seen.has(row.id) || !articleUrl(row.url) ||
        !bounded(row.title, 600) || !bounded(row.publisher, 240) || !bounded(row.origin, 480) ||
        !isoDay(row.publishedAt) || row.publishedAt > asOf || !bounded(row.excerpt, 8000)) return null
    seen.add(row.id)
    const { id, url, title, publisher, publishedAt, excerpt, origin } = row
    documents.push({ id, url, title, publisher, publishedAt, excerpt, origin })
  }
  if (value.status === 'read' && !documents.length ||
      documents.length && ['no-match', 'unavailable', 'not-requested'].includes(value.status)) return null
  for (const note of value.notes) {
    if (!bounded(note, 1200)) return null
    notes.push(note)
  }
  return { status: value.status, searchedAt: value.searchedAt, query: value.query, documents, notes }
}

function sourcesById(research, governance) {
  const sources = new Map(research.documents.map(doc => [doc.id, doc]))
  governance.forEach((row, i) => sources.set('G' + (i + 1), {
    title: row.ticker + ' · SEC 8-K 第 5.02 项', url: row.url,
    excerpt: row.quote, detail: row.detail, publishedAt: row.publishedAt,
  }))
  return sources
}

export function readFactChecks(rows, research, governance = []) {
  if (!research || !Array.isArray(rows) || !rows.length || rows.length > 12) return null
  const sources = sourcesById(research, governance)
  const kept = []
  for (const row of rows) {
    if (!row || !bounded(row.claim, 800) || row.claim.trim().length < 4 || !Object.hasOwn(factLabels, row.status) ||
        !Array.isArray(row.citations) || row.citations.length > 4) return null
    const ids = new Set(), citations = []
    for (const cite of row.citations) {
      const doc = sources.get(cite?.sourceId)
      if (!doc || ids.has(cite.sourceId) || !bounded(cite.quote, 600) || cite.quote.trim().length < 6) return null
      const quote = cite.quote.trim()
      if (!doc.excerpt.includes(quote) && !doc.detail?.includes(quote)) return null
      ids.add(cite.sourceId)
      citations.push({ sourceId: cite.sourceId, quote })
    }
    if ((row.status === 'reported' || row.status === 'supported') && !ids.size ||
        row.status === 'disputed' && ids.size < 2) return null
    kept.push({ claim: row.claim.trim(), status: row.status, citations })
  }
  return kept
}

export function createPublicResearchView(React) {
  const h = React.createElement
  function link(title, url) {
    return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, title)
  }
  return function PublicResearchView({ research, checks = [], governance = [], deepMode = false }) {
    if (!research) return null
    const { documents, notes, query, status, searchedAt } = research
    const sources = sourcesById(research, governance)
    function fact(row, i) {
      return h('li', { key: i, className: 'ep-checked-claim' },
        h('span', { className: 'ep-fact-state', 'data-fact-status': row.status }, factLabels[row.status]),
        h('p', null, row.claim),
        row.citations.length ? h('details', { className: 'ep-fact-citations' },
          h('summary', null, '查看引文 · ' + row.citations.length),
          row.citations.map((cite, j) => {
            const source = sources.get(cite.sourceId)
            if (!source) return null
            return h('div', { key: j }, h('blockquote', null, cite.quote),
              link(source.title, source.url),
              h('p', { className: 'ep-cite-byline' }, source.publisher ? source.publisher + ' · ' : '', h('time', { dateTime: source.publishedAt }, source.publishedAt),
                source.origin && source.origin !== source.publisher ? ' · 原始来源 ' + source.origin : ''))
          })) : null)
    }
    if (deepMode) {
      const publishersList = [...new Set(documents.map(doc => doc.publisher).filter(Boolean))]
      const previewOutlets = publishersList.slice(0, 4).join('、') + (publishersList.length > 4 ? ' 等' : '')
      const headline = documents.length
        ? '✔ 已联网核验 ' + documents.length + ' 篇公开报道' + (previewOutlets ? '（' + previewOutlets + '）' : '')
        : status === 'not-requested'
          ? '○ 本轮按设定情景推演（未发起联网检索）'
          : '○ 暂未检索到现成新闻原文 · 已按你的设定前提完成深度推演'
      return h('details', { className: 'ep-event-evidence ep-research-compact', 'data-public-research': status, 'aria-label': '公开资料核验情况' },
        h('summary', null,
          h('span', { className: 'ep-research-status-line' }, headline),
          h('span', { className: 'ep-research-toggle' }, documents.length ? '查看原文与核验明细' : '查看检索说明')),
        h('div', { className: 'ep-research-detail' },
          !documents.length && status !== 'not-requested' ? h('p', { className: 'ep-search-note' },
            '暂未搜到可直接逐字引用的已公开报道，分析结论基于产业链与政策机制推导；如需核对指定报道，可直接把完整 https:// 链接粘入事件框重跑。') : null,
          checks.length ? h('ol', { className: 'ep-fact-list' }, checks.map(fact)) : null,
          (documents.length || query || notes.length) ? h('details', { className: 'ep-source-register' },
            h('summary', null, documents.length ? '原始材料与检索记录（' + documents.length + ' 篇）' : '查看内部检索记录'),
            query ? h('p', null, '检索关键词　', query) : null,
            status !== 'not-requested' ? h('p', null, '检索于 ', h('time', { dateTime: searchedAt }, new Date(searchedAt).toLocaleString('zh-CN'))) : null,
            notes.map((note, i) => h('p', { key: i }, note)),
            documents.length ? h('ol', null, documents.map(doc => h('li', { key: doc.id },
              link(doc.title, doc.url),
              h('p', null, doc.publisher, ' · ', h('time', { dateTime: doc.publishedAt }, doc.publishedAt)),
              doc.origin !== doc.publisher ? h('p', null, '消息来源　', doc.origin) : null,
              h('blockquote', null, doc.excerpt)))) : null) : null))
    }
    return h('section', { className: 'ep-event-evidence', 'data-public-research': status, 'aria-label': '事件核验' },
      h('div', { className: 'ep-event-evidence-head' }, h('h3', null, '事件核验'),
        h('span', { className: 'ep-search-state' }, status === 'partial' && !documents.length ? '仅完成部分检索' : searchLabels[status], documents.length ? ' · ' + documents.length + ' 篇' : '')),
      checks.length ? h('ol', { className: 'ep-fact-list' }, checks.map(fact)) : null,
      notes.length && status !== 'read' ? h('p', { className: 'ep-search-note' }, notes[0]) : null,
      !documents.length && status !== 'not-requested' ? h('p', { className: 'ep-search-note' },
        '手头有原报道时，可以把链接贴进事件描述，再核验一次。') : null,
      (documents.length || query || notes.length > (status === 'read' ? 0 : 1)) ? h('details', { className: 'ep-source-register' },
        h('summary', null, documents.length ? '原始材料与检索记录' : '查看检索记录'),
        query ? h('p', null, '检索词　', query) : null,
        status !== 'not-requested' ? h('p', null, '检索于 ', h('time', { dateTime: searchedAt }, new Date(searchedAt).toLocaleString('zh-CN'))) : null,
        notes.slice(status === 'read' ? 0 : 1).map((note, i) => h('p', { key: i }, note)),
        documents.length ? h('ol', null, documents.map(doc => h('li', { key: doc.id },
          link(doc.title, doc.url),
          h('p', null, doc.publisher, ' · ', h('time', { dateTime: doc.publishedAt }, doc.publishedAt)),
          doc.origin !== doc.publisher ? h('p', null, '消息来源　', doc.origin) : null,
          h('blockquote', null, doc.excerpt)))) : null) : null)
  }
}
