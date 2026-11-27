import assert from 'node:assert/strict'
import test from 'node:test'
import { createHistoryStore, copyablePrediction } from '../src/client/panel/history.js'
import { reviewWindow } from '../src/client/panel/review.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, RESULT_META_KIND } from '../src/shared/contract.js'

function report(id, extra = {}) {
  return {
    kind: RESULT_META_KIND, requestId: id, event: '演示经营判断 ' + id,
    summary: { overall: '样例经营摘要', horizonDays: 30, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({ id, title: PERSPECTIVE_TITLES[id], narrative: '样例视角', confidence: 'low' })),
    bullish: [], bearish: [], lowConfidence: [], falsifiers: ['示例反证'], openQuestions: ['示例问题'],
    dataGaps: ['示例缺口'], disclaimers: ['测试数据'], ...extra,
  }
}

function example(limit = 50, instant = '2024-05-01T10:00:00Z') {
  const map = new Map()
  const storage = { getItem: key => map.get(key) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }
  return { map, storage, store: createHistoryStore(storage, 'reports', limit, () => Date.parse(instant), () => 'id') }
}

const fact = { date: '2024-04-30', fact: '样例企业披露本季度销量下降。', source: '样例企业第一季度经营简报', verdict: 'weakens' }
const market = {
  origin: 'manual', startDate: '2024-04-01', endDate: '2024-04-09',
  stock: { ticker: '000001.SZ', name: '样例证券', start: 10, end: 11, basis: 'price', currency: 'CNY', source: '样例证券日线收盘记录' },
  benchmark: { ticker: '000300.SH', name: '样例指数', start: 20, end: 25, basis: 'price', currency: 'CNY', source: '样例指数收盘记录' },
}

test('普通报告按宿主回执时间优先，日历起点在保存时冻结，老记录可使用实际保存时间', () => {
  const previous = process.env.TZ
  try {
    process.env.TZ = 'Asia/Shanghai'
    const { store } = example()
    const item = store.add({ fullResult: report('late-save', { reportedAt: '2024-02-28T18:30:00.000Z' }) })
    const expected = { startDate: '2024-02-29', dueDate: '2024-03-30', anchor: 'reported' }
    assert.deepEqual(reviewWindow(item, { today: '2024-03-29' }), { ...expected, status: 'open' })
    process.env.TZ = 'America/Los_Angeles'
    assert.deepEqual(reviewWindow(store.get(item.id), { today: '2024-03-30' }), { ...expected, status: 'due' })
    assert.equal(reviewWindow({ fullResult: report('old'), createdAt: '2024-03-01T20:00:00Z' }).anchor, 'saved')
    assert.equal(reviewWindow({ fullResult: report('broken'), createdAt: '2024-02-31' }).anchor, 'unknown')
    assert.equal(reviewWindow({ fullResult: report('unsaved') }).status, 'unknown')
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})

test('历史窗口以确认的资料日计算，未确认或冲突的旧回放不能结算', () => {
  const result = report('replay', { event: '资料截至日：2024-01-31\n假设事件', researchCutoff: '2024-01-31' })
  const rec = { fullResult: result, createdAt: '2024-05-01T09:00:00Z' }
  assert.deepEqual(reviewWindow(rec, { today: '2024-03-01' }), { startDate: '2024-01-31', dueDate: '2024-03-01', anchor: 'cutoff', status: 'due' })
  for (const researchCutoff of [undefined, '2024-01-30']) {
    const { store } = example()
    const old = { ...result, researchCutoff }
    assert.equal(reviewWindow({ ...rec, fullResult: old }).status, 'unknown')
    assert.throws(() => store.appendReview(old, null, { ...fact, kind: 'maturity' }), /到期/)
    assert.equal(store.appendReview(old, null, fact).reviews.length, 1)
  }
})

test('跨时区时保留此前已录入的事实，即使当前当地日期早一天', () => {
  const previous = process.env.TZ
  try {
    process.env.TZ = 'Asia/Shanghai'
    const { store, map } = example(3, '2024-05-01T18:00:00Z')
    const saved = store.appendReview(report('travel'), null, { ...fact, date: '2024-05-02' })
    process.env.TZ = 'America/Los_Angeles'
    store.add({ fullResult: report('another') })
    assert.equal(store.get(saved.id).reviews, undefined)
    assert.deepEqual(JSON.parse(map.get('reports')).find(item => item.id === saved.id).reviews, saved.reviews)
    process.env.TZ = 'Asia/Shanghai'
    assert.deepEqual(store.get(saved.id).reviews, saved.reviews)
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})

test('真实披露、到期标记、更正链和行情附件独立于冻结的预测', () => {
  const { store } = example()
  const result = report('r', { reportedAt: '2024-04-01T08:00:00Z' })
  const original = JSON.stringify(result)
  const marketEntry = store.appendObservation(result, null, market)
  const { id } = marketEntry
  assert.throws(() => store.appendReview(result, id, { ...fact, kind: 'maturity' }), /公开日不得早于/)
  const saved = store.appendReview(result, id, fact)
  assert.equal(saved.reviews[0].kind, 'followup')
  const maturity = { ...fact, kind: 'maturity', date: '2024-05-01', observedThrough: '2024-05-01', verdict: 'weakens' }
  let updated = store.appendReview(result, id, maturity)
  assert.equal(reviewWindow(updated, { today: fact.date }).status, 'open')
  assert.equal(reviewWindow(updated, { today: maturity.date }).status, 'reviewed')
  assert.equal(store.appendReview(result, id, { ...maturity, fact: ' ' + fact.fact }).reviews.length, 2)
  const correction = { ...fact, fact: '公告更正了销量，仍需观察。', correctsId: updated.reviews[1].id }
  updated = store.appendReview(result, id, correction)
  assert.equal(updated.reviews[1].verdict, 'weakens')
  assert.equal(reviewWindow(updated, { today: maturity.date }).status, 'due')
  assert.equal(store.appendReview(result, id, correction).reviews.length, 3)
  assert.throws(() => store.appendReview(result, id, { ...correction, fact: '不同更正' }), /已被更正/)
  assert.throws(() => store.appendReview(report('other'), id, fact), /更改或删除/)
  assert.deepEqual(store.get(id).marketObservations, marketEntry.marketObservations)
  assert.equal(JSON.stringify(store.get(id).fullResult), original)
  assert.ok(!Object.hasOwn(copyablePrediction(result, updated.marketObservations), 'reviews'))
})

test('到期材料的实际覆盖日与披露日分别校验，最新的事实不足继续待复核', () => {
  const { store, map } = example(5, '2024-06-15T09:00:00Z')
  const result = report('coverage', { event: '资料截至日：2024-02-01\n模拟事件', researchCutoff: '2024-02-01', summary: {
    overall: '模拟九十天窗口', horizonDays: 90, confidence: 'low',
  } })
  const note = { ...fact, kind: 'maturity', date: '2024-06-01' }
  for (const observedThrough of [undefined, '2024-03-31', '2024-02-30', '2024-06-02']) {
    assert.throws(() => store.appendReview(result, null, { ...note, observedThrough }), /核至日/)
  }
  const observedThrough = '2024-05-01'
  const saved = store.appendReview(result, null, { ...note, observedThrough })
  assert.equal(reviewWindow(saved).status, 'reviewed')
  const insufficient = { ...note, verdict: 'insufficient' }
  const missing = store.appendReview(result, saved.id, insufficient)
  assert.equal(reviewWindow(missing).status, 'due')
  const stillMissing = store.appendReview(result, saved.id, { ...insufficient, observedThrough })
  assert.equal(reviewWindow(stillMissing).status, 'due')
  assert.throws(() => store.appendReview(result, saved.id, { ...insufficient, observedThrough: '2024-06-02' }), /公开日/)
  const fixed = store.appendReview(result, saved.id, { ...note, observedThrough, correctsId: stillMissing.reviews.at(-1).id })
  assert.equal(reviewWindow(fixed).status, 'reviewed')
  const old = { ...saved.reviews[0] }
  delete old.observedThrough
  map.set('reports', JSON.stringify([{ ...saved, reviews: [old] }]))
  assert.deepEqual(store.get(saved.id).reviews, [old])
  assert.equal(reviewWindow(store.get(saved.id)).status, 'due')
})

test('注入回拨时钟时暂隐藏原笔记，其他报告写入后再次走到原日期仍可恢复', () => {
  let clock = Date.parse('2024-05-01T08:00:00Z')
  const { map, storage } = example()
  const store = createHistoryStore(storage, 'reports', 3, () => clock)
  const first = store.appendReview(report('clock'), null, fact)
  clock -= 3 * 86400000
  assert.equal(store.get(first.id).reviews, undefined)
  const second = store.appendObservation(report('new'), null, market)
  store.removeObservation(second.id, second.marketObservations[0].id)
  store.remove(second.id)
  assert.deepEqual(JSON.parse(map.get('reports'))[0].reviews, first.reviews)
  clock += 3 * 86400000
  assert.deepEqual(store.get(first.id).reviews, first.reviews)
})

test('空字段、未来披露、无效日期和损坏的单条记录不会写入其他报告', () => {
  const { map, store } = example()
  const result = report('bad')
  for (const patch of [{ date: '2024-02-30' }, { date: '2024-05-02' }, { date: null }, { source: '  ' }, { fact: '' },
    { verdict: 'positive' }, { correctsId: 'unknown' }, { kind: 'finished' }]) {
    assert.throws(() => store.appendReview(result, null, { ...fact, ...patch }))
    assert.equal(store.list().length, 0)
  }
  const saved = store.appendReview(result, null, fact)
  const first = saved.reviews[0]
  const bad = { ...saved, reviews: [null, { ...first, date: '2099-01-01' }, first, first, { ...first, id: 'invalid', correctsId: 'unrelated' }] }
  map.set('reports', JSON.stringify([bad]))
  assert.deepEqual(store.get(saved.id).reviews, [first])
})

test('达到容量时淘汰最旧的无附件报告，写满时三种入口保留已有资料', () => {
  const { store, map } = example(3)
  const a = store.appendReview(report('a'), null, fact)
  const b = store.add({ fullResult: report('b') })
  const c = store.appendObservation(report('c'), null, market)
  const d = store.add({ fullResult: report('d') })
  assert.deepEqual(store.list().map(item => item.id), [d.id, c.id, a.id])
  assert.equal(store.get(b.id), null)
  store.appendReview(report('d'), d.id, fact)
  const before = map.get('reports')
  for (const save of [() => store.add({ fullResult: report('extra') }),
    () => store.appendObservation(report('extra'), null, market), () => store.appendReview(report('extra'), null, fact)]) {
    assert.throws(save, /历史已满/)
    assert.equal(map.get('reports'), before)
  }
  assert.equal(store.appendReview(report('a'), a.id, { ...fact, fact: '补充公告' }).reviews.length, 2)
})

test('容量为零时所有新增均报错', () => {
  const { store, map } = example(0)
  assert.throws(() => store.add({ fullResult: report('z') }), /容量为零/)
  assert.throws(() => store.appendReview(report('z'), null, fact), /容量为零/)
  assert.throws(() => store.appendObservation(report('z'), null, market), /容量为零/)
  assert.equal(map.size, 0)
})
