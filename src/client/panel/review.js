import { latestResearchDate, researchCutoff } from '../../shared/cutoff.js'

function calendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

// Persist the actual local calendar day so changing time zones won't move the review window.
function localDay(instant, frozen) {
  if (typeof instant !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(instant) ||
      !calendarDay(instant.slice(0, 10))) return null
  const date = new Date(instant)
  if (!Number.isFinite(date.getTime())) return null
  if (calendarDay(frozen)) {
    const earliest = new Date(date.getTime() - 12 * 3600000).toISOString().slice(0, 10)
    const latest = new Date(date.getTime() + 14 * 3600000).toISOString().slice(0, 10)
    if (frozen >= earliest && frozen <= latest) return frozen
  }
  return latestResearchDate(date)
}

export function reviewCalendarDates(record) {
  const firstSavedDate = localDay(record?.createdAt ?? record?.createAt, record?.firstSavedDate)
  const reportedDate = localDay(record?.fullResult?.reportedAt, record?.reportedDate)
  return { ...(firstSavedDate && { firstSavedDate }), ...(reportedDate && { reportedDate }) }
}

function currentDay(today) {
  const day = today instanceof Date ? latestResearchDate(today) : today ?? latestResearchDate()
  if (!calendarDay(day)) throw new Error('复核日期无效。')
  return day
}

function baseWindow(record, today) {
  const unknown = { startDate: null, dueDate: null, anchor: 'unknown', status: 'unknown' }
  const result = record?.fullResult
  if (!result) return unknown
  let cutoff
  try { cutoff = researchCutoff(result.event) } catch { return unknown }
  let anchor, startDate
  if (cutoff || result.researchCutoff) {
    if (!cutoff || cutoff !== result.researchCutoff) return unknown
    anchor = 'cutoff'
    startDate = cutoff
  } else {
    const { firstSavedDate, reportedDate } = reviewCalendarDates(record)
    const useReported = reportedDate && reportedDate <= today &&
      (!firstSavedDate || Date.parse(result.reportedAt) <= Date.parse(record.createdAt ?? record.createAt))
    anchor = useReported ? 'reported' : 'saved'
    startDate = useReported ? reportedDate : firstSavedDate
  }
  if (!startDate || startDate > today) return unknown
  const days = result.summary?.horizonDays
  if (!Number.isInteger(days) || days < 30 || days > 183) return { ...unknown, startDate, anchor }
  // Calendar arithmetic in UTC avoids a daylight-saving hour moving the due date.
  const end = new Date(startDate + 'T00:00:00Z')
  end.setUTCDate(end.getUTCDate() + days)
  const dueDate = calendarDay(end.toISOString().slice(0, 10))
  if (!dueDate) return { ...unknown, startDate, anchor }
  return { startDate, dueDate, anchor, status: today >= dueDate ? 'due' : 'open' }
}

function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error(label + '须填写且不能超过 ' + max + ' 个字符。')
  return value.trim()
}

function reviewFields(input, record, day, stored) {
  const date = calendarDay(input?.date)
  if (!date || date > day) throw new Error('请填写真实的资料公开日期，不能晚于今天。')
  const fact = requiredText(input.fact, '经营事实', 4000)
  const source = requiredText(input.source, '资料来源', 2048)
  if (/^(?:无|未知|待核验|公开资料|公告|官网|来源|—|-)$/u.test(source)) throw new Error('请填写可查找的文件名称或原文链接。')
  const verdict = input.verdict
  if (!['supports', 'weakens', 'refutes', 'insufficient'].includes(verdict)) throw new Error('请选择这项事实对原判断的影响。')
  const kind = input.kind === undefined ? 'followup' : input.kind
  if (kind !== 'followup' && kind !== 'maturity') throw new Error('请选择有效的复核类型。')
  let observedThrough = null
  if (kind === 'maturity') {
    if (input.observedThrough != null && input.observedThrough !== '') {
      observedThrough = calendarDay(input.observedThrough)
      if (!observedThrough || observedThrough > date) throw new Error('经营事实核至日须为有效日期，且不得晚于资料公开日。')
    }
    if (!stored) {
      const { dueDate } = baseWindow(record, day)
      if (!dueDate || date < dueDate) throw new Error('到期复核需要明确的完整预测窗口，且资料公开日不得早于到期日。')
      if (verdict !== 'insufficient' && (!observedThrough || observedThrough < dueDate)) throw new Error('经营事实核至日须覆盖到期日，资料尚未覆盖完整窗口时请选择事实不足。')
    }
  }
  const correctsId = input.correctsId === undefined || input.correctsId === '' ? null : requiredText(input.correctsId, '被更正记录', 160)
  return { date, fact, source, verdict, kind, ...(observedThrough && { observedThrough }), ...(correctsId && { correctsId }) }
}

export function reviewInput(input, record, { today } = {}) {
  return reviewFields(input, record, currentDay(today), false)
}

export function sameReview(left, right) {
  return ['date', 'fact', 'source', 'verdict', 'kind', 'observedThrough', 'correctsId'].every(key => left[key] === right[key])
}

export function checkCorrection(entries, note) {
  if (note.correctsId && (!entries.some(entry => entry.id === note.correctsId) || entries.some(entry => entry.correctsId === note.correctsId))) {
    throw new Error('被更正的记录已缺失或已被更正，请选择最新的一条。')
  }
}

// Normalize the stored ledger independently of today's clock. Reopening a report
// on an earlier local day must never erase a valid observation from storage.
export function readReviews(values, record) {
  if (!Array.isArray(values) || !record?.fullResult) return []
  const reviews = []
  for (const value of values) {
    try {
      const id = requiredText(value?.id, '记录编号', 160)
      const recordedDate = localDay(value.recordedAt, value.recordedDate)
      if (!recordedDate || !calendarDay(value.date) || recordedDate < value.date) continue
      const note = reviewFields(value, record, recordedDate, true)
      if (reviews.some(entry => entry.id === id || sameReview(entry, note))) continue
      checkCorrection(reviews, note)
      reviews.push({ id, recordedAt: value.recordedAt, recordedDate, ...note })
    } catch { /* Keep valid history if an individual saved note is damaged. */ }
  }
  return reviews
}

export function visibleReviews(reviews, today) {
  const day = currentDay(today)
  return reviews.filter(entry => entry.date <= day && entry.recordedDate <= day &&
    (!(today instanceof Date) || Date.parse(entry.recordedAt) <= today.getTime()))
}

export function reviewWindow(record, { today } = {}) {
  const day = currentDay(today)
  const window = baseWindow(record, day)
  if (window.status !== 'due') return window
  const reviews = visibleReviews(readReviews(record.reviews, record), today)
  const superseded = new Set(reviews.map(entry => entry.correctsId))
  const latest = reviews.findLast(entry => entry.kind === 'maturity' && !superseded.has(entry.id))
  return latest && latest.verdict !== 'insufficient' && latest.observedThrough >= window.dueDate ?
    { ...window, status: 'reviewed' } : window
}
