import assert from 'node:assert/strict'
import test from 'node:test'
import { compareMarketWindow, formatMarketMove } from '../src/client/panel/market-returns.js'

const today = '2025-12-06'

function observation() {
  return {
    startDate: '2025-12-04',
    endDate: '2025-12-05',
    stock: { ticker: '300308.SZ', name: '中际旭创', start: '535.50', end: '537.05', basis: 'price',
      currency: 'CNY', source: '本地历史回放 prices.json，300308.SZ 日收盘' },
    benchmark: { ticker: '000300.SH', name: '沪深300价格指数', start: 4546.57, end: 4584.54, basis: 'price',
      currency: 'CNY', source: '本地历史回放 prices.json，000300.SH 日收盘' },
  }
}

test('股票上涨仍可跑输；用原始变化计算百分点差，再各自舍入', () => {
  const move = compareMarketWindow(observation(), { today })
  assert.equal(formatMarketMove(move.stockPct), '+0.29')
  assert.equal(formatMarketMove(move.benchmarkPct), '+0.84')
  assert.equal(formatMarketMove(move.spreadPp), '-0.55')
  assert.ok(Math.abs(move.spreadPp + 0.5456859448782936) < 1e-11)
  assert.equal(move.limitation, '')
  assert.equal(move.afterCutoff, false)
  const close = observation()
  Object.assign(close.stock, { start: 100, end: 100.006 })
  Object.assign(close.benchmark, { start: 100, end: 100.004 })
  const tiny = compareMarketWindow(close, { today })
  assert.equal(formatMarketMove(tiny.stockPct), '+0.01')
  assert.equal(formatMarketMove(tiny.benchmarkPct), '0.00')
  assert.ok(tiny.spreadPp > 0 && tiny.spreadPp < 0.005)
  assert.equal(formatMarketMove(tiny.spreadPp), '0.00')
})

test('证券下跌也能跑赢；允许币种及含息口径相同的总回报', () => {
  const obs = observation()
  Object.assign(obs.stock, { start: 100, end: 98, basis: 'total-return' })
  Object.assign(obs.benchmark, { start: 100, end: 95, basis: 'total-return' })
  const move = compareMarketWindow(obs, { today })
  assert.equal(formatMarketMove(move.stockPct), '-2.00')
  assert.equal(formatMarketMove(move.benchmarkPct), '-5.00')
  assert.equal(formatMarketMove(move.spreadPp), '+3.00')
})

test('混合含息口径、跨币种和未经核对的供应商复权仅并列两项变化', () => {
  for (const [stockBasis, benchBasis, currency, reason] of [
    ['price', 'total-return', 'CNY', /税前股息/],
    ['total-return', 'net-total-return', 'CNY', /税率/],
    ['net-total-return', 'net-total-return', 'CNY', /预扣税/],
    ['price', 'price', 'USD', /币种/],
    ['vendor-adjusted', 'price', 'CNY', /复权/],
    ['vendor-adjusted', 'vendor-adjusted', 'CNY', /复权/],
  ]) {
    const obs = observation()
    obs.stock.basis = stockBasis
    Object.assign(obs.benchmark, { basis: benchBasis, currency })
    const result = compareMarketWindow(obs, { today })
    assert.equal(result.spreadPp, null)
    assert.match(result.limitation, reason)
    assert.equal(formatMarketMove(result.stockPct), '+0.29')
    assert.equal(formatMarketMove(result.benchmarkPct), '+0.84')
  }
})

test('截至日当天可用；其后窗口属于后续复核；未来窗口或无效日期报错', () => {
  const obs = observation()
  assert.equal(compareMarketWindow(obs, { today, cutoff: obs.endDate }).afterCutoff, false)
  assert.equal(compareMarketWindow(obs, { today, cutoff: '2025-12-04' }).afterCutoff, true)
  assert.equal(compareMarketWindow(obs, { today, cutoff: '2024-07-01' }).afterCutoff, true)
  const laterReview = { ...obs, archiveAsOf: '2025-12-06' }
  assert.equal(compareMarketWindow(laterReview, { today, cutoff: '2025-12-05' }).afterCutoff, true)
  assert.equal(compareMarketWindow(laterReview, { today, cutoff: '2025-12-06' }).afterCutoff, false)
  assert.throws(() => compareMarketWindow({ ...obs, archiveAsOf: '2025-12-07' }, { today }), /案例复核节点/)
  for (const [key, value] of [['startDate',''], ['endDate','2025-02-29'], ['endDate','2025-12-04'],
    ['endDate','2025-12-03'], ['endDate','2025-12-07']]) {
    assert.throws(() => compareMarketWindow({ ...obs, [key]: value }, { today }), /起点|终点/)
  }
  assert.throws(() => compareMarketWindow(obs, { today, cutoff: '待核验' }), /截至日/)
})

test('拒绝无法定位或识别的序列与无效四价；两端均须有来源', () => {
  for (const field of ['stock','benchmark']) {
    for (const key of ['start','end']) {
      for (const value of ['', 0, -1, NaN, Infinity, '不详', true, null, '0x10']) {
        const original = observation()
        original[field][key] = value
        assert.throws(() => compareMarketWindow(original, { today }), /收盘值/)
      }
    }
    for (const [key, value, expected] of [['ticker','',/代码/], ['name','',/名称/], ['currency','',/币种/],
      ['currency','XXX',/币种/], ['source','公开资料',/来源/], ['source','https://',/来源/],
      ['basis','unknown',/口径/]]) {
      const obs = observation()
      obs[field][key] = value
      assert.throws(() => compareMarketWindow(obs, { today }), expected)
    }
  }
  const obs = observation()
  obs.benchmark.ticker = ' 300308.sz '
  assert.throws(() => compareMarketWindow(obs, { today }), /同一个代码/)
})

test('只用所选收盘版本的真实公开日期确认历史可见性，案例节点不能替代它', () => {
  const item = observation()
  const ctx = { today: '2026-03-11', cutoff: '2025-12-05' }
  const timing = x => compareMarketWindow(x, ctx)
  assert.equal(timing(item).timingStatus, 'unknown')
  assert.equal(timing({ ...item, archiveAsOf: item.endDate }).timingStatus, 'unknown')
  assert.equal(timing({ ...item, archiveAsOf: '2025-12-06' }).timingStatus, 'after-cutoff')
  assert.equal(timing({ ...item, marketDataAsOf: item.endDate }).timingStatus, 'within-cutoff')
  const revised = { ...item, stock: { ...item.stock, dataAsOf: '2026-03-10' }, benchmark: { ...item.benchmark, dataAsOf: item.endDate } }
  const result = timing(revised)
  assert.equal(result.timingStatus, 'after-cutoff')
  assert.equal(result.afterCutoff, true)
  assert.equal(result.marketDataAsOf, '2026-03-10')
  assert.equal(timing({ ...item, stock: revised.stock }).timingStatus, 'after-cutoff')
  assert.equal(timing({ ...item, benchmark: revised.benchmark }).timingStatus, 'unknown')
  for (const invalid of ['2025-12-04', '2026-03-12', '2026-02-30', '']) {
    assert.throws(() => timing({ ...item, marketDataAsOf: invalid }), /版本公开日/)
  }
  assert.throws(() => timing({ ...revised, marketDataAsOf: item.endDate }), /选择一种/)
  assert.equal(compareMarketWindow(item, { today }).timingStatus, 'unrestricted')
})

test('小数显示省略舍入零的符号，保留有效正负变化', () => {
  for (const amount of [0, -0, 0.004, -0.004]) assert.equal(formatMarketMove(amount), '0.00')
  assert.equal(formatMarketMove(0.005), '+0.01')
  assert.equal(formatMarketMove(-0.005), '-0.01')
  assert.throws(() => formatMarketMove(null), /有限数值/)
})
