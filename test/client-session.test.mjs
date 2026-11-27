import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { apply } from '../index.js'
import { createHistoryStore, copyablePrediction } from '../src/client/panel/history.js'
import { createPredictionSession } from '../src/client/panel/session-controller.js'
import { readResultMeta } from '../src/client/panel/meta.js'
import { readGovernanceDisclosures } from '../src/client/panel/governance-disclosures.js'
import { buildPredictionPrompt, RESULT_META_KIND, RESULT_TOOL, SCAN_META_KIND, SCAN_TOOL } from '../src/shared/contract.js'

const event = '假设跨境设备交付延期一个月。'
const perspectives = ['politics', 'industry', 'history', 'conspiracy', 'adversarial']

function publishedOfficerRecords() {
  const source = JSON.parse(readFileSync(new URL('../data/governance-disclosures.json', import.meta.url), 'utf8'))
  const { ticker, person, disclosures } = source.officers.find(row => row.ticker === 'NVDA')
  return disclosures.map(row => ({ ticker, person, ...row }))
}

test('人事披露以公开日限制历史回看；剔除越界、日期与地址有误的记录，仅保留接收字段', () => {
  const [first, second] = publishedOfficerRecords()
  const date = '2026-11-22'
  const question = '资料截至日：' + date + '\n黄仁勋复任 CEO 了吗？'
  const scheduled = { ...first, effectiveDate: '2026-11-23' }
  const rows = [second, { ...first, unwanted: true }, { ...first, publishedAt: '2026-02-30' },
    scheduled, { ...first, url: 'https://example.org/doc.htm' }, { ...first, action: 'unknown' }]
  assert.deepEqual(readGovernanceDisclosures(rows, question, date), [first, scheduled])
  assert.deepEqual(readGovernanceDisclosures(rows, question, null), [])
  assert.deepEqual(readGovernanceDisclosures([second, first], '假设黄仁勋未来再次辞任', null), [first, second])
})

test('人事披露随本轮扫描显示，冻结进正式结果、历史和导出；新请求、错配回执和旧报告不混入', async t => {
  const [first, second] = publishedOfficerRecords()
  const f = fixture(t)
  const question = '黄仁勋重返英伟达 CEO 职位的影响？'
  for (const variant of ['matched', 'final-omits', 'final-changed', 'foreign-scan']) {
    await f.controller.send(question)
    assert.deepEqual(f.state().governanceDisclosures, [])
    const id = f.state().requestId
    f.call('s', { request_id: variant === 'foreign-scan' ? 'wrong' : id, event: question }, SCAN_TOOL)
    f.result('s', { kind: SCAN_META_KIND, requestId: id, totals: { industries: 1, nodes: 1, companies: 1 },
      governanceDisclosures: [first, second] })
    assert.deepEqual(f.state().governanceDisclosures, variant === 'foreign-scan' ? [] : [first, second])
    const meta = { ...validMeta(id), event: question }
    if (variant !== 'final-omits') meta.governanceDisclosures = variant === 'final-changed' ? [first] : [first, second]
    f.call('r', { result: { request_id: id } })
    f.result('r', meta)
    const report = f.state().result
    if (variant === 'final-changed' || variant === 'foreign-scan') {
      assert.equal(report.governanceDisclosures, undefined)
      continue
    }
    assert.deepEqual(report.governanceDisclosures, [first, second])
    const data = new Map()
    const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
    const saved = createHistoryStore(storage).add({ fullResult: report })
    const history = createHistoryStore(storage).get(saved.id).fullResult
    assert.deepEqual(copyablePrediction(history, []).governanceDisclosures, [first, second])
  }
  assert.equal(readResultMeta(validMeta('legacy'), 'legacy').governanceDisclosures, undefined)
})

function impact(ticker, direction, score) {
  return { ticker, name: ticker, direction, score, mechanism: '交付时间变化', perspectives: ['industry'] }
}

function validMeta(requestId) {
  return {
    kind: RESULT_META_KIND, requestId, event,
    summary: { overall: '交付延迟可能改变采购节奏。', horizonDays: 90, confidence: 'medium' },
    perspectives: perspectives.map(id => ({
      id, title: id, narrative: id === 'conspiracy' ? '假设见 lowConfidence' : '交付时间待核实',
      confidence: 'low', mechanisms: [], affectedTickers: [],
    })),
    bullish: [impact('A', 'bull', 55), impact('B', 'bull', 15)],
    bearish: [impact('C', 'bear', -70), impact('D', 'bear', -10)],
    lowConfidence: [{ assumption: '存在抢购', why: '缺少订单数据', watch: '订单', note: '未证实，不进入公司排序' }],
    falsifiers: ['设备按期交付'], openQuestions: [], dataGaps: ['缺少合同数据'], disclaimers: [],
  }
}

test('实时面板拒收与用户指定期限不符的普通回执，旧宿主返回正确期限时可正常显示', async t => {
  const fullEvent = '假设调运中断一周，请判断牧原股份未来三个月的经营影响。'
  for (const days of [45, 90]) {
    const f = fixture(t)
    assert.equal(await f.controller.send(fullEvent), true)
    const id = f.state().requestId
    const meta = { ...validMeta(id), event: fullEvent }
    meta.summary.horizonDays = days
    f.call('report', { result: { request_id: id } })
    f.result('report', meta)
    if (days === 45) {
      assert.equal(f.state().errorKind, 'EP_OUTPUT')
      assert.match(f.state().error, /90.*实际为 45/)
      assert.equal(f.state().result, null)
    } else assert.equal(f.state().result.summary.horizonDays, 90)
  }
})

test('历史报告须有同日扫描回执，空榜与缺口可保存；相同事件复试隔离会话', async t => {
  const f = fixture(t)
  const cutoff = '2024-07-01'
  const historical = '资料截至日：' + cutoff + '\n' + event
  const scanMeta = (id, date) => ({
    kind: SCAN_META_KIND, requestId: id, researchCutoff: date,
    totals: { industries: 1, nodes: 6, companies: 0 }, candidateCount: 0,
  })
  for (const variant of ['old-host', 'old-result', 'missing', 'unbounded', 'late-evidence', 'valid']) {
    await f.controller.send(historical)
    const id = f.state().requestId
    const meta = { ...validMeta(id), event: historical, researchCutoff: variant === 'old-result' ? undefined : cutoff, bullish: [], bearish: [] }
    if (variant !== 'missing') {
      f.call('s', { event: historical, request_id: id }, SCAN_TOOL)
      f.result('s', scanMeta(id, variant === 'old-host' ? undefined : cutoff))
    }
    if (variant === 'unbounded') {
      f.call('s2', { event, request_id: id }, SCAN_TOOL)
      f.result('s2', scanMeta(id, undefined))
    }
    if (variant === 'late-evidence') meta.bullish = [{
      ...impact('XYZ', 'bull', 10), evidence: [{ source: '公司半年报', date: '2024-07-02', detail: '示例', locator: '第2页' }],
    }]
    f.call('r', { result: { request_id: id } })
    f.result('r', meta)
    if (variant === 'valid') {
      assert.equal(f.state().result.researchCutoff, cutoff)
      assert.deepEqual(f.state().result.dataGaps, meta.dataGaps)
    } else {
      assert.equal(f.state().errorKind, 'EP_CUTOFF', variant)
      assert.equal(f.state().result, null)
    }
  }
  assert.equal(new Set(f.created).size, 6)
})

function observable(snapshot) {
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    publish(next) {
      snapshot = next
      for (const listener of listeners) listener()
    },
    listenerCount: () => listeners.size,
  }
}

function fixture(t, { running = false, ready, prompt, onCreate, useProtocolId = false, makeId } = {}) {
  const list = observable({ phase: 'ready', ids: [], byId: {} })
  const events = observable({ entries: [], change: { kind: 'replace', entries: [] } })
  const lifecycle = observable({ removed: false, running })
  const created = [], retained = [], prompts = [], submissions = []
  const timers = new Set()
  let releases = 0, abandoned = 0, seq = 0, requestCount = 0
  const session = {
    ...lifecycle,
    beginSubmission(input) {
      submissions.push(input)
      return { requestId: 'rpc-' + submissions.length, abandon() { abandoned++ } }
    },
    async prompt(content, mode, signal, rpcId) {
      prompts.push({ content, mode, signal, rpcId })
      return prompt ? await prompt() : { ok: true, value: { accepted: true } }
    },
  }
  const sessions = {
    list,
    async create({ sessionId, agentPreset }) {
      assert.equal(agentPreset, 'event-predict-research', '每次新建研究会话都选择事件预测专用工具')
      created.push(sessionId)
      if (onCreate) await onCreate(sessionId, created.length)
      const ids = new Set([...list.getSnapshot().ids, sessionId])
      list.publish({ phase: 'ready', ids: [...ids], byId: {} })
      return sessionId
    },
    retain(sessionId, { signal }) {
      retained.push(sessionId)
      assert.ok(signal instanceof AbortSignal)
      return {
        ready: Promise.resolve(ready).then(() => ({ sessionId, session, eventSource: events })),
        release() { releases++ },
      }
    },
  }
  const controller = createPredictionSession(sessions, {
    ...(makeId ? { makeId } : useProtocolId ? {} : { makeId: () => 'req_' + ++requestCount }),
    setTimer(callback) { timers.add(callback); return callback },
    clearTimer(callback) { timers.delete(callback) },
  })
  t.after(() => {
    controller.dispose()
    assert.equal(list.listenerCount(), 0)
    assertReleased()
  })
  function assertReleased() {
    assert.equal(events.listenerCount(), 0)
    assert.equal(lifecycle.listenerCount(), 0)
    assert.equal(timers.size, 0)
    assert.equal(releases, retained.length, '每次 retain 只释放一次')
  }
  function emit(type, data, time) {
    const entry = { type: 'event', event: { type, data, seq: ++seq, time } }
    events.publish({ entries: [...events.getSnapshot().entries, entry], change: { kind: 'append', entries: [entry] } })
  }
  function live(turn) {
    const entry = { type: 'transient', event: { type: 'assistant/live-chunk', seq: seq + 0.1, data: { turn, step: 1, attemptId: 'attempt-1' } } }
    events.publish({ entries: [...events.getSnapshot().entries, entry], change: { kind: 'append', entries: [entry] } })
  }
  function call(callId, args, name = RESULT_TOOL) {
    emit('tool/call', { callId, name, arguments: JSON.stringify(args) })
  }
  function result(callId, meta, isError = false) {
    emit('tool/result', { meta, message: { source: { callId }, isError, content: [] } })
  }
  function expire() {
    assert.equal(timers.size, 1)
    const [callback] = timers
    callback()
  }
  return {
    controller, state: controller.getSnapshot, created, retained, prompts, submissions, lifecycle, list,
    emit, live, call, result, expire, currentTimer: () => [...timers][0], assertReleased, abandoned: () => abandoned,
  }
}

test('首次创建专用会话，同一会话排队提交五视角 prompt，隔离前次回执', async t => {
  const f = fixture(t, { running: true })
  assert.deepEqual(f.created, [])
  assert.equal(f.state().available, true)
  assert.equal(await f.controller.send(event), true)
  const { sessionId, requestId } = f.state()
  assert.match(sessionId, /^session-event-predict-/)
  assert.equal(f.state().phase, 'queued')
  const text = buildPredictionPrompt(event, requestId)
  const sent = f.prompts[0]
  assert.deepEqual(sent.content, [{ type: 'text', text }])
  assert.equal(sent.mode, 'queue')
  assert.equal(sent.rpcId, 'rpc-1')
  assert.ok(sent.signal instanceof AbortSignal)
  assert.equal(f.submissions[0].text, text)
  assert.equal(f.submissions[0].mode, 'queue')
  assert.deepEqual(f.submissions[0].attachments, [])
  for (const id of perspectives) assert.ok(text.includes(id))
  assert.ok(text.includes('request_id') && text.includes(requestId))
  assert.equal(await f.controller.send('重复点击'), false)

  const meta = validMeta(requestId)
  f.emit('turn/end', { turn: 8 })
  f.result('unsolicited', meta)
  f.emit('tool/call', { callId: 'bad-json', name: RESULT_TOOL, arguments: '{' })
  for (const [callId, args, name] of [
    ['flat', { request_id: requestId }],
    ['mixed', { request_id: requestId, result: { request_id: 'other' } }],
    ['', { result: { request_id: requestId } }],
    ['other-tool', { result: { request_id: requestId } }, 'event_predict_scan'],
  ]) {
    f.call(callId, args, name)
    f.result(callId, meta)
    assert.equal(f.state().phase, 'queued', callId)
    assert.equal(f.state().result, null)
  }
  const { kind, requestId: receiptId, ...prediction } = meta
  f.call('matched', { result: { ...prediction, request_id: receiptId } })
  f.result('wrong-call', meta)
  assert.equal(f.state().phase, 'running')
  assert.equal(f.state().result, null)
  f.result('matched', meta)
  assert.equal(f.state().phase, 'success')
  assert.deepEqual(f.state().result.summary, meta.summary)
  f.assertReleased()

  assert.equal(await f.controller.send(event), true)
  assert.deepEqual(f.created, [sessionId])
  assert.deepEqual(f.retained, [sessionId, sessionId])
  assert.notEqual(f.state().requestId, requestId)
  f.call('old', { result: { request_id: requestId } })
  f.result('old', meta)
  assert.equal(f.state().phase, 'queued')
  assert.equal(f.state().result, null)
})

test('meta 只保留契约字段并复制嵌套数据', () => {
  const clean = validMeta('meta_1')
  const raw = structuredClone(clean)
  for (const node of [raw, raw.summary, raw.perspectives[0], raw.bullish[0], raw.lowConfidence[0]]) {
    node.extra = '收到时应丢弃'
  }
  const read = readResultMeta(raw, clean.requestId)
  raw.summary.overall = '已修改'
  raw.bullish[0].perspectives.push('adversarial')
  raw.dataGaps.push('已修改')
  assert.deepEqual(read, clean)
})

test('meta 拒绝错误标识、视角、排序、方向、低置信假设及缺失数组', () => {
  const id = 'meta_2'
  for (const mutate of [
    m => { m.kind = 'event-predict/scan@1' },
    m => { m.requestId = 'other' },
    m => { m.summary.horizonDays = 29 },
    m => { m.perspectives[0].id = 'industry' },
    m => { m.perspectives[0].affectedTickers = ['../x'] },
    m => { m.bullish.reverse() },
    m => { m.bearish.reverse() },
    m => { m.bullish[0].direction = 'bear' },
    m => { m.bearish[1].score = 0 },
    m => { m.bullish[0].perspectives = ['conspiracy'] },
    m => { m.lowConfidence[0].note = '已确认' },
    m => { m.falsifiers = [''] },
    m => { m.falsifiers = Array(1) },
    m => { delete m.openQuestions },
    m => { m.bullish = null },
  ]) {
    const raw = validMeta(id)
    mutate(raw)
    assert.equal(readResultMeta(raw, id), null, String(mutate))
  }
})

test('公司方向的置信度与证据在展示回执中逐条复制', () => {
  const meta = validMeta('evidence_copy')
  meta.summary.confidenceRationale = '尚需观察交付节奏。'
  Object.assign(meta.bullish[0], {
    confidence: 'low',
    evidence: [{ source: '模拟公司公告', date: '2026-08-01', detail: '假设性披露', scope: 'business', url: 'https://example.org/doc', locator: '第 9 页', extra: '不展示' }],
  })
  const result = readResultMeta(meta, meta.requestId)
  assert.ok(result)
  assert.equal(result.summary.confidenceRationale, meta.summary.confidenceRationale)
  meta.bullish[0].evidence[0].detail = '已修改'
  assert.equal(result.bullish[0].confidence, 'low')
  assert.deepEqual(result.bullish[0].evidence, [{ source: '模拟公司公告', date: '2026-08-01', detail: '假设性披露', scope: 'business', url: 'https://example.org/doc', locator: '第 9 页' }])
  assert.equal(result.bullish[1].evidence, undefined)
})

test('匹配调用返回无效 meta 或工具错误时终止等待', async t => {
  for (const isError of [false, true]) {
    const f = fixture(t)
    assert.equal(await f.controller.send(event), true)
    const meta = validMeta(f.state().requestId)
    f.call('call', { result: { request_id: meta.requestId } })
    if (!isError) meta.falsifiers = null
    f.result('call', meta, isError)
    assert.equal(f.state().phase, 'error')
    assert.ok(f.state().error)
    assert.equal(f.state().result, null)
    f.assertReleased()
  }
})

test('先收到工具调用、后收到入队确认时保留运行状态', async t => {
  const ack = Promise.withResolvers()
  const enteredPrompt = Promise.withResolvers()
  const f = fixture(t, { prompt() { enteredPrompt.resolve(); return ack.promise } })
  const sending = f.controller.send(event)
  await enteredPrompt.promise
  const meta = validMeta(f.state().requestId)
  f.call('early-call', { result: { request_id: meta.requestId } })
  ack.resolve({ ok: true, value: { accepted: true } })
  assert.equal(await sending, true)
  assert.equal(f.state().phase, 'running')
  f.result('early-call', meta)
  assert.equal(f.state().phase, 'success')
  f.assertReleased()
})

test('原生扫描显示实际覆盖和候选数，当前轮活动刷新等待，重放或外轮活动不续期', async t => {
  const f = fixture(t)
  await f.controller.send(event)
  const id = f.state().requestId
  const queuedTimer = f.currentTimer()
  f.call('wrong', { event, request_id: 'old' }, SCAN_TOOL)
  assert.equal(f.currentTimer(), queuedTimer)
  f.emit('turn/start', { turn: 3 })
  f.emit('user/message', { source: { kind: 'user', rpcId: 'rpc-1' } })
  f.call('scan-1', { event, request_id: id }, SCAN_TOOL)
  assert.match(f.state().progress, /正在扫描/)
  const scanningTimer = f.currentTimer()
  f.result('scan-1', { kind: SCAN_META_KIND, requestId: id, totals: { industries: 2, nodes: 25, companies: 421 }, candidateCount: 24 })
  assert.match(f.state().progress, /2 个行业、25 个环节，覆盖 421 个证券代码，列出 24 个核查候选/)
  const completedTimer = f.currentTimer()
  assert.notEqual(completedTimer, scanningTimer)
  f.live(8)
  assert.equal(f.currentTimer(), completedTimer)
  f.live(3)
  const activeTimer = f.currentTimer()
  assert.notEqual(activeTimer, completedTimer)
  f.live(3)
  assert.equal(f.currentTimer(), activeTimer)
  queuedTimer()
  scanningTimer()
  assert.equal(f.state().phase, 'running')
  f.call('result', { result: { request_id: id } })
  f.result('result', validMeta(id))
  assert.equal(f.state().phase, 'success')
  f.assertReleased()
})

test('PTC 按实际父子调用读取结果，本轮内错误可修正，迟到或错配回执不能覆盖', async t => {
  const f = fixture(t)
  await f.controller.send(event)
  const id = f.state().requestId
  f.emit('turn/start', { turn: 4 })
  f.emit('user/message', { source: { kind: 'user', rpcId: 'rpc-1' } })
  f.emit('tool/call', { name: 'run_code', turn: 4, callId: 'root-A', arguments: '{}' })
  const sub = (name, subCallId, args) => ({ name, subCallId, rootCallId: 'root-A', parentCallId: 'root-A', arguments: args })
  const scan = sub(SCAN_TOOL, 'sub-1', { event, request_id: id })
  f.emit('tool/ptc-dispatch-start', scan)
  f.emit('tool/ptc-dispatch', { ...scan, isError: false, meta: { kind: SCAN_META_KIND, request_id: id, totals: { industries: 1, nodes: 3, companies: 5 } } })
  assert.match(f.state().progress, /1 个行业、3 个环节，覆盖 5 个证券代码/)
  const failed = sub(RESULT_TOOL, 'sub-2', { result: { request_id: id } })
  f.emit('tool/ptc-dispatch-start', failed)
  f.emit('tool/ptc-dispatch', { ...failed, isError: true, content: [{ type: 'text', text: '来源日期无效' }] })
  assert.match(f.state().progress, /来源日期无效/)
  assert.equal(f.state().phase, 'running')
  const meta = validMeta(id)
  f.emit('tool/ptc-dispatch', { ...failed, isError: false, meta })
  const good = sub(RESULT_TOOL, 'sub-3', { result: { request_id: id } })
  f.emit('tool/ptc-dispatch-start', good)
  f.emit('tool/ptc-dispatch', { ...good, parentCallId: 'another', meta })
  f.emit('tool/ptc-dispatch', { ...good, rootCallId: 'another', meta })
  f.result('sub-3', meta)
  f.emit('turn/end', { turn: 43 })
  assert.equal(f.state().result, null)
  f.emit('tool/ptc-dispatch', { ...good, isError: false, meta })
  assert.equal(f.state().phase, 'success')
  f.assertReleased()
})

test('原生工具错误后可重交，结束与超时保留最后校验原因', async t => {
  for (const exit of ['retry', 'end', 'timeout']) {
    const f = fixture(t)
    await f.controller.send(event)
    const id = f.state().requestId
    f.emit('tool/call', { name: RESULT_TOOL, turn: 7, callId: 'bad', arguments: { result: { request_id: id } } })
    f.emit('tool/result', { turn: 7, message: { source: { callId: 'bad' }, isError: true, content: [] }, error: { code: 'EP_VALIDATION', reason: '公司重复' } })
    assert.match(f.state().progress, /公司重复/)
    if (exit === 'retry') {
      f.call('fixed', { result: { request_id: id } })
      f.result('fixed', validMeta(id))
      assert.equal(f.state().phase, 'success')
    } else {
      if (exit === 'timeout') f.expire()
      else f.emit('turn/end', { turn: 7, reason: { kind: 'completed' } })
      assert.equal(f.state().phase, 'error')
      assert.match(f.state().error, /公司重复/)
    }
    f.assertReleased()
  }
})

test('报告计时使用本轮成功回执的宿主时间，缺失时不猜测生成日', async t => {
  for (const time of [Date.parse('2026-01-30T18:00:00Z'), 0, undefined]) {
    const f = fixture(t)
    await f.controller.send(event)
    const id = f.state().requestId
    f.call('timed', { result: { request_id: id } })
    const meta = { ...validMeta(id), reportedAt: '1999-10-10T00:00:00Z' }
    f.emit('tool/result', { message: { source: { callId: 'timed' }, content: [] }, meta }, time)
    assert.equal(f.state().result.reportedAt, time ? new Date(time).toISOString() : undefined)
  }
})

test('同一请求也需比对输入原文，接受首尾空白', async t => {
  for (const same of [false, true]) {
    const f = fixture(t)
    await f.controller.send(' ' + event + ' ')
    const id = f.state().requestId
    f.call('matched', { result: { request_id: id } })
    f.result('matched', { ...validMeta(id), event: same ? '\n' + event + '\t' : event + '另一项事件' })
    assert.equal(f.state().phase, same ? 'success' : 'error')
    if (!same) assert.match(f.state().error, /原文/)
    f.assertReleased()
  }
})

test('取消及超时清除等待资源，迟到结果不能覆盖状态', async t => {
  for (const phase of ['canceled', 'error']) {
    const f = fixture(t)
    assert.equal(await f.controller.send(event), true)
    const meta = validMeta(f.state().requestId)
    f.call('call', { result: { request_id: meta.requestId } })
    if (phase === 'canceled') f.controller.cancel()
    else f.expire()
    f.result('call', meta)
    assert.equal(f.state().phase, phase)
    assert.equal(f.state().result, null)
    assert.equal(f.abandoned(), 0, '已接受的提交保留在会话中')
    f.assertReleased()
  }
})

test('目录移除或会话关闭时释放引用', async t => {
  for (const kind of ['catalog', 'lifecycle']) {
    const f = fixture(t)
    assert.equal(await f.controller.send(event), true)
    if (kind === 'catalog') f.list.publish({ phase: 'ready', ids: [], byId: {} })
    else f.lifecycle.publish({ removed: true })
    assert.equal(f.state().phase, 'error')
    assert.ok(f.state().error)
    f.assertReleased()
  }
})

test('拒绝提交或发送异常只放弃一次', async t => {
  for (const prompt of [
    () => ({ ok: false, error: { message: '提交被拒绝' } }),
    () => { throw new Error('提交失败') },
  ]) {
    const f = fixture(t, { prompt })
    assert.equal(await f.controller.send(event), false)
    assert.equal(f.state().phase, 'error')
    assert.equal(f.abandoned(), 1)
    f.assertReleased()
  }
})

test('创建回执超时后以原会话 ID 重试，迟到回执不能提交旧请求', async t => {
  const oldAck = Promise.withResolvers()
  const firstCreate = Promise.withResolvers()
  const f = fixture(t, {
    onCreate(sessionId, attempt) {
      if (attempt === 1) {
        firstCreate.resolve(sessionId)
        return oldAck.promise
      }
    },
  })
  const firstSend = f.controller.send('第一次请求')
  const sessionId = await firstCreate.promise
  const oldId = f.state().requestId
  assert.deepEqual(f.list.getSnapshot().ids, [])
  f.expire()
  assert.equal(await firstSend, false)
  assert.equal(f.state().phase, 'error')
  const newSend = f.controller.send(event)
  // Let the fresh create and its acknowledgment settle while the first remains pending.
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(f.created, [sessionId, sessionId])
  assert.equal(await newSend, true)
  const newId = f.state().requestId
  assert.notEqual(newId, oldId)
  oldAck.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.state().phase, 'queued')
  assert.equal(f.state().requestId, newId)
  assert.deepEqual(f.retained, [sessionId])
  assert.equal(f.prompts.length, 1)
  assert.equal(f.prompts[0].content[0].text, buildPredictionPrompt(event, newId))
  f.call('retry', { result: { request_id: newId } })
  f.result('retry', validMeta(newId))
  assert.equal(f.state().phase, 'success')
  f.assertReleased()
})

test('等待 ready 期间卸载，迟到的绑定不会发送 prompt', async t => {
  const ready = Promise.withResolvers()
  const f = fixture(t, { ready: ready.promise })
  const sending = f.controller.send(event)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.retained.length, 1)
  f.controller.dispose()
  assert.equal(await sending, false)
  ready.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(f.prompts, [])
  f.assertReleased()
})

test('换事件后新建研究会话，取消已提交的任务后重试也不排在旧任务后面', async t => {
  const f = fixture(t)
  await f.controller.send(event)
  const first = validMeta(f.state().requestId)
  f.call('first', { result: { request_id: first.requestId } })
  f.result('first', first)
  assert.equal(f.state().phase, 'success')

  const changedEvent = '假设某铜矿停产，持续时间待查。'
  await f.controller.send(changedEvent)
  assert.equal(f.created.length, 2)
  assert.notEqual(f.created[0], f.created[1])
  f.controller.cancel()
  await f.controller.send(changedEvent)
  assert.equal(new Set(f.created).size, 3)
})

test('桌面尚未加载专用预设时，提示重新加载插件并保留事件', async t => {
  const f = fixture(t, { onCreate() { throw new Error('agent-preset/not-found: Unknown agent preset') } })
  assert.equal(await f.controller.send(event), false)
  assert.equal(f.state().phase, 'error')
  assert.match(f.state().error, /尚未加载.*研究/)
  assert.equal(f.state().event, event)
})

function addReasoning(meta) {
  const declarations = [
    ['未能确认受限主体。', '缺少正式管制范围。', '核对发布令中的适用清单。'],
    ['交货净变化尚待判断。', '缺少实际采购周期和库存。', '比较有替代供货的订单是否按期。'],
    ['暂无可比的历史事件。', '可比项目起止和合同口径不明。', '取得同类设备同地区交货记录。'],
    ['没有证据提出异常行为假说。', '没有脱离一般排期的异常订单。', '核对相同客户条件下异常拒单是否集中。'],
    ['现有材料无法区分供货和需求变化。', '缺少采购取消和排产变化的对照。', '比较订单取消量和延迟天数的先后顺序。'],
  ]
  for (const [i, p] of meta.perspectives.entries()) {
    const [conclusion, basis, countercase] = declarations[i]
    p.narrative = conclusion
    p.reasoning = { supportMode: 'insufficient', basis, countercase }
  }
}

test('R2 请求继续核验五角，旧宿主缺协议或缺论证均不能显示为 R2 报告', async t => {
  for (const stage of ['missing-protocol', 'missing-content', 'supported']) {
    const f = fixture(t, { makeId: () => 'ep-r2-compatibility' })
    await f.controller.send(event)
    const id = f.state().requestId
    assert.match(id, /^ep-r2-/)
    const meta = { ...validMeta(id), bullish: [], bearish: [], lowConfidence: [] }
    if (stage !== 'missing-protocol') meta.reasoningProtocol = 'ep-r2'
    addReasoning(meta)
    if (stage === 'missing-content') delete meta.perspectives[2].reasoning
    f.call('r', { result: { request_id: id } })
    f.result('r', meta)
    if (stage === 'supported') assert.deepEqual(f.state().result.perspectives, meta.perspectives)
    else {
      assert.equal(f.state().errorKind, 'EP_OUTPUT')
      assert.equal(f.state().result, null)
      assert.match(f.state().error, stage === 'missing-protocol' ? /宿主未确认/ : /history.*reasoning/)
    }
  }
})


function reviewedMeta(id, originalEvent = event) {
  const meta = { ...validMeta(id), event: originalEvent, bullish: [], bearish: [], lowConfidence: [], reasoningProtocol: 'ep-r3', reviewTicket: 'this-draft' }
  addReasoning(meta)
  meta.verificationPlan = { question: '需许可的型号是否覆盖本公司设备？', source: '监管机构正式文件及设备清单', timing: '清单公布当日', overturn: '清单不覆盖公司产品时撤销相关经营影响判断。' }
  meta.logicReview = { netDirection: 'undetermined', recoveryBasis: 'unknown',
    upside: '客户有库存时能继续原排产。', downside: '交付延迟可能使本季验收顺延。',
    netTest: '对照原定验收计划和未受影响产品，比较已验收数量与实现收入。',
    recoveryTest: '查看逐笔签收能否回到合同计划。', carryover: '延期订单可能补交，已发生的额外运费仍需单独核算。',
    samePremiseFalsifier: '同样延迟但客户完成厂内替代验收且订单仍按原期确认，会推翻收入递延判断。' }
  return meta
}

function scanForReview(f, id, originalEvent, cutoff) {
  f.call('scan-for-review', { request_id: id, event: originalEvent }, SCAN_TOOL)
  f.result('scan-for-review', { kind: SCAN_META_KIND, requestId: id, totals: { industries: 1, nodes: 2, companies: 3 },
    ...(cutoff ? { researchCutoff: cutoff } : {}) })
}

const draftMeta = (id, fields) => ({ kind: 'event-predict/review@1', stage: 'review', reasoningProtocol: 'ep-r3',
  requestId: id, request_id: id, reviewTicket: 'this-draft', ...fields })

test('默认 R3 普通和历史报告先等匹配草稿，再显示同票据核过的正式报告', async t => {
  for (const cutoff of [null, '2024-07-01']) {
    const f = fixture(t, { useProtocolId: true })
    const original = cutoff ? '资料截至日：' + cutoff + '\n' + event : event
    await f.controller.send(original)
    const id = f.state().requestId
    assert.match(id, /^ep-r3-/)
    scanForReview(f, id, original, cutoff)
    const args = { result: { request_id: id, event: original } }
    f.call('initial-review', args)
    f.result('initial-review', draftMeta(id, cutoff ? { researchCutoff: cutoff } : {}))
    assert.equal(f.state().result, null)
    assert.equal(f.state().phase, 'running')
    assert.equal(f.state().reviewing, true)
    assert.equal(f.state().progress, '草稿已收到，正在复核核心推论。')
    f.call('final', { result: { ...args.result, logicReview: { ticket: 'this-draft' } } })
    const meta = reviewedMeta(id, original)
    if (cutoff) meta.researchCutoff = cutoff
    meta.logicReview.ticket = 'this-draft'
    meta.logicReview.changes = { privateNotes: '流程草稿' }
    const finalTime = Date.parse('2026-11-25T22:35:00Z')
    f.emit('tool/result', { meta, message: { source: { callId: 'final' }, isError: false, content: [] } }, finalTime)
    assert.equal(f.state().phase, 'success', f.state().error)
    assert.equal(f.state().result.reportedAt, new Date(finalTime).toISOString())
    assert.equal(f.state().reviewing, false)
    assert.equal(f.state().result.reasoningProtocol, 'ep-r3')
    assert.equal(f.state().result.logicReview.netTest, meta.logicReview.netTest)
    assert.ok(!JSON.stringify(f.state().result).includes('this-draft') && !JSON.stringify(f.state().result).includes('流程草稿'))
    if (cutoff) assert.equal(f.state().result.researchCutoff, cutoff)
  }
})

test('R3 拒收无复核、错误票据、提前开始、旧协议、缺论证及不完整公开判断', async t => {
  for (const variant of ['no-draft', 'bad-ticket', 'out-of-order', 'old-protocol', 'missing-view', 'missing-logic', 'wrong-event', 'wrong-draft', 'bad-cutoff', 'no-scan']) {
    const f = fixture(t, { useProtocolId: true })
    await f.controller.send(event)
    const id = f.state().requestId
    if (variant !== 'no-scan') scanForReview(f, id, event)
    const args = { result: { request_id: id, event } }
    if (variant === 'out-of-order') f.call('final', args)
    if (variant !== 'no-draft') {
      f.call('draft', args)
      f.result('draft', draftMeta(id, variant === 'wrong-draft' ? { request_id: 'unrelated' } : variant === 'bad-cutoff' ? { researchCutoff: '2024-07-01' } : {}))
    }
    if (variant !== 'out-of-order') f.call('final', args)
    const meta = reviewedMeta(id)
    if (variant === 'bad-ticket') meta.reviewTicket = 'another-draft'
    if (variant === 'old-protocol') meta.reasoningProtocol = 'ep-r2'
    if (variant === 'missing-view') delete meta.perspectives[2].reasoning
    if (variant === 'missing-logic') delete meta.logicReview.carryover
    if (variant === 'wrong-event') meta.event = '不同的研究事件'
    f.result('final', meta)
    assert.equal(f.state().phase, 'error', variant)
    assert.equal(f.state().result, null)
  }
})

test('只有草稿时，回合结束显示未完成复核，用户没有可保存结果', async t => {
  const f = fixture(t, { useProtocolId: true })
  await f.controller.send(event)
  const id = f.state().requestId
  f.emit('turn/start', { turn: 7 })
  scanForReview(f, id, event)
  f.call('draft', { result: { request_id: id, event } })
  f.result('draft', draftMeta(id))
  f.emit('turn/end', { turn: 7, reason: { kind: 'completed' } })
  assert.equal(f.state().phase, 'error')
  assert.match(f.state().error, /只收到草稿/)
  assert.equal(f.state().result, null)
})

test('用同票未解决回执呈现具体问题并结束等待；错误票据不能冒充本轮失败原因', async t => {
  for (const matched of [true, false]) {
    const f = fixture(t, { useProtocolId: true })
    await f.controller.send(event)
    const id = f.state().requestId
    const args = { result: { request_id: id, event } }
    scanForReview(f, id, event)
    f.call('draft', args)
    f.result('draft', draftMeta(id))
    f.call('final', args)
    f.result('final', { ...draftMeta(id), kind: 'event-predict/unresolved@1', stage: 'unresolved',
      reason: '公司可售数量和追加成本缺失。', reviewTicket: matched ? 'this-draft' : 'different-draft' })
    assert.equal(f.state().phase, 'error')
    assert.equal(f.state().result, null)
    assert.equal(f.state().error.includes('公司可售数量'), matched)
  }
})

test('原生和 PTC 解包后仍只关联本事件、本请求与匹配的草稿票据', async t => {
  for (const native of [true, false]) {
    const f = fixture(t, { useProtocolId: true })
    await f.controller.send(event)
    const id = f.state().requestId
    scanForReview(f, id, event)
    const root = 'root-transport'
    if (!native) f.emit('tool/call', { name: 'run_code', callId: root, arguments: '{}' })
    function run(callId, request, meta) {
      const args = { arguments: { result: JSON.stringify(request) + '}' } }
      if (native) {
        f.call(callId, args)
        f.result(callId, meta)
      } else {
        const sub = { name: RESULT_TOOL, subCallId: callId, rootCallId: root, parentCallId: root, arguments: args }
        f.emit('tool/ptc-dispatch-start', sub)
        f.emit('tool/ptc-dispatch', { ...sub, isError: false, meta })
      }
    }
    run('wrong-id', { request_id: 'other', event }, draftMeta(id))
    run('wrong-event', { request_id: id, event: '错题' }, draftMeta(id))
    assert.ok(!f.state().reviewing)
    run('draft', { request_id: id, event }, draftMeta(id))
    assert.equal(f.state().reviewing, true)
    run('final', { request_id: id, event, logicReview: { ticket: 'this-draft' } }, reviewedMeta(id))
    assert.equal(f.state().phase, 'success', f.state().error)
  }
})

test('扫描图谱从本轮进度到历史和复制均绑定原题，旧报告和错配图不会混入', async t => {
  const registry = new Map()
  apply({ tools: { register: tool => registry.set(tool.name, tool) } })
  const scanTool = registry.get(SCAN_TOOL)
  const f = fixture(t)
  const question = '请分析中微公司在半导体设备出口变化中的业务敞口。'
  await f.controller.send(question)
  const id = f.state().requestId
  const args = { event: question, request_id: id }
  const payload = await scanTool.execute(args, { agent: { id: 'session-event-predict-map-integration' } })
  const scan = scanTool.output.presentationMeta(args, payload)
  f.call('scan-owned', args, SCAN_TOOL)
  f.result('scan-owned', scan)
  const graph = f.state().industryMap
  assert.equal(graph.requestId, id)
  assert.equal(graph.event, question)
  assert.ok(graph.industries.length > 0 && graph.totals.candidates > 0)
  const matching = { ...validMeta(id), event: question, industryMap: graph }
  assert.equal(readResultMeta({ ...matching, industryMap: { ...graph, requestId: 'other' } }, id).industryMap, undefined)
  assert.equal(readResultMeta({ ...matching, industryMap: { ...graph, researchCutoff: '2024-01-01' } }, id).industryMap, undefined)
  f.call('final-owned', { result: { request_id: id } })
  f.result('final-owned', matching)
  const report = f.state().result
  assert.deepEqual(report.industryMap, graph)
  const data = new Map()
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
  const store = createHistoryStore(storage)
  const saved = store.add({ fullResult: report })
  const reopened = createHistoryStore(storage).get(saved.id).fullResult
  assert.deepEqual(reopened.industryMap, graph)
  assert.deepEqual(copyablePrediction(reopened, []).industryMap, graph)
  await f.controller.send('另一项不同的事件')
  assert.equal(f.state().industryMap, null)
  assert.equal(readResultMeta(validMeta(id), id).industryMap, undefined)
  f.controller.cancel()
})
