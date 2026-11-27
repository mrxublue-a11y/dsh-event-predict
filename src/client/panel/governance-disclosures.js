import { latestResearchDate, researchCutoff } from '../../shared/cutoff.js'

const actionLabels = { resignation: '辞任', reinstatement: '复任' }
const filingUrl = /^https:\/\/(?:www\.)?sec\.gov\/Archives\/edgar\/data\/\d+\/\d{18}\/[\w.-]+\.html?$/u

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function readGovernanceDisclosures(rows, event, receiptCutoff, preserveSourceOrder = false) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 64 || typeof event !== 'string' || !event.trim()) return []
  let cutoff
  try { cutoff = researchCutoff(event) } catch { return [] }
  if (cutoff !== (receiptCutoff ?? null)) return []
  const asOf = cutoff || latestResearchDate()
  const bounded = (value, limit) => typeof value === 'string' && value.trim() !== '' && value.length <= limit
  const kept = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const { ticker, person, action, effectiveDate, publishedAt, detail, url, quote } = row
    if (!bounded(ticker, 32) || !/^[A-Z0-9][A-Z0-9.\-]*$/.test(ticker) ||
        !bounded(person, 120) || typeof action !== 'string' || !Object.hasOwn(actionLabels, action) ||
        !isDate(effectiveDate) || !isDate(publishedAt) || publishedAt > asOf ||
        !bounded(detail, 1000) || !bounded(quote, 1000) || !bounded(url, 512) || !filingUrl.test(url)) continue
    kept.push({ ticker, person, action, effectiveDate, publishedAt, detail, url, quote })
  }
  return preserveSourceOrder ? kept : kept.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.url.localeCompare(b.url))
}

export function createGovernanceDisclosures(React) {
  const h = React.createElement
  function chineseDate(iso) {
    const [year, month, day] = iso.split('-')
    return h('time', { dateTime: iso }, year + '年' + Number(month) + '月' + Number(day) + '日')
  }
  return function GovernanceDisclosures({ rows, event, cutoff }) {
    const visible = readGovernanceDisclosures(rows, event, cutoff)
    if (!visible.length) return null
    const asOf = cutoff || latestResearchDate()
    return h('section', { className: 'ep-governance', 'data-governance-disclosures': '', 'aria-label': '已公开的人事披露' },
      h('h3', null, '已公开的人事披露'),
      h('ol', null, visible.map(row => h('li', { key: [row.url, row.ticker, row.person, row.action, row.effectiveDate].join('|') },
        h('strong', null, row.person, ' · ', actionLabels[row.action]), h('span', { className: 'ep-governance-ticker' }, row.ticker),
        h('p', null, row.detail),
        h('p', { className: 'ep-governance-dates' }, row.effectiveDate > asOf ? '预定生效 ' : '生效 ', chineseDate(row.effectiveDate), ' · 披露 ', chineseDate(row.publishedAt)),
        h('details', null, h('summary', null, '查看原文与出处'),
          h('blockquote', null, row.quote), h('a', { href: row.url, target: '_blank', rel: 'noopener noreferrer' }, 'SEC · Form 8-K 第 5.02 项'))))),
      h('p', { className: 'ep-quiet-text' }, '文件仅说明所列日期及职务。若题设假设再次变动或据此推演经营影响，还需相应证据。'))
  }
}
