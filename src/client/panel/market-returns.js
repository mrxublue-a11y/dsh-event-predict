import { latestResearchDate } from '../../shared/cutoff.js'

const twoDecimals = new Intl.NumberFormat('en-US', {
  useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2,
})
const currencyNames = new Intl.DisplayNames(['en'], { type: 'currency', fallback: 'none' })
const bases = new Set(['price', 'total-return', 'net-total-return', 'vendor-adjusted'])

function validDate(value, label) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000')) {
    const date = new Date(value + 'T00:00:00Z')
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value
  }
  throw new Error(label + '须为实际存在的日期，格式为 YYYY-MM-DD。')
}

function positivePrice(value, label) {
  const decimal = /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
  const number = typeof value === 'string' && decimal.test(value.trim()) ? Number(value.trim()) : value
  if (typeof number !== 'number' || !Number.isFinite(number) || number <= 0) throw new Error(label + '须为大于零的有限数值。')
  return number
}

function hasSource(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || /^(?:—|-|无|未知|待查|待核验|不详|行情|数据|来源|公开资料|官网|n\/?a|unknown)$/iu.test(text)) return false
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) {
    return !/^(?:https?|javascript|data|file|ftp|mailto):/i.test(text) && /\p{L}.*\p{L}/u.test(text)
  }
  try {
    const url = new URL(text)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && (url.pathname !== '/' || !!url.search)
  } catch { return false }
}

function readSeries(series, label) {
  if (typeof series?.ticker !== 'string' || !series.ticker.trim() || typeof series.name !== 'string' || !series.name.trim()) {
    throw new Error('请填写' + label + '的代码和名称。')
  }
  if (!bases.has(series.basis)) throw new Error('请选择' + label + '的收盘口径。')
  const currency = typeof series.currency === 'string' ? series.currency.trim().toUpperCase() : ''
  if (!/^[A-Z]{3}$/.test(currency) || ['XXX', 'XTS'].includes(currency) || !currencyNames.of(currency)) {
    throw new Error('请填写' + label + '明确的三字母币种代码，例如 CNY。')
  }
  if (!hasSource(series.source)) throw new Error('请填写' + label + '可定位的行情来源名称或原文链接。')
  const start = positivePrice(series.start, label + '起点收盘值')
  const end = positivePrice(series.end, label + '终点收盘值')
  const pct = ((end - start) / start) * 100
  if (!Number.isFinite(pct)) throw new Error(label + '起止数值的变化超出了可计算范围。')
  return { ticker: series.ticker.trim().normalize('NFKC').toUpperCase(), basis: series.basis, currency, pct }
}

// Both observations must use the trading dates confirmed for this common window.
export function compareMarketWindow(observation, { cutoff = null, today = latestResearchDate() } = {}) {
  const currentDate = validDate(today instanceof Date ? latestResearchDate(today) : today, '今天')
  const startDate = validDate(observation?.startDate, '起点')
  const endDate = validDate(observation?.endDate, '终点')
  if (endDate <= startDate) throw new Error('终点交易日必须晚于起点交易日。')
  if (endDate > currentDate) throw new Error('观察终点不能晚于今天。')
  const asOf = observation.archiveAsOf ? validDate(observation.archiveAsOf, '案例复核节点') : endDate
  if (asOf < endDate || asOf > currentDate) throw new Error('案例复核节点须在实际收盘日至今天之间。')
  if (cutoff !== null && validDate(cutoff, '资料截至日') > currentDate) throw new Error('资料截至日不能晚于今天。')
  function publicationDate(value, label) {
    if (value === undefined || value === null) return null
    const date = validDate(value, label)
    if (date < endDate || date > currentDate) throw new Error(label + '须在终点交易日至今天之间。')
    return date
  }
  const common = publicationDate(observation.marketDataAsOf, '共同最晚版本公开日')
  const stockDate = publicationDate(observation.stock?.dataAsOf, '证券行情版本公开日')
  const benchDate = publicationDate(observation.benchmark?.dataAsOf, '基准行情版本公开日')
  if (common && (stockDate || benchDate)) throw new Error('请在共同确认和分别填写版本日期之间选择一种。')
  const marketDataAsOf = common || (stockDate && benchDate ? [stockDate, benchDate].sort()[1] : null)
  const afterCutoff = cutoff !== null && [asOf, common, stockDate, benchDate].some(date => date && date > cutoff)
  let timingStatus = 'unrestricted'
  if (cutoff !== null) {
    if (afterCutoff) timingStatus = 'after-cutoff'
    else timingStatus = marketDataAsOf ? 'within-cutoff' : 'unknown'
  }
  const stock = readSeries(observation.stock, '证券')
  const benchmark = readSeries(observation.benchmark, '基准')
  if (stock.ticker === benchmark.ticker) throw new Error('证券与基准不能使用同一个代码。')

  const limits = []
  if (stock.currency !== benchmark.currency) limits.push('证券与基准币种不同，未统一汇率口径')
  const net = stock.basis === 'net-total-return' || benchmark.basis === 'net-total-return'
  const adjusted = stock.basis === 'vendor-adjusted' || benchmark.basis === 'vendor-adjusted'
  if (net) limits.push('含税后股息再投资序列，双方适用税率及预扣税口径尚未核实')
  if (adjusted) {
    limits.push('供应商复权的公司行动及股息处理与另一序列尚未确认一致')
  } else if (!net && stock.basis !== benchmark.basis) limits.push('价格变化与税前股息再投资总回报口径不同')
  return {
    stockPct: stock.pct, benchmarkPct: benchmark.pct,
    spreadPp: limits.length ? null : stock.pct - benchmark.pct,
    limitation: limits.join('。'), marketDataAsOf, timingStatus, afterCutoff,
  }
}

export function formatMarketMove(value) {
  if (!Number.isFinite(value)) throw new Error('涨跌幅或百分点差须为有限数值。')
  const magnitude = twoDecimals.format(Math.abs(value))
  if (magnitude === '0.00') return magnitude
  return (value < 0 ? '-' : '+') + magnitude
}
