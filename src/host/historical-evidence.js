import { evidenceReference } from '../shared/contract.js'
import { affirmsExposureText } from '../shared/exposure-statement.js'

function documentAddress(value) {
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    if (url.pathname === '/' && !url.search) return null
    // PDF viewers append navigation without changing the underlying filing.
    // Other fragments and every query parameter may identify different documents.
    if (/^#page=\d+(?:&(?:zoom|view)=[\w.,%-]+)*$/iu.test(url.hash)) url.hash = ''
    return url.href
  } catch { return null }
}

const normalized = text => String(text || '').normalize('NFKC').toLowerCase()
const compact = text => normalized(text).replace(/[\p{White_Space}\p{Punctuation}]/gu, '')

export function exposureExcerptProblem(entry, company, anchor, checkPolarity = true) {
  if (entry.scope !== 'exposure') return null
  const clean = text => String(text ?? '').normalize('NFKC').replace(/\s+/gu, '')
  const excerpt = clean(entry.detail)
  const source = company.source
  const originals = [source?.locator, source?.locatorPrefix].filter(text => typeof text === 'string' && clean(text).includes(excerpt))
  if (excerpt.length >= 8 && originals.length) {
    if (!checkPolarity) return null
    // A shorter locator prefix must not hide the governing verb in its longer source.
    const complete = originals.filter(text => !originals.some(other => other !== text && clean(other).includes(clean(text)) && clean(other).length > clean(text).length))
    if (complete.some(text => affirmsExposureText(text, entry.detail, anchor))) return null
    return '公司披露的该处原句未肯定这项经营敞口，包括否定、未确认或所选锚点不属于该引文；请勿截去否定语或将此作正向依据。'
  }
  return '公司敞口的 detail 须摘录本轮该公司披露片段中可对照的连续原句；分析请写到 mechanism。缺少直接敞口材料时请改为业务关联或条件观察。'
}

function shortTitle(value, company) {
  let title = compact(value)
  for (const prefix of [company.name, company.ticker].map(compact).sort((a, b) => b.length - a.length)) {
    if (prefix && title.startsWith(prefix)) {
      title = title.slice(prefix.length).replace(/^(?:集团股份有限公司|股份有限公司|集团有限公司|有限公司)(?=\d{4})/u, '')
    }
  }
  return title.replace(/(\d{4})年?(?:年度报告|年报)/gu, '$1年报')
    .replace(/(\d{4})年?(?:半年度报告|半年报)/gu, '$1半年报')
    .replace(/^(?:form)?10k(?:年报|年度报告)?$/u, '10k')
}

function pageNumber(locator) {
  const match = /第\s*([\d零〇一二两三四五六七八九十百]+)\s*[页頁]|\b(?:pages?|pp?\.?)\s*(\d+)\b/iu.exec(normalized(locator))
  if (!match) return null
  const label = match[1] || match[2]
  if (/^\d+$/u.test(label)) return Number(label)
  const digits = '零一二三四五六七八九'
  let total = 0
  let digit = 0
  for (const word of label.replace(/两/gu, '二').replace(/〇/gu, '零')) {
    if (word === '百' || word === '十') {
      total += (digit || 1) * (word === '百' ? 100 : 10)
      digit = 0
    } else digit = digits.indexOf(word)
  }
  return total + digit
}

function samePosition(reference, source) {
  const page = pageNumber(reference.locator)
  if (source.page && page !== null) return page === source.page
  const position = compact(reference.locator)
  if (!position) return false
  if ([source.section, source.locator, source.locatorPrefix].some(text => text && compact(text) === position)) return true
  // The filing form may be in the title while the remaining section is supplied separately.
  return source.section && compact(source.section.replace(/^form\s+10-k[,;:\s]+/iu, '')) === position
}

function sameTitle(reference, source, company) {
  const title = shortTitle(reference.title, company)
  if (!title) return false
  if (source.document && title === shortTitle(source.document, company)) return true
  if (source.document) return false
  // A filing's stable identifier may still be known when the snapshot lacks a title.
  // Accept an explicit filing identifier from the source URL, never its host or date alone.
  const path = source.url && documentAddress(source.url) && new URL(source.url).pathname
  const filingId = path && (/\/(\d{9,})(?:_[a-z])?\.(?:pdf|html?)$/iu.exec(path)?.[1] ||
    /\/edgar\/data\/\d+\/(\d{18}|\d{10}-\d{2}-\d{6})\//iu.exec(path)?.[1])
  if (filingId && reference.title.match(/[\d-]+/gu)?.includes(filingId)) return true
  return /^form\s+10-k(?:\s*,|\s*$)/iu.test(source.section || '') && title === '10k'
}

// An ordinary scan can include both share classes of one issuer as alternatives.
// They share the selected filing, but another issuer's filing cannot support the row.
export function currentEvidenceProblem(entry, issuer, candidates) {
  const reference = evidenceReference(entry)
  const address = reference.url && documentAddress(reference.url)
  const ownerAddress = issuer.source?.url && documentAddress(issuer.source.url)
  const title = compact(reference.title)
  for (const peer of candidates.values()) {
    if (peer === issuer || !peer.source || (ownerAddress && ownerAddress === documentAddress(peer.source.url))) continue
    const peerNames = [peer.name, ...(peer.otherListings ?? []).map(row => row.name)].map(compact)
    if ((address && address === documentAddress(peer.source.url)) ||
        (title && !title.startsWith(compact(issuer.name)) && peerNames.some(name => name.length >= 2 && title.startsWith(name)))) {
      return '该引文对应本轮另一家公司（' + peer.name + '），请核对披露主体'
    }
  }
  if (entry.scope === 'exposure' || (address && address === ownerAddress) ||
      (issuer.source && sameTitle(reference, issuer.source, issuer))) {
    const problem = historicalEvidenceProblem(entry, issuer, candidates)
    if (problem && entry.scope === 'exposure') return problem + '。公司敞口需使用本轮可追溯的公司披露；尚待查证的材料可放在待核事项。'
    return problem
  }
  return null
}

export function historicalEvidenceProblem(entry, company, companies) {
  const source = company.source
  if (!source || (source.companyTicker && source.companyTicker !== company.ticker)) return '缺少本次扫描给出的该证券原文'
  if (entry.date !== source.publishedAt) return '公开日期须与扫描原文一致（' + source.publishedAt + '）'
  const reference = evidenceReference(entry)
  if (reference.url) {
    const address = documentAddress(reference.url)
    if (!address || address !== documentAddress(source.url)) return '原文网址与本次扫描给出的公司文件不符'
    if (entry.url) {
      const embedded = evidenceReference({ ...entry, url: undefined }).url
      if (embedded && documentAddress(embedded) !== address) return '来源文字中的网址与原文网址不符'
    }
    const title = compact(reference.title)
    if (title && !title.startsWith(compact(company.name))) {
      for (const peer of companies.values()) {
        const name = compact(peer.name)
        if (peer.ticker !== company.ticker && name.length >= 2 && title.startsWith(name) &&
            !compact(source.document).startsWith(name)) return '引文署名为其他候选公司，与本次原文归属不符'
      }
    }
    const page = pageNumber(reference.locator)
    if (source.page && page !== null && page !== source.page) return '引文页码与该公司扫描记录不符'
    const anchor = /^#page=(\d+)(?:&|$)/iu.exec(new URL(reference.url).hash)
    if (source.page && anchor && Number(anchor[1]) !== source.page) return '原文网址的页码与该公司扫描记录不符'
    return null
  }
  return sameTitle(reference, source, company) && samePosition(reference, source)
    ? null : '文件名或定位与本次扫描给出的公司原文不符，请沿用原文网址，或提供同一文件名和页码/章节'
}
