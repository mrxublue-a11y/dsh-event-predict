import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject, name } from '../index.js'
import { readResultMeta } from '../src/client/panel/meta.js'
import { exposureExcerptProblem } from '../src/host/historical-evidence.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES } from '../src/shared/contract.js'

test('普通模式拒绝在东瑞股份名下引用牧原的文件；真实归属、条件观察和原报告读取各自保留', async () => {
  const tools = []
  apply({ tools: { register: tool => tools.push(tool) } })
  const [scanTool, resultTool] = tools
  const event = '假设主产区暴雨使生猪跨省运输受阻一周，哪些公司可能受影响？'
  const scan = await scanTool.execute({ event })
  const target = scan.candidates.find(row => row.name === '东瑞股份')
  const peer = scan.candidates.find(row => row.name === '牧原股份')
  assert.equal(exposureExcerptProblem({ scope: 'exposure', detail: peer.source.locator }, peer), null)
  assert.match(exposureExcerptProblem({ scope: 'exposure', detail: '原文明确表示本次路线全部受灾' }, peer), /摘录/)
  const quote = company => ({ scope: 'exposure', source: company.name + company.source.document, date: company.source.publishedAt,
    url: company.source.url, locator: '第' + company.source.page + '页', detail: company.source.locator })
  const row = { ticker: target.ticker, name: target.name, market: target.market, direction: 'bear', score: -10,
    confidence: 'medium', mechanism: '核查样例：原定交付是否经过受阻区域仍待核实。', evidence: [quote(peer)] }
  const report = { event, request_id: 'ordinary-cross-filing', summary: { overall: '引文归属核查。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({ id, title: id, narrative: '资料待核', confidence: 'low' })),
    bullish: [], bearish: [row], lowConfidence: [], falsifiers: ['交货路线与灾区无重叠。'], openQuestions: [], dataGaps: ['缺公司区域敞口。'], disclaimers: [] }
  await assert.rejects(resultTool.execute({ result: report }), /另一家公司.*牧原/)
  row.confidence = 'low'
  row.evidence[0].scope = 'business'
  await assert.rejects(resultTool.execute({ result: report }), /另一家公司.*牧原/)
  row.evidence = [{ ...quote(target), scope: 'business' }]
  assert.equal((await resultTool.execute({ result: report })).ok, true)
  row.evidence = [{ ...quote(target), url: 'https://example.org/unread.pdf', scope: 'exposure' }]
  await assert.rejects(resultTool.execute({ result: report }), /公司敞口需使用本轮可追溯的公司披露/)
  delete row.evidence
  assert.equal((await resultTool.execute({ result: report })).ok, true)
})

test('逐公司披露从公开当天起可用于实际扫描、报告提交与回执', async () => {
  const tools = []
  apply({ tools: { register: tool => tools.push(tool) } }, {})
  const [scanTool, resultTool] = tools
  const event = '假设主产区暴雨持续一周，生猪运输与出栏短期受阻。'
  const current = await scanTool.execute({ event })
  const company = current.candidates.find(row => row.ticker === '002714.SZ')
  assert.ok(company?.source?.publishedAt)
  const { publishedAt, document, url, page, locator } = company.source
  const previous = new Date(Date.parse(publishedAt + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
  const onDate = date => '资料截至日：' + date + '\n' + event
  const before = await scanTool.execute({ event: onDate(previous) })
  assert.ok(!before.candidates.some(row => row.ticker === company.ticker))
  const args = { event: onDate(publishedAt), request_id: 'cutoff-issuer-integration' }
  const scan = await scanTool.execute(args)
  assert.equal(scanTool.output.presentationMeta(args, scan).researchCutoff, publishedAt)
  assert.ok(scan.candidates.some(row => row.ticker === company.ticker))
  const result = {
    ...args,
    summary: { overall: '情景假设会改变出栏节奏，需核实受影响地区。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id, title: PERSPECTIVE_TITLES[id], narrative: '实际区域敞口尚待核实。', confidence: 'low',
    })),
    bullish: [], bearish: [{ ticker: company.ticker, name: company.name, market: company.market,
      direction: 'bear', score: -10, mechanism: '调运受阻可能延迟出栏，经营区域是否重叠待核实。', confidence: 'low',
      evidence: [{ source: company.name + document, date: publishedAt, detail: locator,
        scope: 'business', url, locator: '第' + page + '页' }] }],
    lowConfidence: [], falsifiers: ['养殖基地和主要调运线路均未受影响。'],
    openQuestions: ['受影响线路是否涉及主要养殖场？'], dataGaps: ['缺少本次事件的具体省份与持续时间。'], disclaimers: [],
  }
  const receipt = await resultTool.execute({ result })
  const metadata = resultTool.output.presentationMeta({ result }, receipt)
  assert.equal(metadata.researchCutoff, publishedAt)
  const report = readResultMeta(metadata, args.request_id)
  assert.equal(report.bearish[0].evidence[0].date, publishedAt)
  result.perspectives[1].affectedTickers = ['NOT-IN-SCAN']
  await assert.rejects(resultTool.execute({ result }), /合格公司候选/)
})

test('包入口注册 scan、result，客户端可读取同一请求的结果', async () => {
  assert.equal(name, 'event-predict')
  assert.deepEqual(inject, ['tools'])
  const tools = []
  apply({ tools: { register: tool => tools.push(tool) } }, {})
  assert.deepEqual(tools.map(tool => tool.name), ['event_predict_scan', 'event_predict_result', 'event_predict_perspective'])

  const [scanTool, resultTool] = tools
  const event = '假设半导体设备出口受限。'
  const requestId = 'integration-01'
  const scan = await scanTool.execute({ event, request_id: requestId })
  assert.ok(scan.candidates.length > 0)
  const { ticker, name: companyName } = scan.candidates[0]
  const result = {
    request_id: requestId,
    event,
    summary: { overall: '交付周期可能延长。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id, title: PERSPECTIVE_TITLES[id], narrative: '待验证。', confidence: 'low',
    })),
    bullish: [],
    bearish: [{ ticker, name: companyName, direction: 'bear', score: -1, mechanism: '假设交付延期。' }],
    lowConfidence: [],
    falsifiers: [],
    openQuestions: [],
    dataGaps: [],
    disclaimers: ['集成测试样例。'],
  }
  const receipt = await resultTool.execute({ result })
  assert.deepEqual(receipt, { ok: true, request_id: requestId })
  const meta = resultTool.output.presentationMeta({ result }, receipt)
  const view = readResultMeta(meta, requestId)
  assert.ok(view)
  assert.equal(view.event, event)
  assert.equal(view.macroRegime?.snapshotId, '2026-W48')
  assert.deepEqual(view.bearish, result.bearish.map(row => ({
    ...row,
    regimeAlignment: 'tailwind',
    regimeReason: '综合流动性分 -5.5 ≤ -5，流动性收紧对高估值成长空头构成顺风',
    multipleCap: 0,
    crowdedBeforeEvent: true,
  })))
  assert.equal(readResultMeta(meta, 'unrelated-request'), null)
})
