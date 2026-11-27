import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { archivedSeries, buildMarketCases, stableAdjustment } from '../scripts/build-market-cases.mjs'
import { marketCases } from '../src/client/panel/market-cases.js'

const precedents = JSON.parse(readFileSync(new URL('../data/event-precedents.json', import.meta.url), 'utf8'))
const eastmoneyIds = ['gemini3', 'crucial', 'h200']
const find = (id, ticker, label) => marketCases.find(c => c.caseId === id && c.stock.ticker === ticker && c.label === label)

test('compiled export identifies each real event, security, actual window and both original quote requests', () => {
  const keys = new Set()
  assert.deepEqual([...new Set(marketCases.map(c => c.caseId))], precedents.map(c => c.id))
  assert.equal(marketCases.length, 26)
  for (const c of marketCases) {
    const event = precedents.find(p => p.id === c.caseId)
    const window = event.windows.find(w => w.label === c.label)
    const security = event.securities.find(s => s.ticker === c.stock.ticker)
    const index = event.securities.find(s => s.ticker === c.benchmark.ticker)
    const key = [c.caseId, c.stock.ticker, c.endDate].join('/')
    assert.ok(!keys.has(key))
    keys.add(key)
    assert.deepEqual([c.eventSource, c.eventDate, c.startDate, c.endDate, c.periodEnd, c.archiveAsOf],
      [event.source.url, event.date, security.anchor.date, window.closes[security.ticker].date, window.periodEnd, window.published])
    assert.ok(c.eventDate <= c.startDate && c.startDate < c.endDate && c.endDate <= c.periodEnd)
    assert.ok(Number.isInteger(c.tradingDays) && c.tradingDays > 1)
    assert.equal(c.stock.currency, 'CNY')
    assert.equal(c.benchmark.basis, 'price')
    assert.equal(c.benchmark.currency, c.stock.currency)
    if (eastmoneyIds.includes(c.caseId)) {
      assert.equal(c.stock.dataAsOf, '2026-11-17')
      assert.equal(c.benchmark.dataAsOf, '2026-11-17')
    } else {
      assert.equal(c.stock.dataAsOf, undefined)
      assert.equal(c.benchmark.dataAsOf, undefined)
    }
    assert.equal(c.benchmark.source, index.source.url)
    assert.deepEqual([c.benchmark.start, c.benchmark.end], [index.anchor.close, window.closes[index.ticker].close])
    if (c.stock.basis === 'price') {
      const rawUrl = new URL(security.source.url)
      rawUrl.searchParams.set('fqt', '0')
      assert.equal(c.stock.source, rawUrl.href)
      assert.equal(c.adjustmentSource, security.source.url)
    } else {
      assert.equal(c.stock.basis, 'vendor-adjusted')
      assert.equal(c.stock.source, security.source.url)
      assert.deepEqual([c.stock.start, c.stock.end], [security.anchor.close, window.closes[security.ticker].close])
    }
  }
})

test('H200 January anchor has 58 aligned observations; the longer window contains a share distribution', () => {
  const short = find('h200', '688256.SH', '90天后')
  assert.deepEqual([short.startDate, short.endDate, short.tradingDays], ['2026-01-15', '2026-04-15', 58])
  assert.deepEqual([short.stock.start, short.stock.end, short.stock.basis], [1415, 1274, 'price'])
  assert.deepEqual([short.benchmark.start, short.benchmark.end], [4751.43, 4685.25])
  const spread = (short.stock.end / short.stock.start - short.benchmark.end / short.benchmark.start) * 100
  assert.ok(Math.abs(spread - (-8.5718204723623133)) < 1e-10)
  const long = find('h200', '688256.SH', '180天后')
  assert.deepEqual([long.startDate, long.endDate, long.stock.basis, long.stock.end],
    ['2026-01-15', '2026-07-14', 'vendor-adjusted', 2103.89])
  const holiday = find('gemini3', '300308.SZ', '90天后')
  assert.deepEqual([holiday.endDate, holiday.periodEnd, holiday.archiveAsOf], ['2026-02-13', '2026-02-17', '2026-02-17'])
  const delayed = find('storage-pilot-2023', '300274.SZ', '前三季度')
  assert.deepEqual([delayed.endDate, delayed.periodEnd, delayed.archiveAsOf], ['2023-09-28', '2023-09-30', '2023-10-31'])
})

test('the other four cases preserve Tencent hfqday / CSI 300 day endpoints and same-calendar counts', () => {
  const tencent = marketCases.filter(c => !eastmoneyIds.includes(c.caseId))
  assert.deepEqual(tencent.map(c => [c.caseId, c.tradingDays]), [
    ['byd-sales-2023', 58], ['byd-sales-2023', 117], ['storage-dispatch-2024', 51], ['storage-dispatch-2024', 115],
    ['byd-sales-2022', 59], ['byd-sales-2022', 118], ['storage-pilot-2023', 72], ['storage-pilot-2023', 132],
  ])
  for (const c of tencent) {
    assert.deepEqual([c.stock.basis, c.benchmark.basis], ['vendor-adjusted', 'price'])
    assert.match(c.stock.source, /^https:\/\/web\.ifzq\.gtimg\.cn\/.*hfq$/)
    assert.match(c.benchmark.source, /param=sh000300,day,.*,$/)
  }
})

test('a historical cash offset alone permits raw prices; a temporary adjustment change inside the window disqualifies them', () => {
  const raw = [[20, 21, 22, 19], [30, 31, 32, 29], [22, 21, 23, 18]].map(prices => ({ prices }))
  const hfq = raw.map(({ prices }) => ({ prices: prices.map(v => 2 * v + 3) }))
  assert.ok(stableAdjustment(raw, hfq))
  hfq[1].prices = hfq[1].prices.map(v => v + 0.1)
  assert.equal(stableAdjustment(raw, hfq), false)
  assert.equal(stableAdjustment([{ prices: [1, 1, 1, 1] }], [{ prices: [1, 1, 1, 1] }]), false)
})

test('future, incomplete and misaligned windows cannot be published', () => {
  const archived = precedents.find(c => c.id === 'storage-pilot-2023')
  const event = { ...archived, windows: [archived.windows[0]] }
  const get = (s, raw) => raw ? null : { source: s.source.url, basis: s.ticker === '000300.SH' ? 'price' : 'vendor-adjusted',
    rows: [s.anchor, { date: '2023-07-03', close: s.anchor.close }, event.windows[0].closes[s.ticker]]
      .map(p => ({ day: p.date, close: p.close })) }
  const never = () => assert.fail('future data read')
  assert.deepEqual(buildMarketCases([event], never, '2023-06-15'), [])
  assert.deepEqual(buildMarketCases([event], never, '2023-09-29'), [])
  assert.deepEqual(buildMarketCases([event], never, '2023-10-01'), [])
  assert.equal(buildMarketCases([event], get, '2023-10-31').length, 1)
  const missing = (s, raw) => {
    const series = get(s, raw)
    if (s.ticker !== '000300.SH' && series) series.rows.splice(1, 1)
    return series
  }
  assert.throws(() => buildMarketCases([event], missing, '2024-01-01'), /交易日不完整/)
  const changedQuote = structuredClone(event)
  changedQuote.windows[0].closes['300274.SZ'].close = 1
  assert.throws(() => buildMarketCases([changedQuote], get, '2024-01-01'))
})

test('bundled per-provider history reconstructs all 26 observations and contains only dated quotes', () => {
  const archive = JSON.parse(gunzipSync(readFileSync(new URL('../data/market-quote-sources.json.gz', import.meta.url))))
  assert.deepEqual(archive.columns, ['date', 'open', 'close', 'high', 'low'])
  assert.equal(archive.series.length, 25)
  assert.equal(archive.series.filter(r => r.provider === 'Eastmoney').length, 19)
  assert.equal(archive.series.filter(r => r.provider === 'Tencent').length, 6)
  assert.equal(new Set(archive.series.map(r => r.responseSha256)).size, 25)
  for (const record of archive.series) {
    assert.ok(Object.keys(record).every(k => ['provider', 'ticker', 'name', 'source', 'basis', 'seriesPath',
      'fields', 'responseSha256', 'retrievedAt', 'rows'].includes(k)))
    assert.ok(record.rows.every(row => row.length === 5 && row.every(v => typeof v === 'string')))
  }
  const result = buildMarketCases(precedents, archivedSeries(archive), '2026-07-15')
  assert.deepEqual(result, marketCases)
  assert.equal(result.filter(r => r.stock.basis === 'price').length, 10)
})

test('standalone distribution rebuilds the byte-identical client export without reading outside the package', t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'event-predict-market-cases-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of ['package.json', 'data/event-precedents.json', 'data/market-quote-sources.json.gz',
    'scripts/build-market-cases.mjs']) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    copyFileSync(new URL('../' + file, import.meta.url), join(root, file))
  }
  const panel = join(root, 'src/client/panel')
  mkdirSync(panel, { recursive: true })
  execFileSync(process.execPath, ['--experimental-permission', '--allow-fs-read=' + root,
    '--allow-fs-write=' + panel, 'scripts/build-market-cases.mjs'], { cwd: root, env: { NODE_NO_WARNINGS: '1' } })
  assert.deepEqual(readFileSync(join(panel, 'market-cases.js')),
    readFileSync(new URL('../src/client/panel/market-cases.js', import.meta.url)))
})
