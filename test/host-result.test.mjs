import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'
import { readResultMeta } from '../src/client/panel/meta.js'
import { createHistoryStore } from '../src/client/panel/history.js'
import { SlError } from '../src/host/errors.js'
import { makeTool as makeResultTool } from '../src/host/tools/event_predict_result.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, RESULT_TOOL, buildPredictionPrompt, isObservationImpact, validateResult, validateSubmission } from '../src/shared/contract.js'
import { researchCutoff } from '../src/shared/cutoff.js'

const registered = new Map()
apply({ tools: { register: (tool) => registered.set(tool.name, tool) } })
const tool = registered.get(RESULT_TOOL)

function fixture() {
  return {
    request_id: 'req_host_result-01',
    event: '假设半导体出口限制扩大。',
    summary: { overall: '测试情景下，替代需求和交付延迟可能并存。', horizonDays: 90, confidence: 'medium' },
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id,
      title: PERSPECTIVE_TITLES[id],
      narrative: id === 'conspiracy' ? '假设见 lowConfidence。' : '影响有待后续披露验证。',
      confidence: 'low',
      mechanisms: [],
      affectedTickers: [],
    })),
    bullish: [{
      ticker: '002156.SZ', name: '通富微电', market: 'CN', industry: 'semiconductor', segment: 'packaging',
      direction: 'bull', score: 25, mechanism: '假设部分订单转向本地封测。', perspectives: ['industry'],
      watch: '后续订单披露',
    }],
    bearish: [{
      ticker: '002119.SZ', name: '康强电子', direction: 'bear', score: -20, mechanism: '假设设备交付延迟。',
    }],
    lowConfidence: [{
      assumption: '供货方可能提前备货。', why: '尚无公开依据。', watch: '存货披露', note: '未证实，不进入公司排序',
    }],
    falsifiers: ['限制撤销。'],
    openQuestions: ['限制何时生效？'],
    dataGaps: ['缺少新订单数据。'],
    disclaimers: ['仅为测试情景。'],
  }
}

const errorCode = code => error => error instanceof SlError && error.code === code

const verificationPlan = {
  question: '新增限制是否覆盖公司实际交付的设备型号？',
  source: '拟查主管部门公开的受限型号清单，以及公司已披露的产品目录。',
  timing: '正式清单发布当日核对。',
  overturn: '若受限型号与公司交付型号无重叠，撤回交付延迟的判断。',
}

test('首要核验卡经正式提交、宿主回执、客户端及历史保留四项待查信息', async () => {
  const result = fixture()
  const prompt = buildPredictionPrompt(result.event, result.request_id)
  assert.match(prompt, /填写单一对象 verificationPlan/)
  assert.match(prompt, /source 写拟查的发布机构/)
  assert.match(prompt, /拟查来源仍属待办/)
  result.verificationPlan = { ...verificationPlan, timing: ' ' + verificationPlan.timing, privateMemo: '不应进入回执' }
  const receipt = await tool.execute({ result })
  const meta = tool.output.presentationMeta({ result }, receipt)
  assert.deepEqual(meta.verificationPlan, verificationPlan)
  meta.verificationPlan.extra = '混合版本的附加字段'
  const client = readResultMeta(meta, receipt.request_id)
  assert.deepEqual(client.verificationPlan, verificationPlan)
  meta.verificationPlan.question = '随后改动回执对象'
  assert.equal(client.verificationPlan.question, verificationPlan.question)
  assert.equal(client.bullish[0].evidence, undefined)
  const storage = new Map()
  const store = createHistoryStore({ getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) })
  const record = store.add({ fullResult: client })
  assert.deepEqual(store.get(record.id).fullResult.verificationPlan, verificationPlan)
})

test('新提交若附卡须四项完整，缺卡的旧报告和带残缺卡的旧回执仍可读', async () => {
  const result = fixture()
  const legacy = await tool.execute({ result })
  const meta = tool.output.presentationMeta({ result }, legacy)
  assert.ok(!Object.hasOwn(meta, 'verificationPlan'))
  assert.ok(!Object.hasOwn(readResultMeta(meta, legacy.request_id), 'verificationPlan'))
  for (const value of [null, [], [verificationPlan], {}, { ...verificationPlan, source: undefined },
    { ...verificationPlan, timing: '　 ' }, { ...verificationPlan, question: 123 },
    { ...verificationPlan, source: '？？' }, { ...verificationPlan, overturn: '核'.repeat(301) }]) {
    const invalid = { ...result, verificationPlan: value }
    await assert.rejects(tool.execute({ result: invalid }), e => e.code === 'EP_VALIDATION' && /verificationPlan/.test(e.message))
    const restored = readResultMeta({ ...meta, verificationPlan: value }, legacy.request_id)
    assert.equal(restored.summary.overall, result.summary.overall)
    assert.ok(!Object.hasOwn(restored, 'verificationPlan'))
  }
  assert.ok(validateSubmission({ ...result, verificationPlan: { ...verificationPlan, question: '核'.repeat(300) } }).ok)
})

test('三个月的明确研究期限约束新报告，旧报告保留原来的45天', async () => {
  const result = fixture()
  result.event = '资料截至日：2026-08-21\n假设某主产区暴雨导致生猪跨省调运中断一周，但省内主要屠宰场仍正常采购。目前没有受影响省份名单。请判断牧原股份未来三个月的经营影响，以及哪项事实足以推翻判断。'
  result.summary = { overall: '经营影响可能在2–4周内消退，三个月的累计影响取决于能否补回出栏。', horizonDays: 45, confidence: 'low' }
  result.bullish = []
  result.bearish = []
  const prompt = buildPredictionPrompt(result.event, result.request_id)
  assert.match(prompt, /summary\.horizonDays 必须填写整数 90/)
  assert.match(prompt, /截至第 90 天/)
  assert.match(prompt, /horizonDays: 90,/)
  await assert.rejects(tool.execute({ result }), e => e.code === 'EP_VALIDATION' &&
    /研究窗口为 90 天/.test(e.message) && /实际为 45 天/.test(e.message))

  const saved = JSON.stringify([{ id: 'prior', createdAt: '2026-11-26T00:00:00Z', event: result.event, fullResult: result }])
  const store = createHistoryStore({ getItem: () => saved, setItem: () => assert.fail('读取不应改写旧报告') })
  assert.equal(store.get('prior').fullResult.summary.horizonDays, 45)
  result.summary.horizonDays = 90
  assert.deepEqual(await tool.execute({ result }), { ok: true, request_id: result.request_id, researchCutoff: '2026-08-21' })
})

test('资料截至日仅由明确资料标签设定，不会从事件中一般日期推断', () => {
  assert.equal(researchCutoff('公司截至2024年7月1日实现营业收入增长，2024-08-01披露。'), null)
  assert.equal(researchCutoff('截至2024年7月1日，主产区运输恢复。'), null)
  assert.equal(researchCutoff('资料截至日：2024-07-01\n假设行业供给收紧。'), '2024-07-01')
  assert.equal(researchCutoff('按资料截至2024年7月1日回看；资料截止日期为 2024-07-01。'), '2024-07-01')
  assert.equal(researchCutoff('资料截至日：2024年2月29日'), '2024-02-29')
  for (const value of ['2023-02-29', '2024年13月1日', '2024-04-31', '2024-07', '2024-07-011', '待定']) {
    assert.throws(() => researchCutoff('资料截至日：' + value), /资料截至日无效/)
  }
  assert.throws(() => researchCutoff('资料截至日：2024-07-01\n资料截至2024年7月2日'), /资料截至日冲突/)
  assert.throws(() => researchCutoff('资料截至日：2999-01-01'), /不能晚于今天/)
})

test('历史回看按披露日逐条校验含当日，允许有缺口的空榜，旧历史仍可读取', async () => {
  const result = fixture()
  result.event = '资料截至日：2024-07-01\n' + result.event
  result.bearish = []
  const row = result.bullish[0]
  row.evidence = [{ ...testEvidence(), date: '2024-07-01' }]
  assert.equal(validateSubmission(result).ok, true)
  row.evidence.push({ ...testEvidence(), date: '2024-07-02' })
  assert.equal(validateResult(result).ok, true)
  await assert.rejects(tool.execute({ result }), e => e.code === 'EP_VALIDATION' && /evidence.date 晚于资料截至日 2024-07-01/.test(e.message))
  row.evidence = [{ ...testEvidence(), source: '公开资料', date: '2024-07-01' }]
  await assert.rejects(tool.execute({ result }), e => /缺少截至 2024-07-01 已公开且可定位/.test(e.message))
  result.bullish = []
  result.dataGaps = []
  await assert.rejects(tool.execute({ result }), e => e.code === 'EP_VALIDATION' && /dataGaps/.test(e.message))
  result.dataGaps = ['当时可得材料中缺少能定位到这家公司的披露。']
  assert.equal((await tool.execute({ result })).ok, true)
  result.bullish = [{ ...row, ticker: 'OUTSIDE', name: '回放样例', needsVerify: true, verifyReason: '不在旧候选范围。',
    evidence: [{ ...testEvidence(), date: '2024-06-30' }] }]
  await assert.rejects(tool.execute({ result }), e => e.code === 'EP_UNIVERSE' && /合格公司候选/.test(e.message))
  const prompt = buildPredictionPrompt(result.event, result.request_id)
  assert.ok(prompt.includes('历史回看，资料截至日为 2024-07-01') && prompt.includes('并非当年实际发布的预测'))
  result.event = '资料截至日：2024-02-30。'
  await assert.rejects(tool.execute({ result }), e => e.code === 'EP_VALIDATION' && /资料截至日无效/.test(e.message))
})

test('降息桌面案例的六个中文市场正确提交，回执及历史一律为标准码', async () => {
  const result = fixture()
  result.event = '假设美联储意外降息 50 个基点，哪些行业会先受到影响？'
  result.bearish = []
  result.bullish = [
    ['600547.SH', '山东黄金', 'A股'], ['600489.SH', '中金黄金', 'A股'], ['NEM', '纽蒙特', '美股'],
    ['601069.SH', '西部黄金', 'A股'], ['000975.SZ', '山金国际', 'A股'], ['601899.SH', '紫金矿业', 'A股'],
  ].map(([ticker, name, market]) => ({ ticker, name, market, direction: 'bull', score: 25, mechanism: '仅作市场字段兼容性测试。' }))
  const original = structuredClone(result)
  assert.equal(validateResult(result).ok, false)
  const receipt = await tool.execute({ result })
  const meta = tool.output.presentationMeta({ result }, receipt)
  const client = readResultMeta(meta, receipt.request_id)
  const storage = new Map()
  const store = createHistoryStore({ getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) })
  const record = store.add({ fullResult: client })
  assert.deepEqual(store.get(record.id).fullResult.bullish.map(row => row.market), ['CN', 'CN', 'US', 'CN', 'CN', 'CN'])
  assert.deepEqual(original, result)
})

test('中文港、台、韩市场对齐真实代码；错市场、错名称和不受支持字段仍拒绝', async () => {
  const result = fixture()
  result.event = '01385.HK、2330.TW、000660.KS 披露设备扩产计划。'
  result.bullish = []
  const template = result.bearish[0]
  result.bearish = [
    ['01385.HK', '复旦微电（H股）', ' 港股 '], ['2330.TW', '台积电', '台股'], ['000660.KS', 'SK海力士', '韩股'],
  ].map(([ticker, name, market]) => ({ ...template, ticker, name, market }))
  const receipt = await tool.execute({ result })
  const meta = tool.output.presentationMeta({ result }, receipt)
  assert.deepEqual(meta.bearish.map(row => row.market), ['HK', 'TW', 'KR'])
  result.bearish[0].market = 'A股'
  await assert.rejects(tool.execute({ result }), errorCode('EP_UNIVERSE'))
  result.bearish[0].market = '港股'
  result.bearish[0].name = '错配名称'
  await assert.rejects(tool.execute({ result }), errorCode('EP_UNIVERSE'))
  result.bearish[0].market = '海外'
  await assert.rejects(tool.execute({ result }), error =>
    error.code === 'EP_VALIDATION' && error.message.includes('bearish[0].market') && error.message.includes('CN/HK/US/TW/KR'))
})

test('完整合法结果返回回执，展示元数据仅含契约字段', async () => {
  const expected = fixture()
  const result = structuredClone(expected)
  for (const object of [result, result.summary, result.perspectives[0], result.bullish[0], result.bearish[0], result.lowConfidence[0]]) {
    object.privateMemo = '仅供内部使用'
  }
  result.requestId = 'untrusted_alias'

  const receipt = await tool.execute({ result })
  assert.deepEqual(receipt, { ok: true, request_id: expected.request_id })
  const meta = tool.output.presentationMeta({ result }, receipt)
  assert.equal(meta.macroRegime?.snapshotId, '2026-W48')
  assert.equal(meta.macroRegime?.asOf, '2026-11-27')
  const { macroRegime: _macroRegime, ...metaWithoutMacro } = meta
  assert.deepEqual(metaWithoutMacro, {
    kind: 'event-predict/result@1',
    requestId: expected.request_id,
    ...expected,
    bullish: expected.bullish.map(row => ({
      ...row,
      regimeAlignment: 'headwind',
      regimeReason: '综合流动性分 -5.5 ≤ -5，久期成长类多头面临流动性与估值逆风',
      multipleCap: 0,
      crowdedBeforeEvent: true,
    })),
    bearish: expected.bearish.map(row => ({
      ...row,
      regimeAlignment: 'tailwind',
      regimeReason: '综合流动性分 -5.5 ≤ -5，流动性收紧对高估值成长空头构成顺风',
      multipleCap: 0,
      crowdedBeforeEvent: true,
    })),
  })
})

test('更换事件后重新扫描，拒绝只在原事件宇宙中的公司', async () => {
  const result = fixture()
  await tool.execute({ result })
  result.event = '假设公园延长开放时间。'
  await assert.rejects(tool.execute({ result }), errorCode('EP_UNIVERSE'))
})

test('已展示候选标记 needsVerify 并给出理由时接受并保留标记', async () => {
  const result = fixture()
  Object.assign(result.bearish[0], {
    needsVerify: true, verifyReason: '尚需核实该公司订单是否受限。',
  })
  const receipt = await tool.execute({ result })
  assert.deepEqual(receipt, { ok: true, request_id: result.request_id })
  assert.deepEqual(tool.output.presentationMeta({ result }, receipt).bearish, result.bearish.map(row => ({
    ...row,
    regimeAlignment: 'tailwind',
    regimeReason: '综合流动性分 -5.5 ≤ -5，流动性收紧对高估值成长空头构成顺风',
    multipleCap: 0,
    crowdedBeforeEvent: true,
  })))
})

test('needsVerify 缺少 verifyReason 时拒绝', async () => {
  const result = fixture()
  Object.assign(result.bearish[0], { needsVerify: true })
  await assert.rejects(tool.execute({ result }), errorCode('EP_UNIVERSE'))
})

for (const side of ['bullish', 'bearish']) {
  test(side + ' 引用阴谋论视角时拒绝', async () => {
    const result = fixture()
    result[side][0].perspectives = ['industry', 'conspiracy']
    await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  })
}

test('缺少内部 request_id 时拒绝，requestId 不能代替它', async () => {
  const result = fixture()
  result.requestId = result.request_id
  delete result.request_id
  await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
})

test('将结果字段平铺在工具参数外层时拒绝', async () => {
  await assert.rejects(tool.execute(fixture()), errorCode('SL_ARGS'))
})

const testEvidence = () => ({
  source: '测试样本文件《公司业务分部》第二页',
  date: '2025-04-16',
  detail: '仅测试用。样本文档列出受限制设备在测试公司封装产线中的使用量。',
  scope: 'exposure',
})

function toolWithTestFiling(result, source) {
  const candidates = [...result.bullish, ...result.bearish].map(row => ({ ticker: row.ticker, name: row.name,
    market: row.market, source: { companyTicker: row.ticker, publishedAt: '2025-04-16', ...source } }))
  return makeResultTool({ scan: async () => ({ candidates }) })
}

for (const changes of [{ name: '名称错配测试' }, { market: 'US' }, { name: '名称错配测试', needsVerify: true, verifyReason: '主体待核验' }]) {
  test('核对代码对应的名称和市场 ' + JSON.stringify(changes), async () => {
    const result = fixture()
    Object.assign(result.bullish[0], changes)
    await assert.rejects(tool.execute({ result }), errorCode('EP_UNIVERSE'))
  })
}

test('拒绝同一代码榜内或跨榜重复；旧历史仍可查看', async () => {
  for (const sameSide of [true, false]) {
    const result = fixture()
    const row = { ...result.bullish[0], ticker: result.bullish[0].ticker.toLowerCase() }
    if (sameSide) result.bullish.push(row)
    else result.bearish = [{ ...row, direction: 'bear', score: -25 }]
    assert.equal(validateResult(result).ok, true)
    await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  }
})

test('缺证的强冲击可作条件观察，须有观察项、缺口与失效条件', async () => {
  const result = fixture()
  const row = result.bullish[0]
  row.confidence = 'low'
  assert.equal((await tool.execute({ result })).ok, true)
  row.score = 70
  assert.equal(validateResult(result).ok, true)
  assert.equal((await tool.execute({ result })).ok, true)
  assert.equal(isObservationImpact(row), true)
  result.dataGaps = []
  await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  result.dataGaps = ['欠缺公司实际订单数据。']
  result.falsifiers = []
  await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  row.score = 25
  row.confidence = 'high'
  await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  result.summary.confidence = 'high'
  delete row.confidence
  await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
})

test('公司来源、公开日期、支持事实及观察项随高置信结果回显', async () => {
  const result = fixture()
  result.bearish = []
  const tool = toolWithTestFiling(result, { document: '测试样本文件《公司业务分部》', page: 2 })
  result.dataGaps = []
  result.summary.confidence = 'high'
  Object.assign(result.bullish[0], { evidence: [{ ...testEvidence(), privateMemo: '内部备注' }], confidence: 'high', score: 80 })
  const receipt = await tool.execute({ result })
  const row = tool.output.presentationMeta({ result }, receipt).bullish[0]
  assert.deepEqual(row.evidence, [testEvidence()])
  assert.equal(row.confidence, 'high')
  assert.equal(isObservationImpact(row), false)
  result.dataGaps.push('现有材料未列出下周的逐日变动。')
  await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  result.summary.confidenceRationale = '样例假设全年敞口已锁定，逐日变动只影响确认节奏。'
  const revised = await tool.execute({ result })
  assert.equal(tool.output.presentationMeta({ result }, revised).summary.confidenceRationale, result.summary.confidenceRationale)
  result.dataGaps = []
  delete result.bullish[0].watch
  await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
})

test('业务归类与未区分范围的资料只支持条件观察', async () => {
  const result = fixture()
  const row = result.bullish[0]
  for (const scope of ['business', undefined]) {
    const evidence = testEvidence()
    if (scope === undefined) delete evidence.scope
    else evidence.scope = scope
    evidence.detail = '测试公司经营封测业务。'
    row.evidence = [evidence]
    row.confidence = 'high'
    assert.equal(isObservationImpact(row), true)
    await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
    row.confidence = 'low'
    assert.equal((await tool.execute({ result })).ok, true)
  }
})

test('公司敞口需可定位到原文，旧引用保留，原文 URL 与定位信息回显', async () => {
  const result = fixture()
  const row = result.bullish[0]
  row.confidence = 'medium'
  for (const source of ['公开资料', '公开资料：第12页', '公司公告', 'https://example.org/']) {
    row.evidence = [{ ...testEvidence(), source }]
    assert.equal(validateResult(result).ok, true)
    assert.equal(isObservationImpact(row), true)
    await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  }
  for (const [fields, filing] of [
    [{ source: '测试样本文件《公司业务分部》第二页' }, { document: '测试样本文件《公司业务分部》', page: 2 }],
    [{ source: '样例财报 https://example.org/report.pdf 第 12 页' }, { url: 'https://example.org/report.pdf', page: 12 }],
    [{ source: '样例公司2025年报', locator: '分部经营，第 21 页' }, { document: '样例公司2025年报', page: 21 }],
    [{ source: '样例公司2025年报', url: 'https://example.org/annual.pdf', locator: '经营情况' }, { url: 'https://example.org/annual.pdf', section: '经营情况' }],
  ]) {
    row.evidence = [{ ...testEvidence(), ...fields }]
    assert.equal(isObservationImpact(row), false)
    const matched = toolWithTestFiling(result, filing)
    const receipt = await matched.execute({ result })
    assert.deepEqual(matched.output.presentationMeta({ result }, receipt).bullish[0].evidence, row.evidence)
  }
  for (const url of ['javascript:void(0)', 'ftp://example.org/doc', 'https://example.org/doc 第 12 页', 'https://user:pwd@example.org/file']) {
    row.evidence = [{ ...testEvidence(), url }]
    await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  }
})

test('证据拒绝空白、无效或未来日期', async () => {
  for (const changes of [{ detail: '  ' }, { source: ' ' }, { date: '2025-02-29' }, { date: '2999-01-01' }]) {
    const result = fixture()
    result.bullish[0].evidence = [{ ...testEvidence(), ...changes }]
    await assert.rejects(tool.execute({ result }), errorCode('EP_VALIDATION'))
  }
})

test('未证实视角锚定低置信，展示回执与排序隔离', async () => {
  const result = fixture()
  const speculative = result.perspectives.find(item => item.id === 'conspiracy')
  Object.assign(speculative, { confidence: 'high', mechanisms: ['仅测试'], affectedTickers: ['002156.SZ'] })
  const receipt = await tool.execute({ result })
  const meta = tool.output.presentationMeta({ result }, receipt)
  const shown = meta.perspectives.find(item => item.id === 'conspiracy')
  assert.equal(shown.confidence, 'low')
  assert.deepEqual(shown.affectedTickers, [])
  assert.deepEqual(shown.mechanisms, [])
  assert.deepEqual(meta.lowConfidence, result.lowConfidence)
})

test('历史排名每条引文都必须是扫描实际提供给该公司的同日原文', async () => {
  const result = fixture()
  result.event = '资料截至日：2026-03-27\n假设美联储降息'
  result.bearish = []
  const row = result.bullish[0] = {
    ticker: '600547.SH', name: '山东黄金', direction: 'bull', score: 20,
    mechanism: '若实际利率走低，黄金生产业务的敏感度有待验证。',
  }
  const original = 'https://static.cninfo.com.cn/finalpage/2026-03-27/1225035639.PDF'
  const evidence = { source: '山东黄金2025年报', date: '2026-03-27', detail: '披露黄金生产业务。', scope: 'business' }
  for (const citation of [
    { ...evidence, url: original.replace('static.cninfo.com.cn', 'STATIC.CNINFO.COM.CN:443') + '#page=11' },
    { ...evidence, source: '山东黄金《2025年报》第十一页' },
    { ...evidence, source: '山东黄金年报 ' + original + ' 第11页' },
    { ...evidence, locator: 'P. 11' },
  ]) {
    row.evidence = [citation]
    assert.equal((await tool.execute({ result })).ok, true)
  }
  for (const change of [
    { date: '2026-03-26', url: original }, { url: original.replace('1225035639', '1225036048') },
    { url: original + '?doc=other' }, { url: original, source: '中信证券2025年年报摘要' },
    { url: original, source: '山东黄金 https://example.org/other.pdf' },
    { source: '中信证券《2025年年报摘要》第11页' }, { source: '山东黄金2024年报', locator: '第11页' },
    { locator: '第12页' }, { url: original + '#page=12' },
  ]) {
    row.evidence = [{ ...evidence, url: original }, { ...evidence, ...change }]
    await assert.rejects(tool.execute({ result }), error => error.code === 'EP_VALIDATION' && /600547.SH 第 2 条引文/.test(error.message))
  }
})

test('缺文件标题的历史记录可凭原文 URL 或明确文件标识与定位确认；只有日期及页码仍不足', async () => {
  const result = fixture()
  result.event = '资料截至日：2024-05-01\n假设公司披露影响业务'
  result.bearish = []
  const row = result.bullish[0]
  const source = { companyTicker: row.ticker, publishedAt: '2024-04-30', url: 'https://example.org/filings/1234567890.PDF', page: 9 }
  const resultTool = makeResultTool({ scan: async () => ({ researchCutoff: '2024-05-01', candidates: [{ ...row, source }] }) })
  const base = { date: source.publishedAt, detail: '文件定位用于测试', scope: 'business' }
  for (const entry of [
    { source: '公司原文', url: source.url },
    { source: '资料编号1234567890', locator: '第9页' },
  ]) {
    row.evidence = [{ ...base, ...entry }]
    assert.equal((await resultTool.execute({ result })).ok, true)
  }
  for (const title of ['资料编号12345678901', '随意文件标题', '行业统计']) {
    row.evidence = [{ ...base, source: title, locator: '第9页' }]
    await assert.rejects(resultTool.execute({ result }), /文件名或定位/)
  }
  delete source.url
  delete source.page
  source.section = 'Form 10-K, Item 1. Business'
  row.evidence = [{ ...base, source: 'Form 10-K 年报', locator: 'Item 1. Business' }]
  assert.equal((await resultTool.execute({ result })).ok, true)
  row.evidence[0].locator = 'Item 10'
  await assert.rejects(resultTool.execute({ result }), /文件名或定位/)
})

test('真实设备审批情景的 442 条覆盖中只可在展示的 15 个候选内署名', async () => {
  const result = fixture()
  result.event = '先进半导体设备出口审批收紧'
  const scan = await registered.get('event_predict_scan').execute({ event: result.event, request_id: result.request_id })
  assert.equal(scan.companies.length, 442)
  assert.equal(scan.candidates.length, 15)
  const outside = scan.companies.find(row => row.ticker === '000948.SZ')
  assert.equal(outside.name, '南天信息')
  assert.ok(!scan.candidates.some(c => c.ticker === outside.ticker || c.otherListings?.some(l => l.ticker === outside.ticker)))
  result.bearish = []
  const visible = scan.candidates[0]
  const entry = { ticker: visible.ticker, name: visible.name, market: visible.market,
    direction: 'bull', score: 20, mechanism: '实际设备需求仍待核实。' }
  result.bullish = [entry]
  result.perspectives[1].affectedTickers = [visible.ticker.toLowerCase()]
  assert.equal((await tool.execute({ result })).ok, true)
  for (const side of ['bullish', 'bearish']) {
    for (const pending of [false, true]) {
      const trial = structuredClone(result)
      trial.bullish = []
      trial[side] = [{ ...entry, ticker: outside.ticker, name: outside.name,
        direction: side === 'bullish' ? 'bull' : 'bear', score: side === 'bullish' ? 20 : -20,
        ...(pending ? { needsVerify: true, verifyReason: '原报告希望进一步调查。' } : {}) }]
      assert.equal(readResultMeta({ ...trial, kind: 'event-predict/result@1', requestId: trial.request_id }, trial.request_id)[side][0].ticker, outside.ticker)
      await assert.rejects(tool.execute({ result: trial }), err => err.code === 'EP_UNIVERSE' && err.message.includes(outside.ticker))
    }
  }
  result.bullish = []
  result.perspectives[1].affectedTickers = [outside.ticker]
  await assert.rejects(tool.execute({ result }), err => err.code === 'EP_UNIVERSE' && err.message.includes(outside.ticker))
})

test('普通模式接受扫描明确展示的同发行人其他市场代码，仍核对其正式名称和市场', async () => {
  const result = fixture()
  result.event = '假设美联储意外降息 50 个基点，哪些行业会先受到影响？'
  const scan = await registered.get('event_predict_scan').execute({ event: result.event, request_id: result.request_id })
  const alternate = scan.candidates.find(c => c.ticker === '600547.SH').otherListings.find(l => l.ticker === '01787.HK')
  assert.equal(alternate.name, '山东黄金（H股）')
  result.bullish = [{ ...alternate, direction: 'bull', score: 20, mechanism: '共有的采金业务对金价的经营敏感度待核。' }]
  result.bearish = []
  result.perspectives[1].affectedTickers = [alternate.ticker]
  assert.equal((await tool.execute({ result })).ok, true)
  result.bullish[0].market = 'US'
  await assert.rejects(tool.execute({ result }), err => err.code === 'EP_UNIVERSE' && /市场/.test(err.message))
})

test('新版正式报告的五种论证有独立结论、证据边界和反向观察；旧原文保留', async () => {
  const result = fixture()
  result.request_id = 'ep-r2-verify-perspectives'
  result.event = '资料截至日：2026-08-21\n假设某主产区的生猪跨省调运中断，牧原股份的经营影响待查。'
  result.bullish = []
  result.bearish = []
  result.lowConfidence = []
  const source = 'https://static.cninfo.com.cn/finalpage/2026-08-21/1225485220.PDF'
  const reasons = [
    { supportMode: 'conditional', basis: '题设仅指跨省调运中断，没有指明行政命令。', mechanism: '若为道路中断，车辆绕行能力决定额外时效与费用。', countercase: '若同线路无需绕行且交货仍按期，运输费上升的推断失去依据。' },
    { supportMode: 'documented', sourceRef: source, quote: '屠宰生猪1,723.4万头', basis: '该披露说明公司有实际屠宰业务，仅为全国总量。', mechanism: '只有同地屠宰有剩余容量并接收原外销生猪，才能减轻积压。', countercase: '若当地同业能改道而本公司外销仍折价，销量缓冲无法消除实现价格的影响。' },
    { supportMode: 'insufficient', basis: '没有同时提供区域销售结构和替代配送的同类案例。', countercase: '取得同地历次发运量、同季无中断对照后，可再比较恢复节奏。' },
    { supportMode: 'insufficient', basis: '材料没有可区分人为限制与道路积水的异常观察。', countercase: '若已复通路线仍长期被定向拒运，可对照被拒订单与同路获准订单。' },
    { supportMode: 'conditional', basis: '本省主要屠宰场继续采购，但交易价格仍可能下调。', mechanism: '若下调的实际成交价超过库存和运费节约，营业利润仍可能减少。', countercase: '比较同周未受影响产区；如销量、净成交价和单位成本差均保持原水平，净损失判断减弱。' },
  ]
  const conclusions = ['无法从道路中断确认已出台行政命令。', '全国屠宰业务只能证明潜在渠道，无法断定地区库存能够吸收。', '缺可比样本，暂不估恢复天数。', '现有信息不足以提出异常行为解释。', '省内继续采购仍可能出现净价下降。']
  for (const [i, lens] of result.perspectives.entries()) {
    lens.reasoning = reasons[i]
    lens.narrative = conclusions[i]
    lens.confidence = 'low'
  }
  const receipt = await tool.execute({ result })
  assert.equal(receipt.reasoningProtocol, 'ep-r2')
  const meta = tool.output.presentationMeta({ result }, receipt)
  assert.equal(meta.reasoningProtocol, 'ep-r2')
  const restored = readResultMeta(meta, result.request_id)
  assert.deepEqual(restored.perspectives.map(p => p.reasoning), reasons)
  const saved = JSON.stringify([{ id: 'saved-r2', createdAt: '2026-11-26T00:00:00Z', event: result.event, fullResult: restored }])
  const store = createHistoryStore({ getItem: () => saved, setItem: () => assert.fail('回看不能改写历史') })
  assert.deepEqual(store.get('saved-r2').fullResult.perspectives.map(p => p.reasoning), reasons)
  const reject = async (change, pattern) => {
    const clone = structuredClone(result)
    change(clone, clone.perspectives)
    await assert.rejects(tool.execute({ result: clone }), e => e.code === 'EP_VALIDATION' && pattern.test(e.message))
  }
  await reject((r, p) => { delete p[0].reasoning }, /politics.*reasoning/)
  await reject((r, p) => { p[2].confidence = 'medium' }, /history.*证据不足/)
  await reject((r, p) => { p[2].affectedTickers = ['002714.SZ'] }, /history.*证据不足/)
  await reject((r, p) => { p[0].confidence = 'high' }, /politics.*条件推断/)
  await reject((r, p) => { p[0].reasoning.mechanism = '以实际为准' }, /politics.*reasoning/)
  await reject((r, p) => { p[0].reasoning.countercase = p[0].reasoning.basis }, /重复模板/)
  await reject((r, p) => { p[4].reasoning = p[0].reasoning }, /重复模板/)
  await reject((r, p) => { p[1].reasoning.sourceRef = 'https://example.org/unseen.pdf' }, /sourceRef.*本轮/)
  await reject((r, p) => { p[1].reasoning.quote = '屠宰生猪1,923.4万头' }, /quote.*片段/)
  await reject((r, p) => { p[1].reasoning.quote = '行业平均屠宰量' }, /quote.*片段/)
  await reject((r, p) => { p[1].affectedTickers = ['600547.SH'] }, /其他发行人/)
  await reject((r, p) => { p[2].reasoning = { ...p[0].reasoning, mechanism: '利用往年同季运输时间对照观察此次延期。' } }, /difference/)
  await reject((r, p) => { p[3].affectedTickers = ['002714.SZ'] }, /低置信且不得挂公司/)
  await reject(r => { r.lowConfidence = fixture().lowConfidence }, /lowConfidence 留空/)
  await reject(r => {
    r.event = '牧原股份发生生猪跨省调运中断。'
    r.bearish = [{ ticker: '002714.SZ', name: '牧原股份', direction: 'bear', score: -10, mechanism: '待确认实现成本。', perspectives: ['history'] }]
  }, /不得借用 history/)
  const legacy = fixture()
  assert.equal((await tool.execute({ result: legacy })).reasoningProtocol, undefined)
  const oldView = readResultMeta(tool.output.presentationMeta({ result: legacy }, { ok: true }), legacy.request_id)
  assert.ok(oldView.perspectives.every(p => !Object.hasOwn(p, 'reasoning')))
})

test('三档置信理由均可原文保存600字，超长、输入类型与空泛原因分别可纠正', async () => {
  const result = fixture()
  result.bearish = []
  result.dataGaps = []
  Object.assign(result.bullish[0], { evidence: [testEvidence()], confidence: 'high', score: 80 })
  const host = toolWithTestFiling(result, { document: '测试样本文件《公司业务分部》', page: 2 })
  const sentence = '披露的业务敞口支持这一判断，替代渠道的变化仍须核实。'
  const rationale = ' ' + sentence.repeat(24).slice(0, 597) + '𠮷 '
  assert.equal([...rationale].length, 600)
  for (const confidence of ['low','medium','high']) {
    result.summary.confidence = confidence
    result.summary.confidenceRationale = rationale
    const receipt = await host.execute({result})
    const meta = host.output.presentationMeta({result}, receipt)
    const client = readResultMeta(meta, result.request_id)
    assert.equal(client.summary.confidenceRationale, rationale)
    const storage = new Map()
    const store = createHistoryStore({getItem:key=>storage.get(key), setItem:(key,value)=>storage.set(key,value)})
    const record = store.add({fullResult:client})
    assert.equal(store.get(record.id).fullResult.summary.confidenceRationale, rationale)
    result.summary.confidenceRationale += '。'
    await assert.rejects(host.execute({result}), /实际 601 字，最多 600 字。请缩短/u)
  }
  for(const [input,error] of [[{},/须为文本/u], ['  ',/理由）为空/u], ['待核实。',/只有占位语/u]]) {
    result.summary.confidenceRationale = input
    await assert.rejects(host.execute({result}),error)
  }
})
