import assert from 'node:assert/strict'
import test from 'node:test'
import { unpackResultArguments } from '../src/shared/result-arguments.js'
import { makeTool } from '../src/host/tools/event_predict_result.js'
import { PERSPECTIVE_IDS } from '../src/shared/contract.js'

const report = { request_id: 'req_roundtrip-01', event: '逐字保留 "｛{}｝"、换行\n和反斜线 \\。', extra: { list: [0, false, null] } }
const body = JSON.stringify(report)

test('标准对象身份不变；公开传输层只解唯一 result 与可选的一层 arguments', () => {
  assert.equal(unpackResultArguments({ result: report }).result, report)
  for (const inner of [report, body, body + '} \t\r\n']) {
    for (const args of [{ result: inner }, JSON.stringify({ result: inner })]) {
      for (const value of [args, { arguments: args }, JSON.stringify({ arguments: args })]) {
        assert.deepEqual(unpackResultArguments(value), { result: report })
      }
    }
  }
  assert.deepEqual(unpackResultArguments(JSON.stringify({ result: report }) + '}'), { result: report })
})

test('截断、多文档、未知字段、重复键、错括号及超过一次修补均拒绝', () => {
  const no = value => assert.throws(() => unpackResultArguments(value), /单个完整 JSON 对象/)
  for (const text of [body.slice(0, -1), body + '{}', body + ']', body + '}}', body + '。', body + '\u00a0',
    'null', '[]', JSON.stringify(body), '```json\n' + body + '\n```', '{"a":"未结束}', '{"a":1,}',
    '{"unused":{"before":1,"before":2}}', '{"id":1,"\\u0069d":2}', '{"a":1e-900}', '{"a":69.999999999999999}']) no({ result: text })
  for (const input of [report, null, [], { arguments: { arguments: { result: report } } }, { arguments: report },
    { result: report, arguments: { result: report } }, { result: report, unused: 1 },
    { arguments: { result: report }, unused: 1 }, { result: { result: report } }, { result: { arguments: report } },
    '{"result":{},"result":{}}', JSON.stringify({ result: body + '}' }) + '}']) no(input)
  assert.deepEqual(unpackResultArguments({ result: '{"rate":1.250e-2}' }).result, { rate: 0.0125 })
})

test('过大、过深或循环输入在业务执行前被拒绝', () => {
  let deep = {}
  for (let i = 0; i < 60; i++) deep = { child: deep }
  const cyc = {}
  cyc.self = cyc
  for (const result of [deep, JSON.stringify(deep), cyc, { large: '文'.repeat(768 * 1024) }, ' '.repeat(768 * 1024 + 1)]) {
    assert.throws(() => unpackResultArguments({ result }), /单个完整 JSON 对象/)
  }
})

test('注册工具维持严格参数说明，修复文本后仍执行报告校验，并按原事件生成回执', async () => {
  const calls = []
  const tool = makeTool({ async scan(event) { calls.push(event); return { candidates: [] } } })
  const completed = { request_id: 'req_host-good', event: '假设测试公司设备验收延后。', summary: { overall: '公司没有提供受影响的型号。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({ id, title: id, narrative: '缺乏适用资料。', confidence: 'low', mechanisms: [], affectedTickers: [] })),
    bullish: [], bearish: [], lowConfidence: [], falsifiers: ['若按原计划及时验收，撤回判断。'], openQuestions: [], dataGaps: ['缺少可核实的产品型号。'], disclaimers: [] }
  assert.equal(tool.parameters.properties.result.type, 'object')
  assert.equal(tool.parameters.additionalProperties, false)
  const args = { arguments: { result: JSON.stringify(completed) + '}' } }
  const value = await tool.execute(args)
  assert.equal(value.ok, true)
  assert.deepEqual(calls, [completed.event])
  assert.equal(tool.output.presentationMeta(args, value).event, completed.event)
  assert.match(tool.output.render(args, value)[0].text, /req_host-good/)
  const bad = { ...completed, perspectives: [] }
  await assert.rejects(tool.execute({ result: JSON.stringify(bad) + '}' }), e => e.code === 'EP_VALIDATION')
  await assert.rejects(tool.execute({ result: JSON.stringify(completed), extra: true }), e => e.code === 'SL_ARGS')
  assert.equal(calls.length, 1)
})

const ticket = 'ed95b9aa-4b6a-4f39-a9ce-42f73b14079e'
const completeReview = {
  ticket, netDirection: 'undetermined', recoveryBasis: 'unknown',
  upside: '客户可能按原计划继续采购。', downside: '延期交货会增加运输费用。', netTest: '同原定数量及同期未受阻订单进行比较。',
  recoveryTest: '以客户实际恢复验收为观察点。', carryover: '先前额外采购费用须单独核算。',
  samePremiseFalsifier: '若全部订单按时足量验收且无额外费用，撤回延期损失推断。',
  changes: { dataGaps: ['括号、引号和转义原样保留 } " \\。'] },
}
const compact = { request_id: 'ep-r3-testing', event: '模拟本次事件。', logicReview: completeReview }

test('缺单个右花括号仅允许闭合唯一 result 外壳或严格完整三字段的次轮容器', () => {
  const envelope = { result: compact }
  for (const input of [
    { arguments: JSON.stringify(envelope).slice(0, -1) },
    { result: JSON.stringify(compact).slice(0, -1) + ' \n' },
  ]) assert.deepEqual(unpackResultArguments(input), envelope)
  const missing = { ...compact, logicReview: { ...compact.logicReview } }
  delete missing.logicReview.recoveryBasis
  assert.deepEqual(unpackResultArguments({ arguments: JSON.stringify({ result: missing }).slice(0, -1) }), { result: missing })
  assert.throws(() => unpackResultArguments({ result: JSON.stringify(missing).slice(0, -1) }), /logicReview\.recoveryBasis/)
})

test('无法确认的截断、错层、重复键、不完整复核或两处标点错误均拒绝', () => {
  const partial = value => JSON.stringify(value).slice(0, -1)
  const invalid = [
    { result: partial({ ...compact, summary: { overall: '没有闭合的完整报告' } }) },
    { result: partial({ request_id: compact.request_id, event: compact.event, summary: { overall: '缺业务字段' } }) },
    { result: partial({ ...compact, request_id: 'legacy-id' }) },
    { result: partial({ ...compact, event: ' ' }) },
    { result: partial({ ...compact, logicReview: { ...completeReview, ticket: 'other' } }) },
    { result: partial({ ...compact, logicReview: { ...completeReview, ticket: [ticket] } }) },
    { result: partial({ ...compact, logicReview: { ...completeReview, netTest: '' } }) },
    { result: JSON.stringify(compact).slice(0, -2) },
    { result: partial(compact).replace('模拟本次事件。"', '模拟本次事件。') },
    { result: partial(compact).replace('"request_id":', '"request_id":"other","request_id":') },
    { result: partial(compact) + ',' },
    { result: '{"request_id":"ep-r3-testing","event":"题目","logicReview":' },
    { arguments: partial({ result: compact, extra: { another: 1 } }) },
    { arguments: partial({ result: JSON.stringify(compact) }) },
    { arguments: partial({ arguments: { result: compact } }) },
    { arguments: JSON.stringify({ result: partial(compact) }) + '}' },
    JSON.stringify({ result: compact }).slice(0, -1),
  ]
  for (const input of invalid) assert.throws(() => unpackResultArguments(input))
})
