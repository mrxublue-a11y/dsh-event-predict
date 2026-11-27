// npm run build:market-cases reads only the bundled historical source archive.
// To refresh it from saved public API responses, also pass --eastmoney-dir <directory>
// (price-fetch-log.json and its 19 responses) and --tencent-dir <directory> (six responses).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { gzipSync, gunzipSync } from 'node:zlib'

const precedents = new URL('../data/event-precedents.json', import.meta.url)
const sourceArchive = new URL('../data/market-quote-sources.json.gz', import.meta.url)
const destination = new URL('../src/client/panel/market-cases.js', import.meta.url)
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const benchmarkTicker = '000300.SH'
const columns = ['date', 'open', 'close', 'high', 'low']
const eastmoneyFields = ['f51', 'f52', 'f53', 'f54', 'f55']

function date(value) {
  const d = new Date(value + 'T00:00:00Z')
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+d) && d.toISOString().slice(0, 10) === value, '无效日期 ' + value)
  return value
}

function bars(rows) {
  let previous = ''
  return rows.map(([day, open, close, high, low]) => {
    date(day)
    assert.ok(day > previous && ![0, 6].includes(new Date(day).getUTCDay()), '交易日乱序、重复或落在周末 ' + day)
    previous = day
    const prices = [open, close, high, low].map(Number)
    assert.ok(prices.every(n => Number.isFinite(n) && n > 0) &&
      prices[2] >= Math.max(...prices) && prices[3] <= Math.min(...prices), '日线缺失或 OHLC 无效 ' + day)
    return { day, close: prices[1], prices }
  })
}

function readResponse(file) {
  const bytes = readFileSync(file)
  return { body: JSON.parse(bytes), responseSha256: createHash('sha256').update(bytes).digest('hex') }
}

function eastmoneyRecord(entry, directory, retrievedAt) {
  const { body, responseSha256 } = readResponse(join(directory, basename(entry.file)))
  const [code, exchange] = entry.ticker.split('.')
  assert.ok(entry.status === 'ok' && body.rc === 0 && body.data?.code === code &&
    String(body.data.market) === (exchange === 'SH' ? '1' : '0') &&
    body.data.name === entry.name && body.data.decimal === 2, '响应与行情请求不符 ' + entry.ticker)
  const rows = body.data.klines.map(s => s.split(',').slice(0, columns.length))
  assert.ok(rows.length === entry.count && rows[0][0] === entry.first && rows.at(-1)[0] === entry.last, '日线与采集清单不符')
  return {
    provider: 'Eastmoney', ticker: entry.ticker, name: body.data.name, source: entry.url,
    basis: entry.adjustment === 0 ? 'price' : 'vendor-adjusted', seriesPath: 'data.klines', fields: eastmoneyFields,
    retrievedAt, responseSha256, rows,
  }
}

// The original Tencent API responses contain hfqday for stocks and day for the price index.
// File labels identify the six locally archived requests. Never treat the present-day qt field as historical data.
const tencentFiles = new Map([
  ['sz002594,day,2024-01-02,2024-07-02,350,hfq', 'byd'],
  ['sz300274,day,2024-04-15,2025-01-24,350,hfq', 'storage'],
  ['sh000300,day,2024-01-02,2025-01-24,350,', 'bench'],
  ['sz002594,day,2023-01-03,2023-12-29,350,hfq', '2023-sz002594'],
  ['sz300274,day,2023-01-03,2023-12-29,350,hfq', '2023-sz300274'],
  ['sh000300,day,2023-01-03,2023-12-29,350,', '2023-sh000300'],
])

function tencentRecord(security, directory) {
  const source = security.source.url
  const url = new URL(source)
  const query = url.searchParams.get('param') || ''
  const label = tencentFiles.get(query)
  const [symbol, , first, last, , adjustment] = query.split(',')
  const [code, exchange] = security.ticker.split('.')
  assert.ok(url.origin + url.pathname === 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get' &&
    label && symbol === exchange.toLowerCase() + code, '未核对的腾讯行情来源 ' + security.ticker)
  const benchmark = security.ticker === benchmarkTicker
  assert.equal(adjustment, benchmark ? '' : 'hfq')
  const { body, responseSha256 } = readResponse(join(directory, 'sl-event-history-' + label + '.json'))
  assert.equal(body.code, 0)
  const quote = body.data[symbol]
  assert.deepEqual(quote.qt[symbol].slice(1, 3), [security.name, code], '响应证券身份不符')
  const key = benchmark ? 'day' : 'hfqday'
  const rows = quote[key].map(row => row.slice(0, columns.length))
  assert.ok(rows[0][0] === first && rows.at(-1)[0] === last, '腾讯归档的交易日范围不符 ' + symbol)
  return { provider: 'Tencent', ticker: security.ticker, name: security.name, source,
    basis: benchmark ? 'price' : 'vendor-adjusted', seriesPath: 'data.' + symbol + '.' + key,
    fields: [0, 1, 2, 3, 4], responseSha256, rows }
}

function collectArchive(events, eastmoneyDir, tencentDir) {
  const log = read(join(eastmoneyDir, 'price-fetch-log.json'))
  const series = log.requests.map(entry => eastmoneyRecord(entry, eastmoneyDir, log.retrievedAt))
  const tencent = new Map()
  for (const event of events) {
    for (const security of event.securities) {
      if (new URL(security.source.url).hostname === 'web.ifzq.gtimg.cn') tencent.set(security.source.url, security)
    }
  }
  for (const security of tencent.values()) series.push(tencentRecord(security, tencentDir))
  return { version: 1, columns, series }
}

function verifyIdentity(record) {
  const url = new URL(record.source)
  const [code, exchange] = record.ticker.split('.')
  assert.ok(/^\d{6}$/.test(code) && ['SH', 'SZ'].includes(exchange) && record.name && /^[0-9a-f]{64}$/.test(record.responseSha256))
  const p = url.searchParams
  if (record.provider === 'Eastmoney') {
    const secid = (exchange === 'SH' ? '1.' : '0.') + code
    assert.ok(url.origin + url.pathname === 'https://push2his.eastmoney.com/api/qt/stock/kline/get' &&
      p.get('secid') === secid && ['0', '2'].includes(p.get('fqt')) && p.get('klt') === '101', '证券或日线请求不符')
    assert.equal(record.basis, p.get('fqt') === '0' ? 'price' : 'vendor-adjusted')
    assert.equal(record.seriesPath, 'data.klines')
    assert.deepEqual(record.fields, eastmoneyFields)
    assert.deepEqual(p.get('fields2').split(',').slice(0, 5), record.fields)
  } else {
    assert.equal(record.provider, 'Tencent')
    const symbol = exchange.toLowerCase() + code
    const benchmark = record.ticker === benchmarkTicker
    const [id, interval, first, last, , adj] = p.get('param').split(',')
    assert.ok(url.origin + url.pathname === 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get' &&
      id === symbol && interval === 'day' && first === record.rows[0][0] && last === record.rows.at(-1)[0] &&
      adj === (benchmark ? '' : 'hfq'), '腾讯证券或日线范围不符')
    assert.equal(record.basis, benchmark ? 'price' : 'vendor-adjusted')
    assert.equal(record.seriesPath, 'data.' + symbol + '.' + (benchmark ? 'day' : 'hfqday'))
    assert.deepEqual(record.fields, [0, 1, 2, 3, 4])
  }
}

export function archivedSeries(archive = JSON.parse(gunzipSync(readFileSync(sourceArchive)))) {
  assert.equal(archive.version, 1)
  assert.deepEqual(archive.columns, columns)
  const byUrl = new Map()
  for (const record of archive.series) {
    verifyIdentity(record)
    assert.ok(!byUrl.has(record.source), '重复行情链接')
    byUrl.set(record.source, { ...record, rows: bars(record.rows) })
  }
  return (security, raw = false) => {
    const url = new URL(security.source.url)
    if (raw) {
      if (url.hostname !== 'push2his.eastmoney.com') return null
      url.searchParams.set('fqt', '0')
    }
    const series = byUrl.get(url.href)
    assert.ok(series && series.ticker === security.ticker && series.name === security.name, '缺少匹配的行情归档 ' + security.ticker)
    return series
  }
}

// With fixed share and cash adjustments, HFQ = a * raw + b. All OHLC values
// must admit ONE such transformation after provider rounding to a cent. A fixed
// HFQ/raw ratio alone would wrongly detect a new action after an old cash dividend.
export function stableAdjustment(raw, adjusted) {
  const quotes = new Map()
  for (const [i, bar] of raw.entries()) {
    for (const [j, price] of bar.prices.entries()) {
      const x = Math.round(price * 100)
      const y = Math.round(adjusted[i].prices[j] * 100)
      if (quotes.has(x) && quotes.get(x) !== y) return false
      quotes.set(x, y)
    }
  }
  const points = [...quotes].sort((a, b) => a[0] - b[0])
  if (points.length < 3) return false
  let minSlope = 0
  let maxSlope = Infinity
  // Eliminate b between every pair's +/- half-cent rounding intervals.
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i]
    for (let j = i + 1; j < points.length; j++) {
      const dx = points[j][0] - x
      const dy = points[j][1] - y
      minSlope = Math.max(minSlope, (dy - 1) / dx)
      maxSlope = Math.min(maxSlope, (dy + 1) / dx)
      if (minSlope >= maxSlope) return false
    }
  }
  return true
}

function alignedWindow(series, calendar) {
  const rows = series.rows.filter(r => r.day >= calendar[0].day && r.day <= calendar.at(-1).day)
  assert.deepEqual(rows.map(r => r.day), calendar.map(r => r.day), '证券和基准在观察窗内的交易日不完整或不一致')
  return rows
}

function quotedEnds(security, endpoint, rows) {
  assert.equal(rows[0].day, security.anchor.date)
  assert.equal(rows[0].close, security.anchor.close)
  assert.equal(rows.at(-1).day, endpoint.date)
  assert.equal(rows.at(-1).close, endpoint.close)
}

function observation(security, series, rows) {
  // The collection log proves the series existed by this date. It cannot prove
  // the vendor had already published the same values at the original close.
  let dataAsOf
  if (series.retrievedAt) {
    const captured = new Date(series.retrievedAt)
    assert.ok(Number.isFinite(+captured), '采集时间无效 ' + security.ticker)
    dataAsOf = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(captured)
    assert.ok(date(dataAsOf) >= rows.at(-1).day, '行情采集日期早于窗口终点 ' + security.ticker)
  }
  return { ticker: security.ticker, name: security.name, start: rows[0].close, end: rows.at(-1).close,
    basis: series.basis, currency: 'CNY', source: series.source, ...(dataAsOf ? { dataAsOf } : {}) }
}

export function buildMarketCases(events, getSeries, asOf) {
  date(asOf)
  const output = []
  for (const event of events) {
    if (date(event.date) > asOf) continue
    assert.equal(event.date, event.source.date)
    const original = new URL(event.source.url)
    assert.ok(original.protocol === 'https:' && original.pathname !== '/', '事件缺可定位原文')
    const index = event.securities.find(s => s.ticker === benchmarkTicker)
    assert.ok(index && date(index.anchor.date) >= event.date, '无有效指数定锚')
    for (const window of event.windows) {
      if (date(window.periodEnd) > asOf || date(window.published) > asOf) continue
      assert.ok(window.published >= window.periodEnd, '观察窗尚未完成')
      const benchmark = getSeries(index)
      const calendar = benchmark.rows.filter(r => r.day >= index.anchor.date && r.day <= window.periodEnd)
      assert.ok(calendar.length >= 2 && calendar[0].day === index.anchor.date, '缺少窗口交易日')
      const startDate = calendar[0].day
      const endDate = calendar.at(-1).day
      assert.ok(Date.parse(window.periodEnd) - Date.parse(endDate) <= 10 * 86400000, '行情距离窗口末日过远')
      quotedEnds(index, window.closes[index.ticker], calendar)
      for (const security of event.securities.filter(s => s !== index)) {
        const adjusted = getSeries(security)
        const rows = alignedWindow(adjusted, calendar)
        quotedEnds(security, window.closes[security.ticker], rows)
        const raw = getSeries(security, true)
        const rawRows = raw && alignedWindow(raw, calendar)
        const useRaw = raw && stableAdjustment(rawRows, rows)
        output.push({
          caseId: event.id, title: event.title, eventDate: event.date, eventSource: event.source.url,
          label: window.label, periodEnd: window.periodEnd, archiveAsOf: window.published,
          startDate, endDate, tradingDays: calendar.length,
          stock: useRaw ? observation(security, raw, rawRows) : observation(security, adjusted, rows),
          benchmark: observation(index, benchmark, calendar),
          ...(useRaw ? { adjustmentSource: adjusted.source } : {}),
        })
      }
    }
  }
  return output
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { 'tencent-dir': { type: 'string' }, 'eastmoney-dir': { type: 'string' } } })
  assert.equal(!!values['tencent-dir'], !!values['eastmoney-dir'], '更新原始行情归档时请同时指定两家供应商的响应目录。')
  const events = read(precedents)
  const archive = values['eastmoney-dir'] ? collectArchive(events, values['eastmoney-dir'], values['tencent-dir']) : undefined
  const rows = buildMarketCases(events, archivedSeries(archive), new Date().toISOString().slice(0, 10))
  const header = '// 从研究行情响应与事件档案离线核对生成。维护入口为 scripts/build-market-cases.mjs。\n'
  if (archive) writeFileSync(sourceArchive, gzipSync(JSON.stringify(archive), { level: 9 }))
  writeFileSync(destination, header + 'export const marketCases = ' + JSON.stringify(rows, null, 2) + '\n')
  console.log('已归档 ' + rows.length + ' 个证券与基准的同窗行情。')
}
