import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Script } from 'node:vm'
import { buildPredictionPrompt, RESULT_META_KIND, RESULT_TOOL, HISTORY_STORAGE_KEY } from '../src/shared/contract.js'
import { readResultMeta } from '../src/client/panel/meta.js'
import { createHistoryStore } from '../src/client/panel/history.js'
import { createResultView } from '../src/client/panel/result-view.js'
import { createPanel } from '../src/client/panel/index.js'
import { createPredictionSession } from '../src/client/panel/session-controller.js'

function fixtureMeta(requestId = 'req_fixture') {
  return {
    kind: RESULT_META_KIND,
    requestId,
    event: '某国宣布对先进半导体设备实施新的出口管制。',
    summary: { overall: '短期扰动上游设备，中长期加速国产替代。', horizonDays: 90, confidence: 'medium' },
    perspectives: ['politics', 'industry', 'history', 'conspiracy', 'adversarial'].map(id => ({
      id,
      title: id + '-标题',
      narrative: id + '-叙事：链路影响待观察。',
      mechanisms: [id + '-机制一'],
      confidence: 'medium',
      affectedTickers: id === 'conspiracy' ? [] : ['AAA'],
    })),
    bullish: [{
      ticker: 'AAA', name: '甲股份有限公司', market: 'CN', industry: '半导体', segment: '设备',
      direction: 'bull', score: 82, mechanism: '海外设备替代加速', watch: '后续订单', perspectives: ['industry'],
    }],
    bearish: [{
      ticker: 'BBB', name: '乙股份有限公司', market: 'HK',
      direction: 'bear', score: -75, mechanism: '上游供给受限拉长交付', watch: '库存与产能利用率',
    }],
    lowConfidence: [{ assumption: '若管制执行力度超预期，可能引发二次扩产', why: '尚无公开证据', watch: '政策细则', note: '未证实，不进入公司排序' }],
    falsifiers: ['若相关管制在 30 天内取消，则本判断失效'],
    openQuestions: ['执行细则与豁免清单尚未公布'],
    dataGaps: ['下游晶圆厂库存数据缺失'],
    disclaimers: ['本面板仅作研究记录，不构成投资建议'],
  }
}

const observable = initial => {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    publish(next) { value = next; for (const fn of listeners) fn() },
  }
}

function sessionFixture({ initialIds = [] } = {}) {
  const listState = { ids: [...initialIds], byId: Object.fromEntries(initialIds.map(id => [id, { id }])), phase: 'ready' }
  const list = observable(listState)
  const events = observable({ entries: [], change: { kind: 'replace', entries: [] } })
  const lifecycle = observable({ sessionId: '', removed: false, running: false })
  let seq = 0
  let prompts = []
  let created = []
  let releases = 0
  let abandoned = 0
  const base = {
    sessionId: '',
    eventSource: events,
    session: {
      getSnapshot: lifecycle.getSnapshot,
      subscribe: lifecycle.subscribe,
      beginSubmission(input) {
        assert.ok(Array.isArray(input.attachments))
        return { requestId: 'rpc-' + (created.length + 1), abandon() { abandoned++ } }
      },
      async prompt(content, mode, signal, requestId) {
        assert.equal(mode, 'queue')
        assert.ok(signal instanceof AbortSignal)
        prompts.push(content)
        return { ok: true, value: { accepted: true } }
      },
    },
  }
  const sessions = {
    list,
    async create({ sessionId }) {
      created.push(sessionId)
      listState.ids = [sessionId, ...listState.ids.filter(id => id !== sessionId)]
      list.publish({ ...listState })
      lifecycle.publish({ sessionId, removed: false, running: false })
      return sessionId
    },
    retain(id, args) {
      assert.equal(args.source, 'event-predict')
      return { ready: Promise.resolve({ ...base, sessionId: id }), release() { releases++ } }
    },
  }
  const emit = (type, data) => {
    const entry = { type: 'event', event: { type, data, seq: ++seq, time: Date.now() } }
    events.publish({ entries: [...events.getSnapshot().entries, entry], change: { kind: 'append', entries: [entry] } })
  }
  return {
    sessions, events, lifecycle, prompts, created, emit,
    stats: () => ({ releases, abandoned }),
    call: (requestId, callId) => emit('tool/call', { name: RESULT_TOOL, arguments: JSON.stringify({ result: { request_id: requestId } }), callId }),
    callTop: (requestId, callId) => emit('tool/call', { name: RESULT_TOOL, arguments: JSON.stringify({ request_id: requestId }), callId }),
    result: (meta, callId) => emit('tool/result', { meta, message: { source: { callId }, isError: false, content: [] } }),
  }
}

// 1. Prompt includes request_id and all five perspective instructions.
const event = '某国宣布出口管制'
const prompt = buildPredictionPrompt(event, 'req_1')
assert.match(prompt, /event_predict_scan/)
assert.match(prompt, /event_predict_result/)
assert.match(prompt, /event_predict_result\(\{ result: \{ \.\.\.完整结果对象 \} \}\)/)
assert.ok(prompt.includes('不要把字段平铺在 result 外层'))
assert.match(prompt, /req_1/)
for (const id of ['politics', 'industry', 'history', 'conspiracy', 'adversarial']) assert.ok(prompt.includes(id), 'prompt 应包含视角 ' + id)
assert.ok(prompt.includes('未证实，不进入公司排序'))
assert.ok(prompt.includes(JSON.stringify({ event })))
console.log('✓ prompt：request_id 与五视角指令')

// 2. Meta reader accepts only the current request's Host meta.
assert.ok(readResultMeta(fixtureMeta('r1'), 'r1'))
assert.equal(readResultMeta(fixtureMeta('r1'), 'r2'), null, 'request 不匹配应拒绝')
assert.equal(readResultMeta({ ...fixtureMeta('r1'), kind: 'other' }, 'r1'), null, '错误 kind 应拒绝')
assert.equal(readResultMeta(null, 'r1'), null)
assert.equal(readResultMeta({ ...fixtureMeta('r1'), perspectives: [] }, 'r1'), null, '缺少五视角应拒绝')
assert.equal(readResultMeta({ ...fixtureMeta('r1'), bullish: [{ ...fixtureMeta('r1').bullish[0], direction: 'bear' }] }, 'r1'), null, '方向错误应拒绝')
console.log('✓ meta：按 request_id 关联、拒绝无效 meta')

// 3. localStorage history store: add/list/get/remove/cap/corruption.
const storage = (() => {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    dump: () => new Map(map),
  }
})()
const store = createHistoryStore(storage, 'ep.hist.test', 3, () => 1000, (() => { let i = 0; return () => 'id-' + ++i })())
assert.deepEqual(store.list(), [])
const a = store.add({ event: 'E1', overall: 'O1', topBull: 'A', topBear: 'B', bullishCount: 1, bearishCount: 1, perspectiveTitles: ['政治'] })
assert.equal(a.id, 'id-1')
assert.match(a.createdAt, /1970-01-01T00:00:01/)
assert.equal(store.get('id-1').event, 'E1')
store.add({ event: 'E2' })
store.add({ event: 'E3' })
store.add({ event: 'E4' })
assert.deepEqual(store.list().map(x => x.event), ['E4', 'E3', 'E2'], '容量上限应丢弃最旧')
store.remove('id-2')
assert.equal(store.get('id-2'), null)
storage.setItem('ep.hist.test', '{bad json')
assert.deepEqual(store.list(), [], '损坏数据应保护为空列表')
storage.removeItem('ep.hist.test')
assert.deepEqual(store.list(), [])
assert.ok(HISTORY_STORAGE_KEY)
console.log('✓ history：localStorage 增删查 / 容量 / 损坏保护')

// 4. Result view renders summary, perspectives, sorted tables, lowConfidence, notes.
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.length === 1 && Array.isArray(children[0]) ? children[0] : children }),
}
const ResultView = createResultView(React)
const tree = ResultView({ result: fixtureMeta('r1') })
const walk = node => Array.isArray(node) ? node.flatMap(walk) : node?.props ? [node, ...walk(node.children)] : []
const find = (key, value) => walk(tree).find(node => node.props[key] === value)
assert.ok(find('data-event-result-view', ''))
assert.ok(find('data-summary-card', ''))
assert.ok(find('data-perspectives', ''))
assert.ok(find('data-perspective-id', 'conspiracy'))
assert.ok(find('data-table', 'bullish'))
assert.ok(find('data-table', 'bearish'))
assert.ok(find('data-company-row', 'AAA'))
assert.ok(find('data-company-row', 'BBB'))
assert.ok(find('data-low-confidence', ''))
assert.equal(find('data-table', 'bullish').children.length >= 1, true)
assert.ok(JSON.stringify(tree).includes('未证实，不进入公司排序'))
assert.ok(JSON.stringify(tree).includes('五视角演绎'))
console.log('✓ render：结果区五视角 / 排序表 / 低置信 / 公司行')

// 4b. History detail renders exactly one ResultView (no duplicate global block).
{
  const historyStorage = (() => {
    const map = new Map()
    return { getItem: key => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), removeItem: key => map.delete(key) }
  })()
  const seeded = { id: 'h1', createdAt: '2024-01-01T00:00:00.000Z', event: '历史事件', overall: '总体判断', topBull: 'A', topBear: 'B', bullishCount: 1, bearishCount: 1, perspectiveTitles: ['政治视角'], fullResult: fixtureMeta('h1') }
  historyStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([seeded]))
  const previousStorage = globalThis.localStorage
  globalThis.localStorage = historyStorage
  try {
    const hookState = []
    let cursor = 0
    const initialEffects = []
    const Hooks = {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.length === 1 && Array.isArray(children[0]) ? children[0] : children }),
      useRef: () => ({ current: null }),
      useState(initial) { const i = cursor++; hookState[i] ??= typeof initial === 'function' ? initial() : initial; return [hookState[i], value => { hookState[i] = typeof value === 'function' ? value(hookState[i]) : value }] },
      useEffect(effect) { initialEffects.push(effect) },
    }
    const { EventPredictPanel } = createPanel(Hooks)
    const sessionMock = {
      getSnapshot: () => ({ available: false, phase: 'idle', sessionId: '', result: null, requestId: '', event: '', error: null, errorKind: null }),
      subscribe: () => () => {},
      send: () => Promise.resolve(false), cancel() {}, reset() {},
    }
    const walkPanel = node => {
      if (Array.isArray(node)) return node.flatMap(walkPanel)
      if (typeof node?.type === 'function') return walkPanel(node.type(node.props))
      return node?.props ? [node, ...walkPanel(node.children)] : []
    }
    const countResults = tree => walkPanel(tree).filter(n => n.props['data-event-result-view'] === '').length
    const historyStore = createHistoryStore(historyStorage)
    EventPredictPanel({ session: sessionMock, historyStore })
    initialEffects.splice(0).forEach(effect => effect())
    await new Promise(resolve => setImmediate(resolve))
    cursor = 0
    const first = EventPredictPanel({ session: sessionMock, historyStore })
    assert.equal(countResults(first), 0, '初始 live 视图不应渲染历史详情结果')
    const open = walkPanel(first).find(n => n.props['data-action'] === 'open-history')
    assert.ok(open, '应存在历史打开按钮')
    open.props.onClick()
    cursor = 0
    const second = EventPredictPanel({ session: sessionMock, historyStore })
    assert.equal(countResults(second), 1, '历史详情只应渲染一次 ResultView')
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousStorage
  }
  console.log('✓ panel：历史详情不重复渲染')
}

// 4c. Running phase shows a long-run hint without a fake progress bar.
{
  const previousStorage = globalThis.localStorage
  globalThis.localStorage = (() => {
    const map = new Map()
    return { getItem: key => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), removeItem: key => map.delete(key) }
  })()
  try {
    const hookState = []
    let cursor = 0
    const Hooks = {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.length === 1 && Array.isArray(children[0]) ? children[0] : children }),
      useRef: () => ({ current: null }),
      useState(initial) { const i = cursor++; hookState[i] ??= typeof initial === 'function' ? initial() : initial; return [hookState[i], value => { hookState[i] = value }] },
      useEffect() {},
    }
    const { EventPredictPanel } = createPanel(Hooks)
    const runningSession = {
      getSnapshot: () => ({ available: true, phase: 'running', sessionId: 's', result: null, requestId: 'r', event: 'e', error: null, errorKind: null }),
      subscribe: () => () => {},
    }
    const tree = EventPredictPanel({ session: runningSession })
    const walkPanel = node => {
      if (Array.isArray(node)) return node.flatMap(walkPanel)
      if (typeof node?.type === 'function') return walkPanel(node.type(node.props))
      return node?.props ? [node, ...walkPanel(node.children)] : []
    }
    assert.ok(walkPanel(tree).some(n => n.props.key === 'long-run'), '运行中应显示深度分析提示')
    assert.ok(JSON.stringify(tree).includes('深度分析可能需要数分钟，面板会等待结果。'))
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousStorage
  }
  console.log('✓ panel：运行中长时等待提示')
}

// 5. Session controller sends the prompt, correlates callId/requestId, rejects invalid meta.
let seq = 0
const f = sessionFixture()
const controller = createPredictionSession(f.sessions, {
  makeId: () => 'req_' + (++seq),
  setTimer: () => 1,
  clearTimer: () => {},
  timeoutMs: 10000,
})
assert.equal(controller.getSnapshot().available, true)
assert.equal(await controller.send(' ' + fixtureMeta('req_1').event + ' '), true)
assert.equal(controller.getSnapshot().phase, 'queued')
assert.equal(controller.getSnapshot().requestId, 'req_1')
assert.match(f.prompts[0][0].text, /req_1/)
assert.match(f.prompts[0][0].text, /politics/)
assert.ok(f.created[0].startsWith('session-event-predict-'))
f.callTop('req_1', 'top-only')
assert.equal(controller.getSnapshot().phase, 'queued', '顶层 request_id 不应关联')
f.call('req_1', 'call_1')
assert.equal(controller.getSnapshot().phase, 'running')
f.result(fixtureMeta('req_1'), 'call_1')
assert.equal(controller.getSnapshot().phase, 'success')
assert.equal(controller.getSnapshot().result.event, fixtureMeta('req_1').event)
assert.equal(f.stats().releases, 1)
controller.dispose()
console.log('✓ session：专用会话 / queue prompt / request_id 与 callId 关联')

const f2 = sessionFixture()
let seq2 = 0
const c2 = createPredictionSession(f2.sessions, { makeId: () => 'req_' + (++seq2), setTimer: () => 1, clearTimer: () => {}, timeoutMs: 10000 })
await c2.send(fixtureMeta('req_1').event)
f2.call('req_1', 'call_1')
f2.call('foreign', 'foreign-call')
f2.result(fixtureMeta('req_1'), 'foreign-call')
assert.equal(c2.getSnapshot().result, null, '错误 callId 的结果不能落地')
f2.result(fixtureMeta('req_1'), 'call_1')
assert.equal(c2.getSnapshot().phase, 'success')
c2.dispose()
console.log('✓ session：错误 callId 拒绝')

const f3 = sessionFixture()
let seq3 = 0
const c3 = createPredictionSession(f3.sessions, { makeId: () => 'req_' + (++seq3), setTimer: () => 1, clearTimer: () => {}, timeoutMs: 10000 })
await c3.send('事件C')
f3.call('req_1', 'call_1')
f3.result({ ...fixtureMeta('req_1'), kind: 'wrong' }, 'call_1')
assert.equal(c3.getSnapshot().phase, 'error')
assert.equal(c3.getSnapshot().result, null, '无效 meta 不得渲染')
c3.dispose()
console.log('✓ session：无效 meta 拒绝渲染')

// 5b. Never reuse an old session-event-predict-* catalog entry; reset clears sessionId.
{
  const oldId = 'session-event-predict-0000000000000-old'
  const fr = sessionFixture({ initialIds: [oldId] })
  let seqR = 0
  const cr = createPredictionSession(fr.sessions, {
    makeId: () => 'req_' + (++seqR),
    setTimer: () => 1,
    clearTimer: () => {},
    timeoutMs: 10000,
  })
  assert.equal(await cr.send('生猪暴雨影响预测'), true)
  assert.equal(fr.created.length, 1)
  assert.notEqual(fr.created[0], oldId, '不得复用旧前缀会话')
  assert.ok(fr.created[0].startsWith('session-event-predict-'))
  assert.equal(cr.getSnapshot().sessionId, fr.created[0])
  cr.cancel()
  assert.equal(cr.reset(), true)
  assert.equal(cr.getSnapshot().sessionId, '', 'reset 应清空 sessionId')
  await cr.send('第二次预测')
  assert.equal(fr.created.length, 2)
  assert.notEqual(fr.created[1], fr.created[0], 'reset 后应新建会话')
  assert.equal(cr.getSnapshot().sessionId, fr.created[1])
  cr.dispose()
  console.log('✓ session：不复用旧前缀会话；reset 清空 sessionId')
}

// 6. Classic bundle: module id, inject list, sidebar and main keys.
const dist = await readFile(new URL('../dist/client.js', import.meta.url), 'utf8')
let definition
let main
const sidebars = []
const ReactRuntime = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.length === 1 && Array.isArray(children[0]) ? children[0] : children }),
}
new Script(dist).runInNewContext({
  window: {
    __ModuleLoader__: {
      load({ id, factory }) {
        assert.equal(id, 'dsh-event-predict')
        definition = factory(requireName => {
          if (requireName === 'react') return ReactRuntime
          throw new Error('未预期的 require: ' + requireName)
        })
      },
    },
  },
  AbortController,
  setTimeout,
  clearTimeout,
  crypto: { randomUUID: () => 'a'.repeat(32) },
  console,
})
assert.ok(definition)
assert.deepEqual([...definition.inject], ['slots', 'sessions'])
const cleanups = []
definition.apply({
  sessions: undefined,
  effect: setup => { cleanups.push(setup()) },
  slots: {
    inject: (_name, setup) => { setup() },
    register(def, component) {
      if (def.name === 'main') main = component
      if (def.name === 'sidebar.panellist') sidebars.push({ ...def, component })
    },
  },
})
assert.equal(sidebars.length, 1)
assert.equal(sidebars[0].id, 'event-predict')
assert.equal(sidebars[0].label, '事件预测')
assert.equal(typeof main, 'function')
for (const cleanup of cleanups) cleanup()
console.log('✓ bundle：dsh-event-predict / inject / sidebar / main 注册')
