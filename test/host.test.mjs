import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, createService } from '../src/host/index.js'
import { makeTool as makeScanTool } from '../src/host/tools/event_predict_scan.js'
import { makeTool as makeResultTool } from '../src/host/tools/event_predict_result.js'
import { PERSPECTIVE_IDS } from '../src/shared/contract.js'
import * as researchScope from 'dsh-event-predict/research-scope'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const dataDir = join(root, 'data')
const EVENT = '美国加征半导体出口管制'

function makeResult(scan, overrides = {}) {
  const first = scan.candidates[0]
  return {
    event: EVENT,
    request_id: 'req_host_001',
    summary: { overall: '测试摘要：管制或强化国产替代逻辑。', horizonDays: 90, confidence: 'medium' },
    perspectives: PERSPECTIVE_IDS.map((id) => ({
      id,
      title: id,
      narrative: '测试叙事。',
      mechanisms: ['机制一'],
      confidence: 'medium',
      affectedTickers: first ? [first.ticker] : [],
    })),
    bullish: first ? [{
      ticker: first.ticker,
      name: first.name,
      market: first.market,
      direction: 'bull',
      score: 55,
      mechanism: '测试机制。',
      perspectives: ['industry'],
    }] : [],
    bearish: [],
    lowConfidence: [],
    falsifiers: ['测试失效条件。'],
    openQuestions: ['测试待核问题。'],
    dataGaps: ['测试数据缺口。'],
    disclaimers: ['测试免责声明。'],
    ...overrides,
  }
}

async function inGraph(company) {
  const chain = JSON.parse(await readFile(join(dataDir, 'chains', company.industry + '.json'), 'utf8'))
  const coverage = JSON.parse(await readFile(join(dataDir, 'coverage', company.industry + '.json'), 'utf8'))
  const inChain = (chain.instruments ?? []).some((i) => i.ticker === company.ticker && i.node === company.nodeId)
  const inCoverage = (coverage.segments ?? []).some((s) => s.nodeId === company.nodeId && (s.tickers ?? []).some((r) => r.ticker === company.ticker))
  return inChain || inCoverage
}

test('apply registers both tools and exposes meta kinds', async () => {
  const registered = []
  apply({ tools: { register: (t) => registered.push(t) } }, {})
  assert.deepEqual(registered.map((t) => t.name).sort(), ['event_predict_perspective', 'event_predict_result', 'event_predict_scan'])

  const service = createService({})
  const scan = await service.scan(EVENT)
  const scanTool = registered.find((t) => t.name === 'event_predict_scan')
  const scanOut = await scanTool.execute({ event: EVENT })
  assert.equal(scanOut.kind, 'event-predict/scan@1')

  const result = makeResult(scanOut)
  const resultTool = registered.find((t) => t.name === 'event_predict_result')
  const out = await resultTool.execute({ result })
  assert.deepEqual(out, { ok: true, request_id: result.request_id })
  const meta = resultTool.output.presentationMeta({ result }, out)
  assert.equal(meta.kind, 'event-predict/result@1')
  assert.equal(meta.perspectives.length, 5)
  const render = resultTool.output.render({ result }, out)
  assert.equal(render[0].type, 'text')
})

test('registered tool schemas contain no DSH-unsupported keywords', () => {
  const registered = []
  apply({ tools: { register: (t) => registered.push(t) } }, {})
  const forbidden = new Set(['minLength', 'maxLength', 'pattern', 'minimum', 'maximum'])
  const walk = (value) => {
    if (Array.isArray(value)) { for (const v of value) walk(v); return }
    if (!value || typeof value !== 'object') return
    for (const [key, v] of Object.entries(value)) {
      assert.ok(!forbidden.has(key), 'unsupported schema key: ' + key)
      walk(v)
    }
  }
  for (const tool of registered) {
    walk(tool.parameters)
    walk(tool.output.schema)
  }
})

test('研究预设只允许继承已注册的两个工具，且不向普通会话安装限制', async () => {
  const registered = []
  const masks = []
  const ctx = { tools: { register(tool) { registered.push(tool.name) }, restrict(filter) { masks.push(filter) } } }
  apply(ctx)
  assert.deepEqual(masks, [])
  researchScope.apply(ctx)
  assert.deepEqual(registered, ['event_predict_scan', 'event_predict_result', 'event_predict_perspective'])
  assert.deepEqual(masks, [{ allow: registered }])
  const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /name: '@deepseek-ai\/dsh-agent-preset'\s+config:\s+id: event-predict-research/)
  assert.match(patch, /name: '@deepseek-ai\/dsh-tool-executor-native'/)
  assert.match(patch, /id: research-tool-scope\s+name: 'dsh-event-predict\/research-scope'/)
  const scopeFile = import.meta.resolve('dsh-event-predict/research-scope')
  assert.doesNotMatch(await readFile(new URL(scopeFile), 'utf8'), /^\s*(?:import\b|export\s+[^\n]*?\bfrom\b)/m)
})

test('scan execute validates event and request_id at runtime', async () => {
  const tool = makeScanTool(createService({}))
  await assert.rejects(() => tool.execute({ event: '' }), (err) => err.code === 'SL_ARGS')
  await assert.rejects(() => tool.execute({ event: '半导体', request_id: 'bad id!' }), (err) => err.code === 'SL_ARGS')
  const out = await tool.execute({ event: '半导体', request_id: 'ok_1' })
  assert.ok(out.industries.length > 0)
})

test('scan hits semiconductor and ai-compute; every company exists in data', async () => {
  const service = createService({})
  const out = await service.scan(EVENT)
  const ids = out.industries.map((i) => i.id)
  assert.ok(ids.includes('semiconductor'), 'semiconductor expected, got ' + ids.join(','))
  assert.ok(ids.includes('ai-compute'), 'ai-compute expected, got ' + ids.join(','))
  assert.ok(out.companies.length > 0)
  for (const c of out.companies) {
    for (const key of ['ticker', 'name', 'market', 'industry', 'segment', 'nodeId', 'level', 'basis']) {
      assert.notEqual(c[key], undefined, 'company ' + c.ticker + ' missing ' + key)
    }
    assert.ok(await inGraph(c), 'company ' + c.ticker + ' not in data graph')
  }
  assert.equal(new Set(out.companies.map((c) => c.ticker.toUpperCase())).size, out.companies.length)
})

test('scan returns empty result with missing for unrelated event', async () => {
  const service = createService({})
  const out = await service.scan('今天天气很好，适合出门散步')
  assert.deepEqual(out.industries, [])
  assert.deepEqual(out.nodes, [])
  assert.deepEqual(out.companies, [])
  assert.deepEqual(out.totals, { industries: 0, nodes: 0, companies: 0 })
  assert.ok(out.missing.length > 0)
})

test('scan ignores plugin config dataDir and uses package data snapshot', async () => {
  const service = createService({ dataDir: join(root, '..', '.event-predict') })
  const out = await service.scan('半导体')
  assert.ok(out.industries.length > 0, 'scan should still use package data/') 
  assert.ok(out.companies.length > 0)
  assert.ok(out.industries.some((i) => i.id === 'semiconductor'))
})

test('result rejects company outside universe without needsVerify', async () => {
  const service = createService({})
  const scan = await service.scan(EVENT)
  const tool = makeResultTool(service)
  const result = makeResult(scan)
  result.bullish[0] = { ...result.bullish[0], ticker: 'ZZZZZZ', name: '虚构公司' }
  await assert.rejects(() => tool.execute({ result }), (err) => err.code === 'EP_UNIVERSE')
})

test('result rejects non-universe company even with needsVerify and verifyReason', async () => {
  const service = createService({})
  const scan = await service.scan(EVENT)
  const tool = makeResultTool(service)
  const result = makeResult(scan)
  result.bullish[0] = { ...result.bullish[0], ticker: 'ZZZZZZ', name: '虚构公司', needsVerify: true, verifyReason: '本地图谱未覆盖，需人工核实' }
  await assert.rejects(tool.execute({ result }), err => err.code === 'EP_UNIVERSE')
})

test('result rejects conspiracy reference in ranked companies', async () => {
  const service = createService({})
  const scan = await service.scan(EVENT)
  const tool = makeResultTool(service)
  const result = makeResult(scan)
  result.bullish[0] = { ...result.bullish[0], perspectives: ['conspiracy'] }
  await assert.rejects(() => tool.execute({ result }), (err) => err.code === 'EP_VALIDATION')
})

test('result rejects missing request_id', async () => {
  const service = createService({})
  const scan = await service.scan(EVENT)
  const tool = makeResultTool(service)
  const result = makeResult(scan)
  delete result.request_id
  await assert.rejects(() => tool.execute({ result }), (err) => err.code === 'EP_VALIDATION')
})
