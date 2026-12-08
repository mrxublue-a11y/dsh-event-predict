import { HISTORY_STORAGE_KEY, RESULT_META_KIND, validateResult } from '../../shared/contract.js'
import { readIndustryMap } from '../../shared/industry-map.js'
import { readPublicResearch, readFactChecks, publicRequestMode } from './public-research.js'
import { readGovernanceDisclosures } from './governance-disclosures.js'
import { latestResearchDate, researchCutoff } from '../../shared/cutoff.js'
import { compareMarketWindow } from './market-returns.js'
import { checkCorrection, readReviews, reviewCalendarDates, reviewInput, sameReview, visibleReviews } from './review.js'

export const HISTORY_LIMIT = 50

export function isUnresolvedResult(value) {
  return Boolean(
    value && (
      value.degraded === true ||
      value.unsaveable === true ||
      value.unresolved === true ||
      value.stage === 'unresolved' ||
      value.kind === 'event-predict/unresolved@1'
    )
  )
}

export function inferHistoryTier(fullResult, entry = {}) {
  if (fullResult) {
    const formalCount = (fullResult.bullish?.length || 0) + (fullResult.bearish?.length || 0)
    if (formalCount === 0 || fullResult.tier === 'scenario') return 'scenario'
    return entry?.tier === 'scenario' ? 'scenario' : 'evidence'
  }
  if (entry?.tier === 'evidence' || entry?.tier === 'scenario') return entry.tier
  const countSum = (Number.isSafeInteger(entry?.bullishCount) ? entry.bullishCount : 0) +
    (Number.isSafeInteger(entry?.bearishCount) ? entry.bearishCount : 0)
  return countSum > 0 ? 'evidence' : 'scenario'
}

export function samePrediction(first, second) {
  const id = first?.requestId ?? first?.request_id
  return !!id && id === (second?.requestId ?? second?.request_id) && first.event === second.event
}

export function copyablePrediction(result, observations, { allowUnverified = false } = {}) {
  if (!observations?.length) return result
  const cutoff = researchCutoff(result.event)
  const notes = observations.flatMap(observation => {
    const comparison = checkObservation(observation, cutoff)
    if (cutoff && comparison.timingStatus !== 'within-cutoff' && !allowUnverified) return []
    return [{ ...observation, comparison }]
  })
  return notes.length ? { prediction: result, marketObservations: notes } : result
}

function checkObservation(value, cutoff = null) {
  if (!value || !['manual', 'archive'].includes(value.origin)) throw new Error('请注明市场核对的来源。')
  if (value.origin === 'archive' && (!value.caseId || !value.title || !value.label)) throw new Error('请选择完整的历史案例和观察窗口。')
  return compareMarketWindow(value, { cutoff })
}

function sameObservation(a, b) {
  const sameSeries = (left, right) => left.ticker.trim().toUpperCase() === right.ticker.trim().toUpperCase() &&
    left.name.trim() === right.name.trim() &&
    Number(left.start) === Number(right.start) && Number(left.end) === Number(right.end) &&
    left.currency.trim().toUpperCase() === right.currency.trim().toUpperCase() && left.basis === right.basis &&
    left.source.trim() === right.source.trim() && left.dataAsOf === right.dataAsOf
  return a.origin === b.origin && a.caseId === b.caseId && a.startDate === b.startDate && a.endDate === b.endDate &&
    a.marketDataAsOf === b.marketDataAsOf && sameSeries(a.stock, b.stock) && sameSeries(a.benchmark, b.benchmark)
}

function readObservations(values, result) {
  if (!Array.isArray(values)) return []
  return values.flatMap(value => {
    try {
      if (!result || typeof value.id !== 'string' || !value.id || !Number.isFinite(Date.parse(value.recordedAt))) return []
      const comparison = checkObservation(value, researchCutoff(result.event))
      return [{ ...value, comparison }]
    } catch { return [] }
  })
}

function historySnapshot(value) {
  if (!value || isUnresolvedResult(value) || (value.kind !== undefined && value.kind !== RESULT_META_KIND)) return null
  // The session stores presentation metadata with requestId; the contract uses request_id.
  const request_id = value.request_id ?? value.requestId
  try {
    if (!validateResult({ ...value, request_id }).ok) return null
    const { industryMap: stored, governanceDisclosures: rows, publicResearch: storedResearch, factChecks: storedChecks, ...report } = value
    const industryMap = readIndustryMap(stored, { requestId: request_id, event: value.event, researchCutoff: value.researchCutoff ?? null })
    const governanceDisclosures = readGovernanceDisclosures(rows, value.event, value.researchCutoff, !!publicRequestMode(request_id))
    const publicResearch = readPublicResearch(storedResearch, value.event, value.researchCutoff, request_id)
    const factChecks = readFactChecks(storedChecks, publicResearch, governanceDisclosures)
    if (publicRequestMode(request_id) && (!publicResearch || !factChecks)) return null
    if (publicResearch && factChecks) Object.assign(report, { publicResearch, factChecks })
    if (industryMap) report.industryMap = industryMap
    if (governanceDisclosures.length) report.governanceDisclosures = governanceDisclosures
    return report
  } catch {
    // Keep the saved summary available even if a malformed detail cannot be validated.
    return null
  }
}

function historyEntry(entry, id, timestamp, fullResult) {
  const text = (value, fallback = '') => typeof value === 'string' ? value : fallback
  const count = (value, fallback = 0) => Number.isSafeInteger(value) && value >= 0 ? value : fallback
  const titles = entry.perspectiveTitles ?? fullResult?.perspectives.map(item => item.title)
  const observations = readObservations(entry.marketObservations, fullResult)
  const record = {
    id,
    createAt: timestamp,
    createdAt: timestamp, // Existing v1 records and callers use this spelling.
    tier: inferHistoryTier(fullResult, entry),
    event: text(entry.event, fullResult?.event),
    overall: text(entry.overall, fullResult?.summary.overall),
    topBull: text(entry.topBull, fullResult?.bullish[0]?.name),
    topBear: text(entry.topBear, fullResult?.bearish[0]?.name),
    bullishCount: count(entry.bullishCount, fullResult?.bullish.length),
    bearishCount: count(entry.bearishCount, fullResult?.bearish.length),
    perspectiveTitles: Array.isArray(titles) ? titles.filter(title => typeof title === 'string').slice(0, 5) : [],
    fullResult,
    ...(observations.length ? { marketObservations: observations } : {}),
  }
  Object.assign(record, reviewCalendarDates({ ...record, firstSavedDate: entry.firstSavedDate, reportedDate: entry.reportedDate }))
  const reviews = readReviews(entry.reviews, record)
  if (reviews.length) record.reviews = reviews
  return record
}

export function createHistoryStore(storage, key = HISTORY_STORAGE_KEY, limit = HISTORY_LIMIT, now = Date.now, id = () => globalThis.crypto?.randomUUID?.()) {
  const capacity = Number.isSafeInteger(limit) ? Math.min(HISTORY_LIMIT, Math.max(0, limit)) : HISTORY_LIMIT

  function local() {
    // Some browsers deny access in the localStorage getter itself.
    const target = storage === undefined ? globalThis.localStorage : storage
    if (!target) throw new Error('本地历史存储不可用。')
    return target
  }

  function visibleRecord(record, today = new Date(now())) {
    if (!record.reviews?.length) return record
    const visible = visibleReviews(record.reviews, today)
    if (visible.length === record.reviews.length) return record
    const { reviews, ...copy } = record
    return visible.length ? { ...copy, reviews: visible } : copy
  }

  function read(forWrite = false) {
    const raw = local().getItem(key)
    if (!raw) return []
    let items
    try { items = JSON.parse(raw) } catch { return [] }
    if (!Array.isArray(items)) return []

    const records = []
    const today = new Date(now())
    for (const entry of items) {
      if (records.length >= capacity) break
      const timestamp = entry?.createAt || entry?.createdAt
      if (typeof entry?.id !== 'string' || !entry.id || typeof timestamp !== 'string' || !timestamp || typeof entry.event !== 'string') continue
      const record = historyEntry(entry, entry.id, timestamp, historySnapshot(entry.fullResult))
      records.push(forWrite ? record : visibleRecord(record, today))
    }
    return records
  }

  function write(items) {
    local().setItem(key, JSON.stringify(items))
  }

  function makeId(time) {
    const generated = id()
    return typeof generated === 'string' && generated ? generated : time + '-' + Math.random().toString(16).slice(2)
  }

  function distinctId(value, rows) {
    let candidate = value, suffix = 1
    while (rows.some(item => item.id === candidate)) candidate = value + '-' + ++suffix
    return candidate
  }

  function makeEntry(entry) {
    if (isUnresolvedResult(entry) || isUnresolvedResult(entry?.fullResult)) {
      throw new Error('未通过终稿复核的结果不能存入历史。')
    }
    const fullResult = historySnapshot(entry.fullResult)
    if (entry.fullResult != null && !fullResult) throw new Error('结果格式无效，无法存入历史。')
    const time = now()
    const instant = new Date(time)
    return historyEntry(entry, makeId(time), instant.toISOString(), fullResult)
  }

  function insertRecord(items, item) {
    if (capacity === 0) throw new Error('本机历史容量为零，无法保存。')
    item.id = distinctId(item.id, items)
    if (items.length >= capacity) {
      const untracked = items.findLastIndex(entry => !entry.reviews?.length && !entry.marketObservations?.length)
      if (untracked < 0) throw new Error('本机历史已满，现有记录均含经营事实或行情核对；请先手动删除一份不再需要的报告。')
      items.splice(untracked, 1)
    }
    items.unshift(item)
  }

  function add(entry = {}) {
    const item = makeEntry(entry)
    const items = read(true)
    const existing = item.fullResult && items.find(record => samePrediction(record.fullResult, item.fullResult))
    if (existing) return visibleRecord(existing)
    insertRecord(items, item)
    write(items)
    return visibleRecord(item)
  }

  return {
    list: () => read(),
    read: () => read(),
    add,
    appendObservation(result, recordId, observation, { allowUnverified = false } = {}) {
      if (!historySnapshot(result)) throw new Error('需要先打开一份完整预测才能保存行情。')
      const cutoff = researchCutoff(result.event)
      if (result.researchCutoff && result.researchCutoff !== cutoff) throw new Error('原预测的资料截至日与核验回执不一致。')
      const comparison = checkObservation(observation, cutoff)
      const items = read(true)
      let record = recordId ? items.find(item => item.id === recordId) : items.find(item => samePrediction(item.fullResult, result))
      if (recordId && !samePrediction(record?.fullResult, result)) throw new Error('这条历史记录已更改或删除，请重新打开。')
      if (cutoff && comparison.timingStatus !== 'within-cutoff' && !allowUnverified) {
        throw new Error('这份行情的版本时点未核实或晚于资料截至日，请先开启事后行情。')
      }
      if (!record) {
        record = makeEntry({ fullResult: result })
        insertRecord(items, record)
      }
      const entries = record.marketObservations ?? []
      if (entries.some(entry => sameObservation(entry, observation))) return visibleRecord(record)
      const time = now()
      const saved = { ...observation, comparison, id: makeId(time), recordedAt: new Date(time).toISOString() }
      record.marketObservations = [...entries, saved]
      write(items)
      return visibleRecord(record)
    },
    appendReview(result, recordId, input) {
      if (!historySnapshot(result)) throw new Error('需要先打开一份完整预测才能保存经营复核。')
      const items = read(true)
      let record = recordId ? items.find(item => item.id === recordId) : items.find(item => samePrediction(item.fullResult, result))
      if (recordId && !samePrediction(record?.fullResult, result)) throw new Error('这条历史记录已更改或删除，请重新打开。')
      if (!record) {
        record = makeEntry({ fullResult: result })
        insertRecord(items, record)
      }
      const time = now()
      const recorded = new Date(time)
      const note = reviewInput(input, record, { today: recorded })
      const reviews = record.reviews ?? []
      if (reviews.some(entry => sameReview(entry, note))) return visibleRecord(record)
      checkCorrection(reviews, note)
      const reviewId = distinctId(makeId(time), reviews)
      const recordedAt = recorded.toISOString()
      const recordedDate = latestResearchDate(recorded)
      record.reviews = [...reviews, { id: reviewId, recordedAt, recordedDate, ...note }]
      write(items)
      return visibleRecord(record)
    },
    removeObservation(recordId, observationId) {
      const items = read(true)
      const record = items.find(item => item.id === recordId)
      if (!record?.marketObservations?.some(item => item.id === observationId)) return false
      record.marketObservations = record.marketObservations.filter(item => item.id !== observationId)
      write(items)
      return true
    },
    get(id) {
      return read().find(item => item.id === id) ?? null
    },
    remove(id) {
      const items = read(true)
      const remaining = items.filter(item => item.id !== id)
      if (remaining.length !== items.length) write(remaining)
    },
    clear() {
      local().removeItem(key)
    },
  }
}
