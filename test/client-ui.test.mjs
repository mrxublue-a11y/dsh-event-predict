import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createPanel } from '../src/client/panel/index.js'
import { copyablePrediction, createHistoryStore } from '../src/client/panel/history.js'
import { createResultView } from '../src/client/panel/result-view.js'
import { HISTORY_STORAGE_KEY, PERSPECTIVE_IDS, PERSPECTIVE_TITLES, RESULT_META_KIND } from '../src/shared/contract.js'

const unverified = '未证实，不进入公司排序'

function fixture(id) {
  const company = (ticker, score) => ({
    ticker, score, name: '样例公司' + ticker, direction: score > 0 ? 'bull' : 'bear',
    mechanism: '样例供应变化',
  })
  return {
    kind: RESULT_META_KIND, requestId: id, event: '样例事件 ' + id,
    summary: { overall: '样例摘要 ' + id, horizonDays: 90, confidence: 'medium' },
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id, title: PERSPECTIVE_TITLES[id], narrative: '视角描述 ' + id,
      confidence: id === 'conspiracy' ? 'low' : 'medium',
    })),
    bullish: [{ ...company('A', 100), market: 'HK', watch: '订单变化' }, company('B', 20), company('C', 9)],
    bearish: [company('D', -100), company('E', -20), company('F', -9)],
    lowConfidence: [{ assumption: '样例推测', why: '缺少独立证据', watch: '关注披露', note: unverified }],
    falsifiers: ['样例失效条件'], openQuestions: ['样例待核验问题'], dataGaps: ['样例数据缺口'], disclaimers: ['样例说明'],
  }
}

function createElement(type, props, ...children) {
  if (typeof type === 'function') return type({ ...props, children })
  return { type, props: props ?? {}, children: children.flat(Infinity) }
}

function findAll(node, predicate) {
  if (!node || typeof node !== 'object') return []
  return [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => findAll(child, predicate))]
}

function byAttribute(node, key, value) {
  const matches = findAll(node, entry => entry.props[key] === value)
  assert.equal(matches.length, 1, '应有且仅有一个 ' + key + '=' + value)
  return matches[0]
}

function content(node) {
  if (node == null || typeof node === 'boolean') return ''
  return typeof node === 'object' ? node.children.map(content).join('') : String(node)
}

test('在扫描和正式报告展示生效日、公开日和 SEC 来源，假设、历史日界及旧记录各自保留', async () => {
  const source = JSON.parse(readFileSync(new URL('../data/governance-disclosures.json', import.meta.url), 'utf8'))
  const { ticker, person, disclosures } = source.officers.find(row => row.ticker === 'NVDA')
  const rows = disclosures.map(row => ({ ticker, person, ...row }))
  const question = '假设黄仁勋未来再次辞职，这对英伟达有什么影响？'
  const render = await mountPanel({ getSnapshot: () => ({ phase: 'running', event: question, requestId: 'live',
    governanceDisclosures: rows }), subscribe: () => () => {}, send() {} })
  function check(tree) {
    const visible = byAttribute(tree, 'data-governance-disclosures', '')
    assert.match(content(visible), /已公开的人事披露.*黄仁勋 · 辞任.*生效 2026年11月11日 · 披露 2026年11月12日.*黄仁勋 · 复任.*生效 2026年11月22日 · 披露 2026年11月23日/u)
    assert.match(content(visible), /若题设假设再次变动/u)
    assert.deepEqual(findAll(visible, n => n.type === 'a').map(n => n.props.href), rows.map(row => row.url))
    return visible
  }
  check(render())
  const result = { ...fixture('officer'), event: question, governanceDisclosures: rows }
  const view = createResultView({ createElement })
  check(view({ result }))
  result.event = '资料截至日：2026-11-22\n' + question
  result.researchCutoff = '2026-11-22'
  assert.doesNotMatch(content(byAttribute(view({ result }), 'data-governance-disclosures', '')), /黄仁勋 · 复任/u)
  result.governanceDisclosures = [{ ...rows[0], effectiveDate: '2026-12-01', detail: '样例：董事会公告一项未来生效的职务变更。' }]
  assert.match(content(byAttribute(view({ result }), 'data-governance-disclosures', '')), /预定生效 2026年12月1日/u)
  delete result.governanceDisclosures
  assert.equal(findAll(view({ result }), n => n.props['data-governance-disclosures'] === '').length, 0)
})

function memoryStorage() {
  const data = new Map()
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  }
}

test('旧归档里缓存的当时可用标记须重算，未经确认的修订行情不会随原预测导出', () => {
  const storage = memoryStorage()
  const store = createHistoryStore(storage)
  const result = { ...fixture('revision-aware'), event: '资料截至日：2025-12-05\n复核历史日线。' }
  const saved = store.add({ fullResult: result })
  const note = {
    origin: 'manual', startDate: '2025-12-04', endDate: '2025-12-05',
    stock: { ticker: '300308.SZ', name: '中际旭创', start: 535.5, end: 537.05, basis: 'price', currency: 'CNY', source: '2026年3月修订的历史日线' },
    benchmark: { ticker: '000300.SH', name: '沪深300', start: 4546.57, end: 4584.54, basis: 'price', currency: 'CNY', source: '沪深300原始收盘记录' },
  }
  storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([{ ...saved, marketObservations: [{
    ...note, id: 'pre-031', recordedAt: '2026-05-10T12:00:00Z', comparison: { timingStatus: 'within-cutoff', afterCutoff: false },
  }] }]))
  const legacy = store.get(saved.id)
  assert.equal(legacy.marketObservations[0].comparison.timingStatus, 'unknown')
  const revised = { ...note, marketDataAsOf: '2026-03-10' }
  assert.throws(() => store.appendObservation(result, saved.id, revised), /事后行情/)
  const updated = store.appendObservation(result, saved.id, revised, { allowUnverified: true })
  assert.deepEqual(updated.marketObservations.map(row => row.comparison.timingStatus), ['unknown', 'after-cutoff'])
  assert.deepEqual(copyablePrediction(result, updated.marketObservations), result)
  const explicit = copyablePrediction(result, updated.marketObservations, { allowUnverified: true })
  assert.equal(explicit.marketObservations[1].comparison.marketDataAsOf, '2026-03-10')
  assert.deepEqual(explicit.prediction, result)
})

test('市场核对随原记录单独保存，重复点击不重复，跨报告、移除和无效输入保持隔离', () => {
  const storage = memoryStorage()
  const store = createHistoryStore(storage)
  const first = fixture('market-a')
  const second = fixture('market-b')
  const rawPrediction = JSON.stringify(first)
  const note = {
    origin: 'manual', title: first.event, startDate: '2025-12-04', endDate: '2025-12-05',
    stock: { name: '中际旭创', ticker: '300308.SZ', start: 535.5, end: 537.05, basis: 'price', currency: 'CNY', source: '东方财富收盘日线 fqt=0' },
    benchmark: { name: '沪深300', ticker: '000300.SH', start: 4546.57, end: 4584.54, basis: 'price', currency: 'CNY', source: '东方财富沪深300价格指数日线' },
  }
  const entry = store.appendObservation(first, null, note)
  store.appendObservation(first, null, note)
  assert.equal(store.list().length, 1)
  const reloaded = createHistoryStore(storage).get(entry.id)
  const [saved] = reloaded.marketObservations
  assert.equal(reloaded.marketObservations.length, 1)
  assert.ok(saved.id && saved.recordedAt)
  assert.equal(saved.comparison.spreadPp.toFixed(2), '-0.55')
  assert.equal(saved.comparison.afterCutoff, false)
  assert.equal(JSON.stringify(reloaded.fullResult), rawPrediction)
  assert.equal(copyablePrediction(first, []).event, first.event)
  assert.deepEqual(copyablePrediction(reloaded.fullResult, reloaded.marketObservations), {
    prediction: first, marketObservations: [saved],
  })
  assert.throws(() => store.appendObservation(second, entry.id, note), /更改或删除/)
  assert.throws(() => store.appendObservation(first, entry.id, { ...note, startDate: '2025-12-06' }), /终点/)
  assert.equal(store.list().length, 1)
  second.event = '资料截至日：2025-12-04\n' + second.event
  assert.throws(() => store.appendObservation(second, null, { ...note, title: second.event }), /事后行情/)
  const other = store.appendObservation(second, null, { ...note, title: second.event }, { allowUnverified: true })
  assert.notEqual(other.id, entry.id)
  assert.equal(other.marketObservations[0].comparison.afterCutoff, true)
  assert.equal(store.removeObservation(entry.id, saved.id), true)
  assert.equal(store.removeObservation(entry.id, saved.id), false)
  assert.equal(store.get(entry.id).marketObservations, undefined)
  assert.equal(store.get(other.id).marketObservations.length, 1)
  store.remove(entry.id)
  assert.throws(() => store.appendObservation(first, entry.id, note), /更改或删除/)
  assert.equal(store.list().length, 1)
})

// Only the panel has state. Keep its hook slots across explicit renders, and
// run changed effects after each render so session notifications reach the UI.
async function mountPanel(session, historyStore = createHistoryStore(), { createStore, strictEffects = false } = {}) {
  const slots = []
  let cursor = 0
  let effects = []
  const React = {
    createElement,
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }]
    },
    useRef(initial) {
      const i = cursor++
      return slots[i] ??= { current: initial }
    },
    useEffect(effect, deps) {
      const i = cursor++
      if (deps && slots[i]?.deps?.length === deps.length && deps.every((dep, j) => Object.is(dep, slots[i].deps[j]))) return
      effects.push(() => {
        slots[i]?.cleanup?.()
        slots[i] = { deps, effect, cleanup: effect() }
      })
    },
  }
  const { EventPredictPanel } = createPanel(React, createStore)
  const render = () => {
    cursor = 0
    effects = []
    const tree = EventPredictPanel({ session, historyStore })
    for (const effect of effects) effect()
    return tree
  }
  render()
  if (strictEffects) {
    const initial = slots.filter(slot => slot?.effect)
    for (const slot of initial) slot.cleanup?.()
    for (const slot of initial) slot.cleanup = slot.effect()
  }
  await new Promise(resolve => setImmediate(resolve))
  return render
}

function replaceGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, value })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous)
    else delete globalThis[name]
  })
}

test('结果显示五个折叠视角、未证实标记、低置信假设与待跟踪事项', () => {
  const result = fixture('views')
  const tree = createResultView({ createElement })({ result })
  assert.ok(content(byAttribute(tree, 'data-summary-card', '')).includes(result.summary.overall))
  const details = findAll(byAttribute(tree, 'data-perspectives', ''), n => n.type === 'details')
  assert.deepEqual(details.map(node => node.props['data-perspective-id']), PERSPECTIVE_IDS)
  for (const view of result.perspectives) {
    const detail = byAttribute(tree, 'data-perspective-id', view.id)
    assert.ok(content(detail).includes(view.title))
    assert.ok(content(detail).includes(view.narrative))
  }
  const conspiracy = byAttribute(tree, 'data-perspective-id', 'conspiracy')
  assert.ok(content(findAll(conspiracy, node => node.type === 'summary')[0]).includes(unverified))
  const low = content(byAttribute(tree, 'data-low-confidence', ''))
  for (const field of Object.values(result.lowConfidence[0])) assert.ok(low.includes(field), field)
  for (const [key, texts] of [
    ['data-falsifiers', result.falsifiers], ['data-open-questions', result.openQuestions],
    ['data-data-gaps', result.dataGaps], ['data-disclaimers', result.disclaimers],
  ]) assert.ok(content(byAttribute(tree, key, '')).includes(texts[0]))
})

test('首要核验卡列出拟查材料与时点，旧报告仅按原问题、原反证回显', () => {
  const result = fixture('plan')
  const renderCard = () => content(byAttribute(createResultView({ createElement })({ result }), 'data-priority', ''))
  const old = renderCard()
  assert.ok(old.includes(result.openQuestions[0]) && old.includes(result.falsifiers[0]))
  assert.ok(old.includes('未单列拟查来源与核验时点'))
  result.verificationPlan = { question: '灾区是否覆盖基地？', source: '地方通报名单和公司基地清单', timing: '首份通报发布当日', overturn: '双方清单无交集则推翻利空判断。' }
  const card = renderCard()
  for (const part of Object.values(result.verificationPlan)) assert.ok(card.includes(part))
  assert.ok(!card.includes('未单列'))
  delete result.verificationPlan
  result.openQuestions = []
  result.falsifiers = []
  assert.ok(renderCard().includes('未列出核验问题或推翻条件'))
  assert.ok(!renderCard().includes(result.dataGaps[0]))
})

test('当前和历史报告都省去两项事后复盘，同时保留已存附件和报告复制', async t => {
  const copied = []
  replaceGlobal(t, 'navigator', { clipboard: { async writeText(text) { copied.push(JSON.parse(text)) } } })
  const result = { ...fixture('without-followup'), event: '资料截至日：2024-01-01\n测试经营资料', researchCutoff: '2024-01-01' }
  const store = createHistoryStore(memoryStorage())
  const saved = store.appendReview(result, null, {
    kind:'followup', date:'2024-04-01', fact:'原公告显示该基地仍正常出栏。', source:'交易所月报第2页', verdict:'weakens',
  })
  const market = store.appendObservation(result, saved.id, {
    origin:'manual', startDate:'2023-12-28', endDate:'2023-12-29', marketDataAsOf:'2023-12-29',
    stock:{ name:'样例股票', ticker:'A', start:10, end:11, basis:'price', currency:'CNY', source:'样例日线' },
    benchmark:{ name:'样例基准', ticker:'B', start:100, end:102, basis:'price', currency:'CNY', source:'样例指数日线' },
  })
  const render = await mountPanel({ getSnapshot: () => ({ phase:'success', result }), subscribe: () => () => {} }, store)
  function assertReport(tree) {
    const report = byAttribute(tree, 'data-event-result-view', '')
    assert.ok(content(report).includes('公司影响') && content(report).includes('五个视角'))
    for (const removed of ['经营事实复核','核对市场表现','跟踪复核','已到期未复核']) assert.ok(!content(tree).includes(removed))
    assert.equal(findAll(report, node => node.props['data-review-view'] !== undefined || node.props.className === 'ep-market-view').length, 0)
  }
  assertReport(render())
  byAttribute(render(), 'data-action', 'open-history').props.onClick()
  assertReport(render())
  await byAttribute(render(), 'data-action', 'copy-result').props.onClick()
  assert.deepEqual(copied, [result])
  const reopened = store.get(saved.id)
  assert.deepEqual(reopened.reviews, saved.reviews)
  assert.deepEqual(reopened.marketObservations, market.marketObservations)
})

test('表格对乱序输入按分数排为利好降序、利空升序，空字段显示 —', () => {
  const result = fixture('rank')
  result.bullish.reverse()
  result.bearish.reverse()
  const tree = createResultView({ createElement })({ result })
  const rows = side => findAll(byAttribute(tree, 'data-table', side), node => node.props['data-company-row'] !== undefined)
  const scoreCell = row => findAll(row, n => n.type === 'td').at(-1)
  const scores = side => rows(side).map(row => Number(content(findAll(scoreCell(row), n => n.type === 'span').at(-1))))
  assert.deepEqual(scores('bullish'), [100, 20, 9], '利好分数必须数值降序')
  assert.deepEqual(scores('bearish'), [-100, -20, -9], '利空分数必须数值升序')
  assert.deepEqual(rows('bullish').map(row => content(findAll(scoreCell(row), n => n.type === 'strong')[0])), ['强', '弱', '弱'])
  const cells = ticker => findAll(byAttribute(tree, 'data-company-row', ticker), n => n.type === 'td').map(content)
  assert.deepEqual(cells('A').slice(0, 5), ['A', '样例公司A', 'HK', '样例供应变化', '订单变化'])
  assert.deepEqual(cells('B').slice(2, 5), ['—', '样例供应变化', '—'])
  assert.deepEqual(result.bullish.map(row => row.score), [9, 20, 100], '显示排序应保留原始快照')
})

test('摘要提示首要核验，公司依据支持来源链接并兼容无依据的旧记录', () => {
  const result = fixture('evidence')
  result.summary.confidenceRationale = '总量方向仍以公开披露的经营敞口为前提。'
  const [first] = result.bullish
  first.confidence = 'low'
  first.evidence = [
    { date: '2026-08-01', detail: '样例公告摘记', source: 'https://example.org/disclosure', scope:'business' },
    { date: '2026-08-02', detail: '安全文本', source: 'javascript:void(0)' },
    { date: '2026-08-02', detail: '原有混合出处', source: '样例年报 https://example.org/disclosure.pdf 第 12 页' },
    { date: '2026-08-02', detail: '原文与定位分开', source: '样例年报', url: 'https://example.org/issuer.pdf', locator: '经营情况，第 9 节' },
  ]
  const tree = createResultView({ createElement })({ result })
  assert.ok(content(byAttribute(tree, 'data-priority', '')).includes(result.openQuestions[0]))
  assert.ok(content(byAttribute(tree, 'data-summary-card', '')).includes('市场定价未评估'))
  assert.ok(content(byAttribute(tree, 'data-summary-card', '')).includes(result.summary.confidenceRationale))
  const company = byAttribute(tree, 'data-company-row', 'A')
  assert.ok(content(company).includes('证据支持度 · 低'))
  assert.ok(content(company).includes('2026-08-01'))
  assert.ok(content(company).includes('样例公告摘记'))
  assert.ok(content(company).includes('业务关联'))
  assert.ok(content(company).includes('范围未标注'))
  const anchors = findAll(company, n => n.type === 'a')
  assert.deepEqual(anchors.map(link => link.props.href), ['https://example.org/disclosure', 'https://example.org/disclosure.pdf', 'https://example.org/issuer.pdf'])
  assert.ok(anchors.every(link => content(link) === '打开原文'))
  assert.ok(content(company).includes('定位 · 第 12 页'))
  assert.ok(content(company).includes('经营情况，第 9 节'))
  assert.ok(content(company).includes('出处待定位'))
  assert.ok(content(byAttribute(tree, 'data-company-row', 'B')).includes('待核验 · 未附公司依据'))
})

test('情景高分不能将条件观察排在附公司敞口依据的判断前面', () => {
  const result = fixture('scope')
  const [large, backed, pending] = result.bullish
  const citation = { date: '2026-08-01', source: '样例公告', locator: '业务分部，第 12 页', detail: '情景涉及的业务订单比重。', scope: 'exposure' }
  Object.assign(large, { confidence: 'low', evidence: [citation] })
  Object.assign(backed, { confidence: 'medium', evidence: [citation] })
  Object.assign(pending, { confidence: 'low', needsVerify: true, verifyReason: '列名待核对', evidence: [{ ...citation, scope: 'business' }] })
  const tree = createResultView({ createElement })({ result })
  const section = byAttribute(tree, 'data-table', 'bullish')
  const groups = findAll(section, node => node.props.className === 'ep-company-group')
  assert.deepEqual(groups.map(group => group.props['aria-label']), ['已列公司敞口依据', '条件观察'])
  const tickers = group => findAll(group, node => node.props['data-company-row']).map(node => node.props['data-company-row'])
  assert.deepEqual(tickers(groups[0]), ['B'])
  assert.deepEqual(tickers(groups[1]), ['A', 'C'])
  assert.ok(content(groups[0]).includes('公司敞口'))
  assert.ok(content(groups[1]).includes('+100'))
  assert.ok(!content(groups[0]).includes('已验证'))
  assert.deepEqual(result.bullish.map(row => row.ticker), ['A', 'B', 'C'])
})

test('历史读写、删查、50 条上限和损坏 JSON 恢复', () => {
  const storage = memoryStorage()
  assert.equal(HISTORY_STORAGE_KEY, 'event-predict.history.v1')
  storage.setItem(HISTORY_STORAGE_KEY, '{broken')
  const history = createHistoryStore(storage)
  assert.deepEqual(history.list(), [])
  const first = history.add({ fullResult: fixture('first') })
  const next = createHistoryStore(storage)
  assert.deepEqual(next.get(first.id).fullResult, fixture('first'))
  assert.equal(next.get(first.id).bullishCount, 3)
  assert.deepEqual(next.get(first.id).perspectiveTitles, Object.values(PERSPECTIVE_TITLES))
  for (let i = 0; i < 50; i++) next.add({ event: '事件' + i })
  const items = next.list()
  assert.equal(items.length, 50)
  assert.equal(items[0].event, '事件49')
  assert.equal(next.get(first.id), null)
  next.remove(items[0].id)
  assert.equal(history.get(items[0].id), null)
  assert.equal(history.list().length, 49)
  storage.setItem('unrelated', '保留')
  history.clear()
  assert.deepEqual(next.list(), [])
  assert.equal(storage.getItem('unrelated'), '保留')
})

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('异步初读按最新回执更新列表，保留选中报告和未提交的事件原文', async () => {
  const real = createHistoryStore(memoryStorage())
  const record = real.add({ fullResult: fixture('async-one') })
  const stale = real.add({ fullResult: fixture('earlier') })
  const reads = []
  let notify
  const db = {
    list() { const operation = deferred(); reads.push(operation); return operation.promise },
    subscribe(fn) { notify = fn; return () => {} },
  }
  const render = await mountPanel(undefined, db)
  assert.ok(content(render()).includes('正在读取本机历史'))
  const draft = '切换历史时仍未提交的事件'
  byAttribute(render(), 'id', 'event-predict-input').props.onChange({ target:{ value:draft } })
  const refresh = notify()
  reads[1].resolve([record]); await refresh
  byAttribute(render(), 'data-action', 'open-history').props.onClick()
  reads[0].resolve([stale]); await Promise.resolve()
  assert.equal(findAll(render(), node => node.props['data-history-id'] === stale.id).length, 0)
  assert.ok(content(byAttribute(render(), 'data-event-result-view', '')).includes(record.fullResult.summary.overall))
  const gone = notify()
  reads[2].resolve([]); await gone
  assert.ok(content(render()).includes('这份历史已在其他窗口移除'))
  byAttribute(render(), 'data-action', 'back-live').props.onClick()
  assert.equal(byAttribute(render(), 'id', 'event-predict-input').props.value, draft)
})

test('严格模式清理旧连接后使用独立的新连接读写，保存原报告只走一次写事务', async () => {
  const recordStore = createHistoryStore(memoryStorage())
  const connections = []
  const result = fixture('strict')
  const factory = () => {
    const state = { closed: false, writes: 0, reads: 0 }
    connections.push(state)
    return {
      async list() { state.reads++; if (state.closed) throw Error('连接已关闭'); return recordStore.list() },
      async add(input) { state.writes++; assert.equal(state.closed, false); return recordStore.add(input) },
      close() { state.closed = true },
    }
  }
  const render = await mountPanel({ getSnapshot: () => ({ phase: 'success', result }), subscribe: () => () => {} }, null,
    { createStore: factory, strictEffects: true })
  assert.equal(connections.length, 2)
  assert.ok(connections[0].closed && !connections[1].closed)
  const save = byAttribute(render(), 'data-action', 'save-history')
  await Promise.all([save.props.onClick(), save.props.onClick()])
  assert.equal(connections[1].writes, 1)
  assert.equal(connections[1].reads, 2, '初读与成功后刷新各一次，保存前不另读')
  assert.equal(recordStore.list().length, 1)
})

test('移除历史回看与公开检索开关展示，默认静默开启公开报道核验并校验字数与清空', async t => {
  replaceGlobal(t, 'localStorage', memoryStorage())
  const sent = []
  const render = await mountPanel({
    getSnapshot: () => ({ phase: 'idle', available: true }), subscribe: () => () => {},
    send: async (text, options) => { sent.push({ text, options }); return true }, reset: () => true,
  })
  const tree = render()
  assert.equal(findAll(tree, n => n.props['data-replay-options'] !== undefined || n.props.id === 'event-predict-cutoff').length, 0)
  assert.equal(findAll(tree, n => n.type === 'input' && n.props.type === 'checkbox').length, 0)
  assert.ok(!content(tree).includes('历史回看'))
  assert.ok(!content(tree).includes('核验公开报道'))

  const get = id => byAttribute(render(), 'id', id)
  const draft = text => get('event-predict-input').props.onChange({ target: { value: text } })
  const start = () => byAttribute(render(), 'data-action', 'start-prediction')
  draft('2026年11月市场事件测试。')
  await start().props.onClick()
  assert.deepEqual(sent.splice(0), [{ text: '2026年11月市场事件测试。', options: { verifyPublic: true, multiAgent: true } }])
  draft('资料截至日：2024-02-31\n无效日期')
  assert.equal(start().props.disabled, true)
  draft('文'.repeat(4000))
  assert.equal(start().props.disabled, false)
  draft('文'.repeat(4001))
  assert.equal(start().props.disabled, true)
  assert.ok(content(get('event-predict-input-error')).includes('4000'))
  byAttribute(render(), 'data-action', 'clear-result').props.onClick()
  assert.equal(get('event-predict-input').props.value, '')
  assert.equal(content(get('event-predict-limit')), '0 / 4000')
})

test('历史结果区分已确认截止日、旧记录的手填日期、缺回执与普通事件', () => {
  const view = createResultView({ createElement })
  const result = fixture('cutoff')
  assert.equal(findAll(view({ result }), n => n.props['data-cutoff-note'] === '').length, 0)
  result.event = '资料截至日：2024-07-01\n假设调运受阻。'
  result.bullish[0].evidence = [{ source: '样例半年报', date: '2025-04-01', detail: '旧记录的晚披露材料' }]
  const note = () => content(byAttribute(view({ result }), 'data-cutoff-note', ''))
  assert.ok(note().includes('旧记录未保存日期筛选回执'))
  assert.ok(note().includes('晚于截至日'))
  result.researchCutoff = '2024-07-02'
  assert.ok(note().includes('回执与原文不同'))
  result.researchCutoff = '2024-07-01'
  result.bullish[0].evidence = []
  assert.ok(note().includes('当前快照重建'))
  assert.ok(note().includes('资料按截至日筛选'))
  result.reportedAt = '2026-10-20T03:30:00Z'
  const dates = findAll(view({ result }), n => n.type === 'time').map(el => el.props.dateTime)
  assert.ok(dates.includes('2024-07-01') && dates.includes(result.reportedAt))
  result.event = '资料截至日：未知'
  assert.ok(note().includes('不明确'))
})

test('面板从实时结果打开历史，只显示一次详情，复制按钮取各自的完整结果', async t => {
  const storage = memoryStorage()
  replaceGlobal(t, 'localStorage', storage)
  const writes = []
  const clipboard = { async writeText(text) { writes.push(JSON.parse(text)) } }
  replaceGlobal(t, 'navigator', { clipboard })
  const saved = fixture('saved')
  const live = fixture('live')
  const history = createHistoryStore(storage)
  const record = history.add({ fullResult: saved })
  const snapshot = { phase: 'success', available: true, result: live }
  const render = await mountPanel({ getSnapshot: () => snapshot, subscribe: () => () => {}, send() {} })
  const click = (tree, action) => byAttribute(tree, 'data-action', action).props.onClick()
  const currentResult = (tree, expected) => {
    const view = byAttribute(tree, 'data-event-result-view', '')
    assert.ok(content(view).includes(expected.summary.overall))
  }

  let tree = render()
  currentResult(tree, live)
  await click(tree, 'copy-result')
  assert.deepEqual(writes.at(-1), live)
  await click(tree, 'copy-history')
  assert.deepEqual(writes.at(-1), saved)
  await click(tree, 'open-history')
  tree = render()
  currentResult(tree, saved)
  assert.ok(!content(tree).includes(live.summary.overall))
  await click(tree, 'copy-result')
  assert.deepEqual(writes, [live, saved, saved])
  clipboard.writeText = async () => { throw Error('模拟剪贴板访问失败') }
  await click(tree, 'copy-result')
  tree = render()
  const manual = findAll(tree, n => n.type === 'textarea' && n.props.readOnly)
  assert.equal(manual.length, 1)
  assert.deepEqual(JSON.parse(manual[0].props.value), saved)
  await click(tree, 'back-live')
  tree = render()
  currentResult(tree, live)
  await click(tree, 'delete-history')
  assert.equal(history.get(record.id), null)
  await click(render(), 'save-history')
  assert.deepEqual(history.list().map(item => item.fullResult), [live])
})

test('示例填入事件，预测中可取消，面板跟随会话的八种状态', async t => {
  replaceGlobal(t, 'localStorage', memoryStorage())
  let snapshot = { available: true, phase: 'idle' }
  let listener
  let sent
  function update(phase, fields) {
    snapshot = { ...snapshot, phase, ...fields }
    listener()
  }
  const render = await mountPanel({
    getSnapshot: () => snapshot,
    subscribe(fn) { listener = fn; return () => { listener = null } },
    async send(event) { sent = event; update('creating'); return true },
    cancel() { update('canceled') },
    reset() { update('idle'); return true },
  })
  let tree = render()
  const action = name => byAttribute(tree, 'data-action', name)
  const input = () => findAll(tree, n => n.type === 'textarea')[0]
  assert.equal(action('start-prediction').props.disabled, true)
  const examples = findAll(tree, n => n.type === 'button' && n.props['data-example'])
  assert.equal(examples.length, 5)
  const exampleTexts = new Set()
  for (const example of examples) {
    example.props.onClick()
    tree = render()
    assert.ok(input().props.value.trim())
    exampleTexts.add(input().props.value)
    assert.equal(action('start-prediction').props.disabled, false)
  }
  assert.equal(exampleTexts.size, 5)
  input().props.onChange({ target: { value: '  自拟事件  ' } })
  tree = render()
  await action('start-prediction').props.onClick()
  assert.equal(sent, '自拟事件')
  for (const phase of ['creating', 'opening', 'sending', 'queued', 'running']) {
    update(phase)
    tree = render()
    assert.ok(content(byAttribute(tree, 'data-phase', phase)).trim())
    assert.equal(action('start-prediction').props.disabled, true)
    assert.equal(action('clear-result').props.disabled, true)
    assert.ok(action('cancel-prediction'))
  }
  for (const phase of ['queued', 'running']) {
    update(phase, { progress: '已扫描 6 个环节，25 家候选公司。' })
    tree = render()
    assert.ok(content(byAttribute(tree, 'data-phase', phase)).startsWith(snapshot.progress))
  }
  action('cancel-prediction').props.onClick()
  tree = render()
  assert.ok(content(byAttribute(tree, 'data-phase', 'canceled')).includes('取消'))
  update('error', { error: '结果仍未通过校验。' })
  const errorText = content(byAttribute(render(), 'data-phase', 'error'))
  assert.ok(errorText.includes('这次分析没有完成') && errorText.includes('技术详情') && errorText.includes(snapshot.error))
  update('success', { error: '' })
  tree = render()
  assert.equal(content(byAttribute(tree, 'data-phase', 'success')), '预测已完成。')
  action('clear-result').props.onClick()
  tree = render()
  assert.equal(input().props.value, '')
  assert.equal(action('start-prediction').props.disabled, true)
})

test('视角展示已取得原文和论证边界，旧报告保留叙事并注明缺少结构', () => {
  const result = fixture('reasoning-display')
  result.perspectives[1].reasoning = {
    supportMode: 'documented', basis: '这只表明已有屠宰生产线。', mechanism: '能否替代跨省销售取决于剩余产能和运输半径。',
    sourceRef: 'https://example.org/filing.pdf', quote: '屠宰生猪1,723.4万头', countercase: '若无法运输至屠宰厂则局部消化受限。',
  }
  const rendered = createResultView({ createElement })({ result })
  const current = byAttribute(rendered, 'data-perspective-id', 'industry')
  for (const section of ['已有资料', '已读事实与边界', '传导路径', '如何推翻或区分', '屠宰生猪1,723.4万头']) assert.ok(content(current).includes(section))
  assert.equal(findAll(current, node => node.type === 'a')[0].props.href, 'https://example.org/filing.pdf')
  const prior = byAttribute(rendered, 'data-perspective-id', 'politics')
  assert.ok(content(prior).includes(result.perspectives[0].narrative))
  assert.ok(content(prior).includes('旧报告未记录本视角的论证结构'))
})

test('视角分别展示同家公司的理由、图谱环节和反证，旧公司榜保留实际文字', () => {
  const result = fixture('company-reasons')
  const [politics, industry, history, speculation, adversarial] = result.perspectives
  result.bullish[0].perspectives = ['industry', 'history']
  result.industryMap = {industries:[{name:'运输产业链',nodes:[{name:'港口转运',companies:[
    {ticker:'A',name:'样例公司A',role:'candidate'},
  ]}]}]}
  Object.assign(industry,{affectedTickers:['A'],companyImpacts:[{
    ticker:'A', direction:'bull', why:'若临港站有余量，可通过转运承接邻港延误的货物。', watch:'核对新增装卸量和单箱手续费。',
  }]})
  Object.assign(adversarial,{affectedTickers:['A'],companyImpacts:[{
    ticker:'A', direction:'undetermined', why:'若邻港转来的货物占用原有泊位，额外收入可能被既有客户调度损失抵消。', watch:'比较每班新增箱量与同期原有客户取消箱量。',
  }]})
  history.affectedTickers = ['A','B']
  Object.assign(speculation,{companyImpacts:[],companyGap:'缺少可独立核实的行为证据，无法归因到具体公司。'})
  const render = createResultView({createElement})
  // Keep the minimal graph for the view's frozen company labels and use empty totals for the independent graph panel.
  result.industryMap.totals = {industries:0,nodes:0,edges:0,companies:0,memberships:0,candidates:0}
  result.industryMap.missing = []
  const tree = render({result})
  const industryCard = byAttribute(tree,'data-perspective-id',industry.id)
  const industryRow = byAttribute(industryCard,'data-lens-company','A')
  for (const snippet of ['样例公司A','运输产业链 / 港口转运','可能受益',industry.companyImpacts[0].why,industry.companyImpacts[0].watch])
    assert.ok(content(industryRow).includes(snippet))
  const opposing = byAttribute(byAttribute(tree,'data-perspective-id',adversarial.id),'data-lens-company','A')
  assert.ok(content(opposing).includes('方向待定') && content(opposing).includes('原有泊位'))
  const prior = byAttribute(tree,'data-perspective-id',history.id)
  assert.ok(content(byAttribute(prior,'data-lens-company','A')).includes('当时的公司榜判断'))
  assert.ok(content(byAttribute(prior,'data-lens-company','B')).includes('未逐只记录'))
  assert.ok(content(byAttribute(tree,'data-perspective-id',speculation.id)).includes(speculation.companyGap))
  assert.equal(findAll(byAttribute(tree,'data-perspective-id',politics.id),node => node.props['data-lens-company']).length,0)
  const companyRow = byAttribute(tree,'data-company-row','A')
  assert.deepEqual(findAll(companyRow,node => node.type === 'button').map(content),[industry.title])
})

test('报告第二块按公司呈现不同期限的方向、信心和引文', () => {
  const result = fixture('horizons-display')
  const lens = result.perspectives.find(item=>item.id==='industry')
  lens.affectedTickers = ['A']
  const shortTerm = { direction:'bear',confidenceIndex:81,why:'原定近期验收的设备若延期，已排期的收入确认可能推后。',
    watch:'核对验收清单及已确认收入。',confidenceBasis:'项目进度通知覆盖本季度，其他订单可能抵消。',
    citations:[{sourceRef:'https://example.com/issuer/orders',quote:'本季度相关订单验收延后。'}] }
  const longTerm = { direction:'undetermined',confidenceIndex:null,why:'延期项目可以回补，客户也可能对订单减量。该期净方向取决于合同执行。',
    watch:'比较后续订单验收和变更金额。',confidenceBasis:'没有覆盖后续月份的续签或交付条件。',citations:[] }
  lens.companyImpacts = [{ticker:'A',shortTerm,longTerm}]
  const tree = createResultView({createElement})({result})
  const second = byAttribute(tree,'data-perspectives','')
  assert.equal(tree.children[1],second)
  const card = byAttribute(second,'data-perspective-id','industry')
  assert.equal(card.props.open,true)
  const company = byAttribute(card,'data-lens-company','A')
  const short = byAttribute(company,'data-impact-period','shortTerm')
  const long = byAttribute(company,'data-impact-period','longTerm')
  assert.match(content(short), /潜在利空.*证据支持度 81\/100/)
  assert.match(content(long), /方向待定.*证据支持度 待评定/)
  assert.ok(content(short).includes(shortTerm.confidenceBasis) && content(long).includes(longTerm.watch))
  assert.equal(findAll(short,node=>node.type==='a')[0].props.href,shortTerm.citations[0].sourceRef)
})


test('收到草稿时面板只显示复核状态，不提供原报告的保存或复制按钮', async () => {
  const session = {
    getSnapshot: () => ({ phase: 'running', reviewing: true, progress: '草稿已收到，正在复核核心推论。', result: null }),
    subscribe: () => () => {},
  }
  const render = await mountPanel(session, createHistoryStore(memoryStorage()))
  const tree = render()
  assert.equal(content(byAttribute(tree, 'data-phase', 'running')), '草稿已收到，正在复核核心推论。')
  assert.equal(findAll(tree, n => n.props['data-event-result-view'] !== undefined).length, 0)
  for (const action of ['save-history', 'copy-result']) assert.equal(findAll(tree, n => n.props['data-action'] === action).length, 0)
})

test('正式研究未通过时，只有来自当次题设的合同毛利可单独查看', async () => {
  const event = '假设宁德时代与外部客户签订了一份新增电池销售合同，不挤占其他订单。如在未来90天内按期交付、客户验收并满足收入确认条件，不含税收入为300万元，新增营业成本为200万元。集团同期其他业务、费用和税项均未知。请判断这笔合同对毛利和集团净利润的影响，并说明如何核验。'
  const session = {
    getSnapshot: () => ({ phase: 'error', errorKind: 'EP_REVIEW_UNRESOLVED', error: '公司推论尚未通过复核。', event, result: null }),
    subscribe: () => () => {},
  }
  const render = await mountPanel(session, createHistoryStore(memoryStorage()))
  const tree = render()
  const calc = content(byAttribute(tree, 'data-given-calculation', ''))
  assert.match(calc, /100\s*万元/u)
  assert.ok(calc.includes('不含税收入为300万元') && calc.includes('新增营业成本为200万元'))
  assert.ok(calc.includes('剔除误计成本会提高毛利') && calc.includes('内部凭据未公开时，保留核验缺口'))
  assert.equal(findAll(tree, n => n.props['data-event-result-view'] !== undefined).length, 0)
  for (const action of ['save-history', 'copy-result']) assert.equal(findAll(tree, n => n.props['data-action'] === action).length, 0)
})

test('独立题设核算随当前输入立即更新，五视角只在用户提交后启动', async t => {
  const copied = []
  replaceGlobal(t, 'navigator', { clipboard: { writeText: async value => copied.push(value) } })
  const sent = []
  const session = {
    getSnapshot: () => ({ phase: 'idle' }), subscribe: () => () => {},
    send: async value => { sent.push(value); return true },
  }
  const render = await mountPanel(session, createHistoryStore(memoryStorage()))
  const contractQuestion = '假设一家设备服务商签订一份维护服务合同。如按期履约并完成验收且满足收入确认条件，不含税收入为80万元，对应营业成本为55万元。集团同期其他业务、费用和税项均未知。请判断合同毛利及集团净利润的影响，并说明如何核验。'
  byAttribute(render(), 'id', 'event-predict-input').props.onChange({ target: { value: contractQuestion } })
  let tree = render()
  const card = () => byAttribute(tree, 'aria-label', '按当前输入即时核算')
  assert.match(content(card()), /25\s*万元/u)
  assert.ok(content(card()).includes('集团同期净利润的增减和金额均未知'))
  assert.equal(byAttribute(tree, 'data-action', 'start-prediction').children[0], '继续五视角研究')
  assert.deepEqual(sent, [])
  const original = byAttribute(tree, 'id', 'event-predict-input').props.value
  await byAttribute(tree, 'data-action', 'copy-calculation').props.onClick()
  assert.equal(copied.length, 1)
  assert.ok(copied[0].includes(original) && copied[0].includes('25 万元') && copied[0].includes('内部凭据未公开'))
  assert.ok(!copied[0].includes('requestId'))
  const expanded = original + '请分析股价变化。'
  byAttribute(tree, 'id', 'event-predict-input').props.onChange({ target: { value: expanded } })
  tree = render()
  assert.match(content(card()), /25\s*万元/u)
  await byAttribute(tree, 'data-action', 'start-prediction').props.onClick()
  assert.deepEqual(sent, [expanded])
  for (const key of ['save-history', 'copy-result']) assert.equal(findAll(tree, x => x.props['data-action'] === key).length, 0)
  byAttribute(tree, 'id', 'event-predict-input').props.onChange({ target: { value: original.replace('不含税收入', '含税收入') } })
  tree = render()
  assert.equal(findAll(tree, n => n.props['data-given-calculation'] !== undefined).length, 0)
  assert.equal(byAttribute(tree, 'data-action', 'start-prediction').children[0], '开始预测')
})

test('输入变化会撤回旧测算的手动复制文本及迟到的剪贴板反馈', async t => {
  let rejectWrite
  replaceGlobal(t, 'navigator', { clipboard: { writeText: () => new Promise((_, reject) => { rejectWrite = reject }) } })
  const render = await mountPanel({ getSnapshot: () => ({}), subscribe: () => () => {} }, createHistoryStore(memoryStorage()))
  const contractQuestion = '假设一家设备服务商签订一份维护服务合同。如按期履约并完成验收且满足收入确认条件，不含税收入为80万元，对应营业成本为55万元。'
  const setInput = value => byAttribute(render(), 'id', 'event-predict-input').props.onChange({ target: { value } })
  setInput(contractQuestion)
  const oldCopy = byAttribute(render(), 'data-action', 'copy-calculation').props.onClick()
  const otherExample = () => byAttribute(render(), 'data-example', 'bis-cloud').props.onClick()
  otherExample()
  rejectWrite(Error('拒绝剪贴板'))
  await oldCopy
  assert.equal(findAll(render(), node => node.type === 'textarea').length, 1)
  setInput(contractQuestion)
  const refused = byAttribute(render(), 'data-action', 'copy-calculation').props.onClick()
  rejectWrite(Error('拒绝剪贴板'))
  await refused
  assert.equal(findAll(render(), node => node.type === 'textarea').length, 2)
  otherExample()
  assert.equal(findAll(render(), node => node.type === 'textarea').length, 1)
})

test('评级依据随本份摘要显示，旧报告的资料缺口保持原义', () => {
  const result = fixture('rating')
  const view = createResultView({ createElement })
  const rating = () => byAttribute(view({ result }), 'data-confidence-explanation', '')
  assert.match(content(rating()), /整体证据支持度中/)
  assert.match(content(rating()), /原报告未单列评级理由/)
  assert.ok(content(rating()).includes('报告列出的缺口　' + result.dataGaps[0]))
  result.summary.confidence = 'high'
  result.summary.confidenceRationale = '高仅适用于题设成立时的已披露计费基数和单项费用。'
  assert.match(content(rating()), /整体证据支持度高/)
  assert.ok(content(rating()).includes(result.summary.confidenceRationale))
  assert.ok(!content(rating()).includes(result.dataGaps[0]))
})

test('评级旁只并列点名公司的真实披露，保留原来的经营等级', () => {
  const result = fixture('rating-sources')
  result.summary.confidence = 'low'
  const source = { kind:'issuer-disclosure', document:'半年度报告', url:'https://example.org/report.pdf', page:11, locator:'本期对外服务累计二十项。' }
  const row = {ticker:'123456.SZ', name:'题中公司', role:'candidate', matchKind:'entity', source}
  const mkGraph = companies => ({version:1, totals:{industries:1, nodes:1, companies:companies.length, candidates:1, memberships:companies.length, edges:0}, industries:[{id:'service', name:'服务业', nodeCount:1, edgeCount:0, edges:[], nodes:[{id:'maintenance', name:'维护服务', companyCount:companies.length, companies}]}]})
  const renderRating = graph => byAttribute(createResultView({createElement})({result: {...result,industryMap:graph}}), 'data-confidence-explanation','')
  const graph=mkGraph([row, {...row, ticker:'234567.SZ', matchKind:'node'}, {...row, role:'also-mapped'}])
  const rating = renderRating(graph)
  assert.match(content(rating), /整体证据支持度低/u)
  const refs=byAttribute(rating,'data-rating-sources','')
  assert.equal(findAll(refs,n=>n.type==='a').length,1)
  assert.equal(findAll(refs,n=>n.type==='a')[0].props.href,source.url)
  assert.ok(content(refs).includes(source.locator))
  assert.equal(findAll(renderRating(mkGraph([{...row, source:{...source,kind:'classification'}}])),n=>n.props['data-rating-sources']==='').length,0)
})

test('即使正式榜单为空，报告也在公司影响区汇总跨视角个股深度研判并直接展开五视角传导步骤', () => {
  const result = fixture('synthesis-display')
  result.bullish = []
  result.bearish = []
  result.industryMap = {
    industries: [{ name: '半导体', nodes: [{ name: '前道设备', companies: [{ ticker: '688012.SH', name: '中微公司', role: 'candidate' }] }] }],
    totals: { industries: 0, nodes: 0, edges: 0, companies: 0, memberships: 0, candidates: 0 },
    missing: [],
  }
  const [politics, industry] = result.perspectives
  Object.assign(politics, {
    mechanisms: ['规则收紧导致审批周期延长', '客户重启备份供应链认证'],
    reasoning: { supportMode: 'conditional', basis: '题设假定许可收紧。', mechanism: '政策决定交付边界。', countercase: '若保留豁免通道则影响有限。' },
    affectedTickers: ['688012.SH'],
    companyImpacts: [{
      ticker: '688012.SH',
      shortTerm: { direction: 'bull', confidenceIndex: 48, why: '若本土晶圆厂加快验证国产刻蚀工具，短期送样与测试节奏提速。', confidenceBasis: '基于行业定位条件分析。', watch: '关注验证机台台数。', citations: [{ sourceRef: 'https://example.org/filing', quote: '公司主营刻蚀设备。' }] },
      longTerm: { direction: 'bull', confidenceIndex: 35, why: '若替代验证通过并在扩产周期转为量产订单，中长期市占率有望提升。', confidenceBasis: '基于替代逻辑推演。', watch: '跟踪重复订单比例。', citations: [] },
    }],
  })
  Object.assign(industry, {
    mechanisms: ['下游验收周期传导至收入确认'],
    reasoning: { supportMode: 'conditional', basis: '晶圆厂扩产节奏决定设备采购。', mechanism: '供需与交付协同影响毛利。', countercase: '若下游整体削减资本开支则需求走弱。' },
    affectedTickers: ['688012.SH'],
    companyImpacts: [{
      ticker: '688012.SH',
      shortTerm: { direction: 'undetermined', confidenceIndex: null, why: '如果客户同步推进国产验证但整线配套设备缺货，短期整线扩产可能递延验收。', confidenceBasis: '正反力量并存。', watch: '对比晶圆厂招标与验收进度。', citations: [] },
      longTerm: null,
    }],
  })
  const tree = createResultView({ createElement })({ result })
  const perspectives = byAttribute(tree, 'data-perspectives', '')
  const perspectiveDetails = findAll(perspectives, n => n.type === 'details' && n.props['data-perspective-id'])
  assert.deepEqual(perspectiveDetails.map(n => n.props['data-perspective-id']), PERSPECTIVE_IDS)
  assert.equal(findAll(perspectives, n => n.type === 'details' && n.props.className === 'ep-steps').length, 0)
  assert.equal(byAttribute(perspectives, 'data-perspective-id', 'politics').props.open, true)
  assert.equal(byAttribute(perspectives, 'data-perspective-id', 'industry').props.open, true)
  assert.ok(content(byAttribute(perspectives, 'data-perspective-id', 'politics')).includes('规则收紧导致审批周期延长'))

  const synthesis = byAttribute(tree, 'data-company-synthesis', '')
  const stockCard = byAttribute(synthesis, 'data-synthesis-company', '688012.SH')
  const cardText = content(stockCard)
  assert.ok(cardText.includes('中微公司') && cardText.includes('688012.SH') && cardText.includes('半导体 / 前道设备'))
  assert.ok(cardText.includes('短期 · 潜在利好') && cardText.includes('中长期 · 潜在利好'))
  assert.ok(cardText.includes(politics.companyImpacts[0].shortTerm.why))
  assert.ok(cardText.includes(industry.companyImpacts[0].shortTerm.why))
})
