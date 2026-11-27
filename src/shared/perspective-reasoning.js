// The request identifies the protocol expected by the active panel. Reading an old report does not upgrade it.
import { requiresDeepDeduction, requiresLogicReview } from './logic-review.js'
import { impactPeriods, perspectiveSourceRefs } from './impact-periods.js'
import { latestResearchDate } from './cutoff.js'

export const REASONING_REQUEST_PREFIX = 'ep-r2-'
export const reasoningModes = { documented: '已有资料', conditional: '条件推断', insufficient: '证据不足，暂不判断' }
export const companyImpactLabels = { bull: '可能受益', bear: '可能承压', undetermined: '方向待定' }
export function requiresPerspectiveReasoning(requestId) {
  return (typeof requestId === 'string' && requestId.startsWith(REASONING_REQUEST_PREFIX)) ||
    requiresLogicReview(requestId) || requiresDeepDeduction(requestId)
}

export function requiresPerspectiveCompanyImpacts(requestId) {
  return typeof requestId === 'string' && /^ep-r[34]-(?:web|local)-(?:company|horizons)-/u.test(requestId)
}

export function requiresImpactHorizons(requestId) {
  return typeof requestId === 'string' && /^ep-r[34]-(?:web|local)-horizons-/u.test(requestId)
}

function contentKey(value) {
  return typeof value === 'string' ? value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') : ''
}
function specificText(value, max = 1500) {
  if (typeof value !== 'string' || value.length > max) return false
  const key = contentKey(value)
  return key.length >= 4 && !/^(?:暂无|无|未知|不清楚|尚不明确|资料不足|证据不足|待核验|有待核实|有待观察|后续验证|进一步核实|以实际为准|参见上文|见上述|参见其他视角|不适用|无法判断|没有资料|暂不判断|具体假设|传导机制|反向条件|相反情况|待补充|暂无相关数据|待官方披露|本轮材料不足|tbd|unknown|todo)+$/u.test(key)
}
function originalUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\]/u.test(value)) return ''
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
        !url.hostname || (url.pathname === '/' && !url.search)) return ''
    url.hash = ''
    return url.href
  } catch { return '' }
}

// Strict projection of public fields without inventing an analysis for older receipts.
export function readPerspectiveReasoning(value) {
  if (!value || typeof value !== 'object' || !Object.hasOwn(reasoningModes, value.supportMode) ||
      !specificText(value.basis) || !specificText(value.countercase)) return null
  const { supportMode } = value
  if ((supportMode !== 'insufficient' || value.mechanism !== undefined) && !specificText(value.mechanism)) return null
  if (supportMode === 'documented') {
    if (!originalUrl(value.sourceRef) || !specificText(value.quote) || value.quote.length > 160 ||
        /^(?:第?[\d一二三四五六七八九十]+[页章条]|pages?\s*\d+)$/iu.test(value.quote.trim())) return null
  } else if (value.sourceRef !== undefined || value.quote !== undefined) return null
  if (value.difference !== undefined && !specificText(value.difference)) return null
  const out = { supportMode, basis: value.basis.trim(), countercase: value.countercase.trim() }
  for (const key of ['sourceRef', 'quote', 'mechanism', 'difference']) if (value[key] !== undefined) out[key] = value[key].trim()
  return out
}

function readImpactPeriod(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 6 ||
      !Object.hasOwn(companyImpactLabels, value.direction) ||
      !specificText(value.why, 2000) ||
      (value.watch !== null && !specificText(value.watch, 400)) ||
      (value.confidenceBasis !== null && !specificText(value.confidenceBasis, 1000)) ||
      (value.watch !== null && contentKey(value.why) === contentKey(value.watch)) ||
      (value.confidenceBasis !== null && [value.why, value.watch].some(text => contentKey(text) === contentKey(value.confidenceBasis))) ||
      (value.confidenceIndex !== null && (value.direction === 'undetermined' || value.confidenceBasis === null ||
        !Number.isInteger(value.confidenceIndex) || value.confidenceIndex < 1 || value.confidenceIndex > 100)) ||
      !Array.isArray(value.citations) || value.citations.length > 3) return null
  const citations = []
  const used = new Set()
  for (const cite of value.citations) {
    const address = originalUrl(cite?.sourceRef)
    if (!address || used.has(address) || !specificText(cite.quote, 160)) return null
    used.add(address)
    citations.push({sourceRef:cite.sourceRef.trim(), quote:cite.quote.trim()})
  }
  return {direction:value.direction, confidenceIndex:value.confidenceIndex, why:value.why.trim(),
    confidenceBasis:value.confidenceBasis?.trim() ?? null, watch:value.watch?.trim() ?? null, citations}
}

export function readPerspectiveCompanyImpacts(lens, requireHorizons = false) {
  if (!Array.isArray(lens.companyImpacts) || lens.companyImpacts.length > 20) return null
  const companies = new Map()
  const affected = lens.affectedTickers ?? []
  if (!Array.isArray(affected) || [...affected].some(ticker => typeof ticker !== 'string')) return null
  const tickers = new Set(affected.map(ticker => ticker.toUpperCase()))
  if (tickers.size !== affected.length) return null
  for (const row of lens.companyImpacts) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.ticker !== 'string') return null
    const ticker = row.ticker.toUpperCase()
    if (!tickers.has(ticker) || companies.has(ticker)) return null
    if (requireHorizons || Object.hasOwn(row, 'shortTerm') || Object.hasOwn(row, 'longTerm')) {
      const shortTerm = readImpactPeriod(row.shortTerm)
      const longTerm = readImpactPeriod(row.longTerm)
      if ((!shortTerm && row.shortTerm !== null) || (!longTerm && row.longTerm !== null) || (!shortTerm && !longTerm) ||
          Object.keys(row).length !== 3 || shortTerm && longTerm && contentKey(shortTerm.why) === contentKey(longTerm.why)) return null
      companies.set(ticker, {ticker, shortTerm, longTerm})
    } else {
      if (Object.keys(row).length !== 4 || !Object.hasOwn(companyImpactLabels, row.direction) ||
          !specificText(row.why) || !specificText(row.watch, 160) || contentKey(row.why) === contentKey(row.watch)) return null
      companies.set(ticker, {ticker, direction:row.direction, why:row.why.trim(), watch:row.watch.trim()})
    }
  }
  if (companies.size !== tickers.size) return null
  if (!companies.size) return specificText(lens.companyGap) ? {companyImpacts:[], companyGap:lens.companyGap.trim()} : null
  const phased = [...companies.values()].every(row=>Object.hasOwn(row,'shortTerm'))
  if ((lens.companyGap !== undefined && (!phased || !specificText(lens.companyGap))) ||
      lens.id === 'conspiracy' || lens.reasoning?.supportMode === 'insufficient') return null
  return {companyImpacts:[...companies.values()], ...(lens.companyGap && {companyGap:lens.companyGap.trim()})}
}

// Company periods supplement the five reviewed arguments. Bring a draft into
// the receipt format using only what the model actually provided.
function normalizeDirection(value) {
  if (typeof value !== 'string') return value
  const v = value.trim().toLowerCase()
  if (['bull', 'bullish', 'positive', 'long', 'up'].includes(v) || /^(?:利好|偏利好|看多|偏多|受益)/u.test(v)) return 'bull'
  if (['bear', 'bearish', 'negative', 'short', 'down'].includes(v) || /^(?:利空|偏利空|看空|偏空|受损|承压)/u.test(v)) return 'bear'
  if (['undetermined', 'neutral', 'mixed', 'unknown'].includes(v) || /^(?:待定|中性|未定|分化)/u.test(v)) return 'undetermined'
  return value.trim()
}

function clipStr(value, max) {
  if (typeof value !== 'string') return value
  const text = value.trim()
  const chars = [...text]
  return chars.length <= max ? text : chars.slice(0, max).join('')
}

function coercePeriodInput(raw, fallbackDirection, deepMode) {
  if (!deepMode) return raw
  if (typeof raw === 'string' && raw.trim()) {
    return {
      direction: normalizeDirection(fallbackDirection) || 'undetermined',
      why: clipStr(raw, 2000),
      watch: '跟踪公司订单、出货与分部毛利率变化',
      confidenceIndex: null,
      confidenceBasis: null,
      citations: [],
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const whyText = clipStr(raw.why ?? raw.reason ?? raw.analysis ?? raw.mechanism, 2000)
  const dir = normalizeDirection(raw.direction ?? fallbackDirection)
  const watchText = typeof raw.watch === 'string' ? clipStr(raw.watch, 400) : raw.watch
  const rawBasis = typeof raw.confidenceBasis === 'string'
    ? clipStr(raw.confidenceBasis, 1000)
    : raw.confidenceBasis ?? (dir !== 'undetermined' && Number.isInteger(raw.confidenceIndex) ? '基于产业链传导与壁垒定价权的条件推演' : null)
  return {
    ...raw,
    direction: dir,
    why: whyText,
    watch: watchText,
    confidenceBasis: rawBasis,
  }
}

export function prepareCompanyPeriods(report, scan, refs = perspectiveSourceRefs(scan), { deepMode = requiresDeepDeduction(report?.request_id ?? report?.requestId) } = {}) {
  if (!Array.isArray(report?.perspectives)) return report
  const validTicker = /^[A-Z0-9][A-Z0-9._-]{0,39}$/iu
  const allowed = new Set(scan.candidates.flatMap(candidate =>
    [candidate, ...(scan.researchCutoff ? [] : candidate.otherListings ?? [])].map(row=>row.ticker.toUpperCase())))
  return {...report,perspectives:report.perspectives.map(lens=>{
    if (!lens || typeof lens !== 'object' || Array.isArray(lens)) return lens
    const notes = new Set()
    const shape = lens.companyImpacts
    const rows = Array.isArray(shape) ? shape : shape && typeof shape === 'object'
      ? Object.entries(shape).map(([ticker,row])=>({...row,ticker:row?.ticker ?? ticker})) : []
    const companies = new Map()
    for (const row of rows) {
      const ticker = typeof row?.ticker === 'string' && validTicker.test(row.ticker.trim()) ? row.ticker.trim().toUpperCase() : ''
      if (!ticker || !allowed.has(ticker)) {
        notes.add(ticker ? ticker + ' 不在本轮公司候选中。' : '有一项分期判断缺可识别的公司代码。')
        continue
      }
      if (companies.has(ticker) || companies.size >= 20) continue
      if (lens.id === 'conspiracy' || lens.reasoning?.supportMode === 'insufficient') continue
      const periods = {}
      const flatFallback = deepMode && !Object.hasOwn(row, 'shortTerm') && !Object.hasOwn(row, 'longTerm') &&
        typeof (row.why ?? row.reason ?? row.analysis ?? row.mechanism) === 'string'
      for (const [period,label] of Object.entries(impactPeriods)) {
        const rawSource = flatFallback
          ? (period === 'shortTerm' ? row : null)
          : coercePeriodInput(row[period], row.direction, deepMode)
        const raw = flatFallback && period === 'shortTerm' ? coercePeriodInput(rawSource, row.direction, deepMode) : rawSource
        const why = contentKey(raw?.why)
        const watch = specificText(raw?.watch, 400) && contentKey(raw.watch) !== why ? raw.watch : null
        const basis = specificText(raw?.confidenceBasis, 1000) &&
          ![why,contentKey(watch)].includes(contentKey(raw.confidenceBasis)) ? raw.confidenceBasis : null
        const supplied = Array.isArray(raw?.citations) ? raw.citations : []
        const citations = new Map()
        for (const cite of supplied) {
          const sourceRef = cite?.sourceRef ?? refs.get(cite?.sourceId)
          const address = originalUrl(sourceRef)
          if (address && specificText(cite?.quote,160) && !citations.has(address) && citations.size < 3) {
            citations.set(address,{sourceRef,quote:cite.quote})
          }
        }
        const score = raw?.confidenceIndex
        const unverifiedLimit = deepMode ? 75 : 40
        const index = raw?.direction === 'undetermined' || basis === null || !Number.isInteger(score) || score < 1 || score > 100 ||
          (score >= unverifiedLimit && !citations.size) ? null : score
        periods[period] = readImpactPeriod({
          direction:raw?.direction, why:raw?.why, watch,
          confidenceIndex:index, confidenceBasis:basis,
          citations:[...citations.values()],
        })
        if (!periods[period] && !(flatFallback && period === 'longTerm')) notes.add(ticker + ' 缺可用的' + label.split(' · ')[0] + '解释。')
      }
      if (periods.shortTerm && periods.longTerm && contentKey(periods.shortTerm.why) === contentKey(periods.longTerm.why)) {
        periods.longTerm = null
        notes.add(ticker + ' 的中长期理由与短期重复，待补单独推演。')
      }
      if (periods.shortTerm || periods.longTerm) companies.set(ticker,{ticker,...periods})
    }
    if (Array.isArray(lens.affectedTickers)) {
      for (const value of lens.affectedTickers) {
        if (typeof value !== 'string' || !validTicker.test(value)) continue
        const ticker = value.toUpperCase()
        if (allowed.has(ticker) && !companies.has(ticker) && ![...notes].some(note=>note.startsWith(ticker+' '))) {
          notes.add(ticker + ' 尚缺可用的分期判断。')
        }
      }
    }
    const {companyGap, ...fields} = lens
    const existing = specificText(companyGap) ? companyGap.trim() : ''
    const note = [existing, ...[...notes].filter(item=>!existing.includes(item))].filter(Boolean).join(' ').slice(0,1000)
    return {...fields, affectedTickers:[...companies.keys()], companyImpacts:[...companies.values()],
      ...(note || !companies.size ? {companyGap:note || '本视角尚无可用的公司分期分析。'} : {})}
  })}
}

export function singlePerspectiveReasoningProblems(lens, {
  horizons = false,
  deepMode = false,
  lowConfidenceCount = 0,
  conclusions = new Set(),
  argumentsSeen = new Set(),
  companyReasons = new Set(),
  required = true,
} = {}) {
  const errors = []
  const prefix = lens.title + '（' + lens.id + '）'
  if (!required && lens.reasoning === undefined) return { errors, why: null, companyImpacts: null }
  const why = readPerspectiveReasoning(lens.reasoning)
  if (!why) {
    errors.push(prefix + ' 请填写 reasoning 的 supportMode、具体依据 basis 和可区别结论的 countercase；documented 还须有本轮披露原文网址 sourceRef 和实际片段短引 quote；除弃判外均须有 mechanism')
    return { errors, why: null, companyImpacts: null }
  }
  const keys = [why.basis, why.mechanism, why.countercase, why.difference].filter(Boolean).map(contentKey)
  const conclusion = contentKey(lens.narrative)
  const argument = [contentKey(why.mechanism || why.basis), contentKey(why.countercase)].join('|')
  if (!specificText(lens.narrative) || conclusions.has(conclusion) || argumentsSeen.has(argument) || new Set(keys).size !== keys.length) {
    errors.push(prefix + ' 的结论、依据、传导和反向观察须有实质内容；请删除重复模板并说明本视角的独特判断')
  }
  conclusions.add(conclusion)
  argumentsSeen.add(argument)
  if (why.supportMode === 'insufficient' && (lens.confidence !== 'low' || lens.affectedTickers?.length || lens.mechanisms?.length)) {
    errors.push(prefix + ' 证据不足时只说明缺口及如何补证，置信度应 low，mechanisms、affectedTickers 留空')
  }
  if (!deepMode && why.supportMode === 'conditional' && lens.confidence === 'high') {
    errors.push(prefix + ' 条件推断至多 medium，并说明依赖的未证假设')
  }
  if (lens.id === 'history' && why.supportMode !== 'insufficient' && !why.difference) errors.push(prefix + ' 类比须用 difference 说明足以改变结论的样本差异，缺可比材料可选 insufficient')
  if (lens.id === 'conspiracy' && (lens.confidence !== 'low' || lens.affectedTickers?.length || lens.mechanisms?.length || why.supportMode === 'documented' ||
      (why.supportMode === 'insufficient' && lowConfidenceCount))) {
    errors.push(prefix + ' 低置信且不得挂公司或作为已证事实；不提出猜测时 lowConfidence 留空')
  }
  const companyImpacts = readPerspectiveCompanyImpacts(lens, horizons)?.companyImpacts
  const reasonsInLens = new Set()
  for (const company of companyImpacts ?? []) {
    const phased = Object.hasOwn(company, 'shortTerm')
    const periods = phased ? Object.entries(impactPeriods).map(([period, label]) =>
      [label, company[period]]) : [['', company]]
    for (const [label, impact] of periods) {
      if (!impact) continue
      const reason = contentKey(impact.why)
      const key = company.ticker + '|' + reason
      const scope = prefix + ' 的 ' + company.ticker + (label ? ' ' + label : '')
      if (!deepMode && why.supportMode === 'conditional' && (!phased || impact.direction !== 'undetermined') &&
          !/如果|假设|前提|若|一旦|取决于|才会|才可能|才有|只有|仅当|视乎|在.{1,24}(?:前提|假设|条件|情景)下/u.test(impact.why)) {
        errors.push(scope + ' 属于条件推断，请在 why 写出判断依赖的具体条件')
      }
      if (reasonsInLens.has(reason) || companyReasons.has(key)) {
        errors.push(scope + ' 公司理由重复，请写出本视角及本期限的公司敞口、传导或抵消路径')
      }
      if (impact.confidenceIndex >= 75 && !impact.citations.length) errors.push(scope + ' 的高信心指数须附可核对的公司经营证据')
      if (!deepMode && impact.confidenceIndex >= 40 && impact.confidenceIndex < 75 && !impact.citations.length) {
        errors.push(scope + ' 如果没有本期限的原文依据，信心指数最多39')
      }
      companyReasons.add(key)
      reasonsInLens.add(reason)
    }
  }
  return { errors, why, companyImpacts }
}

export function perspectiveReasoningProblems(result) {
  const errors = []
  const requestId = result.request_id ?? result.requestId
  const required = requiresPerspectiveReasoning(requestId)
  const deepMode = requiresDeepDeduction(requestId)
  const companyImpactsRequired = requiresPerspectiveCompanyImpacts(requestId)
  const horizons = requiresImpactHorizons(requestId)
  const conclusions = new Set()
  const argumentsSeen = new Set()
  const argumentsById = new Map()
  const companyReasons = new Set()
  const lowConfidenceCount = result.lowConfidence?.length ?? 0
  for (const lens of result.perspectives || []) {
    const check = singlePerspectiveReasoningProblems(lens, {
      horizons, deepMode, lowConfidenceCount, conclusions, argumentsSeen, companyReasons, required,
    })
    errors.push(...check.errors)
    if (check.why) argumentsById.set(lens.id, { why: check.why, lens, companyImpacts: check.companyImpacts })
  }
  if (!required) return errors
  for (const row of [...(result.bullish || []), ...(result.bearish || [])]) {
    const ids = row.perspectives ?? []
    if (!ids.length) errors.push(row.ticker + ' 请注明实际支撑公司判断的视角 perspectives')
    let documented = false
    for (const id of ids) {
      const part = argumentsById.get(id)
      if (deepMode) {
        if (!part || id === 'conspiracy') {
          errors.push(row.ticker + ' 不得借用 ' + id + ' 排序；请改引 industry、politics、history 或 adversarial 视角')
        }
      } else if (!part || id === 'conspiracy' || part.why.supportMode === 'insufficient' ||
          !part.lens.affectedTickers?.some(ticker => ticker.toUpperCase() === row.ticker.toUpperCase())) {
        errors.push(row.ticker + ' 不得借用 ' + id + ' 排序；该视角须明确分析本证券且有依据或实际传导机制')
      } else if (part.why.supportMode === 'documented') documented = true
    }
    const period = result.summary.horizonDays > 90 ? 'longTerm' : 'shortTerm'
    if (!deepMode && companyImpactsRequired && ids.length && !ids.some(id => argumentsById.get(id)?.companyImpacts?.some(
      impact => impact.ticker === row.ticker.toUpperCase() &&
        (Object.hasOwn(impact,'shortTerm') ? impact[period]?.direction : impact.direction) === row.direction))) {
      errors.push(row.ticker + ' 的公司榜方向至少需要一个所引视角给出同向公司理由；净方向待定可保留各视角解释并移出公司榜')
    }
    if (!deepMode && (row.confidence === 'medium' || row.confidence === 'high') && !documented) errors.push(row.ticker + ' 仅条件视角支持时，公司方向宜保留为低置信或不入榜')
  }
  return errors
}

// Verify the identity of a document shown by the actual scan. Its interpretation remains the analyst's judgment.
export function perspectiveSourceProblems(perspectives, candidates, governanceDisclosures = [], rankedRows = [], publicDocuments = [], asOf = latestResearchDate(), precedents = []) {
  const sources = new Map()
  const quoted = text => text.normalize('NFKC').replace(/\s+/gu, '')
  function register(url, snippet, owners, kind, publishedAt) {
    const address = originalUrl(url)
    if (!address) return
    const citations = sources.get(address) ?? []
    citations.push({snippet: snippet ? quoted(snippet) : '', original: snippet || '', owners, kind, publishedAt})
    sources.set(address, citations)
  }
  for (const row of candidates) {
    if (row.source?.kind !== 'issuer-disclosure') continue
    const owners = new Set([row, ...(row.otherListings || [])].map(listing => listing.ticker.toUpperCase()))
    register(row.source.url, row.source.locator || row.source.locatorPrefix, owners, 'business',row.source.publishedAt)
  }
  for (const record of governanceDisclosures) {
    register(record.url, record.quote, new Set([record.ticker.toUpperCase()]), 'governance',record.publishedAt)
    if (record.detail) register(record.url, record.detail, new Set([record.ticker.toUpperCase()]), 'governance',record.publishedAt)
  }
  for (const precedent of precedents) {
    if (!precedent?.source?.url) continue
    const snippet = [precedent.title, precedent.similarity, precedent.limit, precedent.question,
      ...(precedent.windows ?? []).map(w => w.observation)].filter(Boolean).join(' ')
    register(precedent.source.url, snippet, new Set(), 'public', precedent.date)
  }
  const errors = []
  for (const doc of publicDocuments) {
    const owners = new Set()
    for (const row of candidates) {
      const names = [row.name,...(row.otherListings ?? []).map(listing => listing.name)]
      const tickers = [row,...(row.otherListings ?? [])].map(listing=>listing.ticker.toUpperCase())
      if (names.some(name => typeof name === 'string' && name.length >= 3 && doc.excerpt.toLowerCase().includes(name.toLowerCase())) ||
          (doc.excerpt.match(/\b[A-Z][A-Z0-9]{2,9}\b/gu) ?? []).some(word=>tickers.includes(word))) {
        tickers.forEach(ticker => owners.add(ticker))
      }
    }
    register(doc.url, doc.excerpt, owners, 'public',doc.publishedAt)
  }
  const eventLenses = new Set()
  for (const p of perspectives) {
    const critique = p.critique
    if (critique?.sourceRef && !sources.get(originalUrl(critique.sourceRef))?.some(row=>row.original.includes(critique.quote.trim()))) {
      errors.push(p.title + ' 的关键矛盾需要逐字引本轮原文，或省略 sourceRef 并改引原题。')
    }
    for (const company of p.companyImpacts ?? []) {
      if (!Object.hasOwn(company,'shortTerm')) continue
      for (const [period,label] of Object.entries(impactPeriods)) {
        const impact = company[period]
        if (!impact) continue
        const scope = p.title + ' ' + company.ticker + ' ' + label
        const matched = []
        for (const cite of impact.citations) {
          const records = sources.get(originalUrl(cite.sourceRef)) ?? []
          const excerpt = quoted(cite.quote.trim())
          const eligible = records.filter(row=>row.snippet.includes(excerpt))
          if (!eligible.length) errors.push(scope + ' 的引文须逐字对应本轮扫描中的原文或披露片段')
          if (coversOperatingPeriod(cite.quote, period)) matched.push(...eligible)
        }
        if (impact.confidenceIndex >= 75 && !matched.some(row =>
          row.kind !== 'governance' && row.owners.has(company.ticker.toUpperCase()) &&
          coversOperatingPeriod(row.original, period) && alignsPublication(row, period, asOf))) {
          errors.push(scope + ' 的高信心指数缺少本公司可核且能覆盖该期限的经营证据；改为较低指数或方向待定，或补引本轮符合条件的材料')
        }
      }
    }
    if (p.reasoning?.supportMode !== 'documented') continue
    const citations = sources.get(originalUrl(p.reasoning.sourceRef))
    if (!citations) {
      errors.push(p.title + ' 的 sourceRef 需要精确对应本轮扫描已给出的披露或已读公开原文；拟查文件或未核材料可改用 conditional 或 insufficient')
      continue
    }
    const excerpt = quoted(p.reasoning.quote || '')
    const matching = citations.filter(c => excerpt && c.snippet.includes(excerpt))
    const owned = matching.filter(c => c.kind !== 'public' && (p.affectedTickers ?? []).every(t => c.owners.has(t.toUpperCase())))
    if (!matching.length) errors.push(p.title + ' 的 quote 须连续引自该原文的本轮定位片段；文件标题或其他材料不能代替所引事实')
    else if (matching.every(c => c.kind === 'public') && (p.companyImpacts?.some(row=>row.shortTerm || row.longTerm) || !p.affectedTickers?.length)) eventLenses.add(p.id)
    else if (!owned.length) errors.push(p.title + ' 的已列资料不能直接佐证其他发行人的敞口；公开报道仅证明事件时 affectedTickers 留空，经营影响另查公司依据')
    else if (owned.every(c => c.kind !== 'business')) eventLenses.add(p.id)
  }
  for (const row of rankedRows) {
    if (!row.perspectives?.some(id => eventLenses.has(id))) continue
    const needsBusiness = ['high', 'medium'].includes(row.confidence)
    const otherSupport = perspectives.some(p => row.perspectives.includes(p.id) && !eventLenses.has(p.id) &&
      p.id !== 'conspiracy' && p.affectedTickers?.some(ticker => ticker.toUpperCase() === row.ticker.toUpperCase()) &&
      (needsBusiness ? p.reasoning?.supportMode === 'documented' && p.confidence !== 'low' :
        ['conditional','documented'].includes(p.reasoning?.supportMode)))
    if (!otherSupport) errors.push(row.ticker + ' 的公开事件材料仅支撑事件事实。公司方向须有独立的经营传导依据，中高置信还需有本轮对应经营披露的视角；缺证可留空公司榜。')
  }
  return errors
}

function coversOperatingPeriod(text, period) {
  if (/…|\.\.\.|匿名|未经证实|正在磋商|知情人士|据传|sources? familiar|anonym|rumou?r|in talks/iu.test(text) ||
      !/订单|产量|销量|收入|交付|验收|成本|停产|合同|采购|产能|供应|出货|合同额|\b(?:orders?|contracts?|sales|deliver(?:y|ies)|revenue|costs?|output|shipments?|purchase[sd]?|production|supply|capacity)\b/iu.test(text)) return false
  const concrete = /已签|已完成|已宣布|已确认|已生效|已取消|已停止|已暂停|已延后|明确|正式|公告|披露|确定|保证|不可撤销|必须|实际|同比|\b(?:signed|confirmed|announced|cancelled|reported|binding|committed|scheduled|recorded|required|has (?:halted|stopped)|in force)\b/iu
  const window = period === 'shortTerm'
    ? /本季度|当季|近期|今[明]两?月|未来[一二三1-3]个月|未来\s*(?:30|60|90)\s*天|即日起|立即生效|当前|已(?:暂停|取消|签订|终止|交付)|\b(?:currently|effective immediately|this (?:quarter|month)|next (?:month|quarter|(?:30|60|90) days)|has (?:stopped|signed|halted|cancelled))\b/iu
    : /未来[一二两三123]年|未来半年|未来\s*(?:[4-9]|1[0-2]|[四五六七八九十]+)个?月|覆盖至|延续至|持续(?:半年|到|至)|明年|多[年期]|年度(?:订单|合同)|\b(?:multi-?year|next (?:year|(?:six|nine|twelve|6|9|12) months)|ann(?:ual|ually) (?:orders|contract)|through (?:the end of|20\d{2}))\b/iu
  return concrete.test(text) && window.test(text)
}

function alignsPublication(row, period, asOf) {
  const date = Date.parse(row.publishedAt)
  const start = Date.parse(asOf)
  if (!Number.isFinite(date) || date > start) return false
  // Relative language such as "this quarter" belongs to the original
  // publication's clock. An older record needs an explicit still-active end.
  const statedEnd = /(?:有效期至|合同覆盖至|持续至|延续至|through|until)\s*(20\d{2})\s*(?:年\s*(\d{1,2})\s*月)?/iu.exec(row.original)
  if (statedEnd) {
    const month = Number(statedEnd[2] || 12)
    if (month >= 1 && month <= 12 && Date.UTC(Number(statedEnd[1]),month,1) > start + (period === 'longTerm' ? 90 : 1) * 86400000) return true
  }
  return start - date <= (period === 'longTerm' ? 90 : 45) * 86400000
}
