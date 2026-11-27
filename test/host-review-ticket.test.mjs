import assert from 'node:assert/strict'
import test from 'node:test'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, buildPredictionPrompt } from '../src/shared/contract.js'
import { createReportReview } from '../src/host/report-review.js'
import { makeTool } from '../src/host/tools/event_predict_result.js'
import { apply } from '../index.js'
import { readResultMeta } from '../src/client/panel/meta.js'

const services = { scan: async () => ({ candidates: [], researchCutoff: '2024-07-01' }) }
const a = { agent: { id: 'session-a' } }, b = { agent: { id: 'session-b' } }
const review = {
  netDirection: 'undetermined', recoveryBasis: 'unknown',
  upside: '核查恢复运行后积压货物能否补发，减少损失。', downside: '延期客户可能取消订货并要求退款。',
  netTest: '将实际累计外销量、折让及额外成本与未受影响客户同期订单和物流支出对照。',
  recoveryTest: '逐周核对运输时效和在途库存；恢复时点有待验证。', carryover: '终点运力恢复仍会留下已经发生的退款和滞期费用。',
  samePremiseFalsifier: '仍仅断运一周，若企业以其他渠道足量交付且没有额外费用，则撤回交付受损的判断。',
}
function draft(id = 'ep-r3-example') {
  return {
    request_id: id, event: '资料截至日：2024-07-01\n假设运输中断一周，判断企业经营影响。',
    summary: { overall: '物流恢复并不代表订单累计损失已经回补。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({ id, title: PERSPECTIVE_TITLES[id], narrative: PERSPECTIVE_TITLES[id] + '缺少与本次事件有关的外部记录。',
      confidence: 'low', mechanisms: [], affectedTickers: [], reasoning: { supportMode: 'insufficient', basis: PERSPECTIVE_TITLES[id] + '缺乏独立来源。',
        countercase: PERSPECTIVE_TITLES[id] + '需要核实前后两期可比记录。' } })),
    bullish: [], bearish: [], lowConfidence: [], falsifiers: ['若当地订单均已准时足量交付，撤回其交付受损推断。'],
    openQuestions: ['哪些地区可能受影响？'], dataGaps: ['未披露当地销售敞口。'], disclaimers: ['历史重建练习。'],
  }
}
function compact(report, ticket, extra = {}) {
  return { result: { request_id: report.request_id, event: report.event, logicReview: { ...review, ticket, ...extra } } }
}

test('草稿成功但不发布；精简修订用完整材料重新校验，最终回执自身足以重放', async () => {
  const tool = makeTool(services)
  const report = draft()
  const args = { result: report }
  const first = await tool.execute(args, a)
  assert.equal(first.ok, false)
  assert.equal(first.stage, 'review')
  assert.deepEqual(await tool.execute(args, a), first)
  const draftMeta = tool.output.presentationMeta(args, first)
  assert.equal(draftMeta.kind, 'event-predict/review@1')
  assert.equal(draftMeta.summary, undefined)
  assert.ok(first.questions.some(item => item.prompt.includes('当地订单均已准时足量交付')))
  const envelope = JSON.parse(tool.output.render(args, first)[0].text.split('\n').at(-1))
  assert.deepEqual(envelope, { result: { request_id: report.request_id, event: report.event, logicReview: {
    ticket: first.reviewTicket, netDirection: null, upside: null, downside: null, netTest: null,
    recoveryBasis: null, recoveryTest: null, carryover: null, samePremiseFalsifier: null } } })
  await assert.rejects(tool.execute(compact(report, first.reviewTicket, { changes: { summary: { overall: '缺少必要字段' } } }), a), /校验失败/)
  const summary = { ...report.summary, overall: '须核实取消订单和运费，净效应待定。' }
  const second = compact(report, first.reviewTicket, { changes: { summary } })
  const receipt = await tool.execute(second, a)
  assert.equal(receipt.ok, true)
  assert.equal(receipt.stage, 'final')
  assert.equal(receipt.reviewTicket, first.reviewTicket)
  assert.deepEqual(await tool.execute(second, a), receipt)
  // Even after a new Host has no old ticket, presentation reads the saved receipt.
  const meta = makeTool(services).output.presentationMeta(second, structuredClone(receipt))
  assert.equal(meta.kind, 'event-predict/result@1')
  assert.equal(meta.summary.overall, summary.overall)
  assert.equal(meta.perspectives.length, 5)
  assert.equal(meta.event, report.event)
  assert.equal(meta.reviewTicket, first.reviewTicket)
  await assert.rejects(tool.execute(compact(report, first.reviewTicket), a), /另一份最终报告/)
})

test('会话身份由执行宿主提供，票据不可跨请求、原文、会话或 Host 重启沿用', async () => {
  const report = draft(), tool = makeTool(services)
  await assert.rejects(tool.execute({ result: report }), /宿主未提供当前执行会话/)
  const first = await tool.execute({ result: report }, a)
  for (const [candidate,exec] of [[{...report,event:'另一事件'},a],[{...report,request_id:'ep-r3-other'},a],[report,b]]) {
    await assert.rejects(tool.execute(compact(candidate,first.reviewTicket),exec), /票据|原文/)
  }
  await assert.rejects(tool.execute(compact(report, first.reviewTicket, { changes: { request_id:'ep-r3-other' } }), a), /可编辑/)
  const next = makeTool(services)
  await assert.rejects(next.execute(compact(report, first.reviewTicket), a), /重新提交/)
  const replacement = await next.execute({result:report},a)
  assert.notEqual(replacement.reviewTicket, first.reviewTicket)
  const complete = { ...report, logicReview:{...review,ticket:replacement.reviewTicket} }
  assert.equal((await next.execute({result:complete},a)).stage,'final')
})

test('临时草稿数量和存活时间有界；过期后可完全重新发起', async () => {
  let time = 1000
  const tool = makeTool(services, createReportReview({ capacity:1, ttlMs:80, now:()=>time }))
  const one=draft('ep-r3-one'), two=draft('ep-r3-two')
  const first=await tool.execute({result:one},a)
  const second=await tool.execute({result:two},a)
  await assert.rejects(tool.execute(compact(one,first.reviewTicket),a), /没有这张有效复核票据/)
  time += 100
  await assert.rejects(tool.execute(compact(two,second.reviewTicket),a), /没有这张有效复核票据/)
  const again=await tool.execute({result:two},a)
  assert.notEqual(again.reviewTicket,second.reviewTicket)
})

test('专用研究会话的终稿和未解决回执结束本轮；中间草稿及其他会话由调用方继续控制', async () => {
  for (const unresolved of [true, false]) for (const dedicated of [true, false]) {
    let concluded = 0
    const exec = { agent: { id: dedicated ? 'session-event-predict-123' : 'ordinary-conversation' }, concludeTurn: () => concluded++ }
    const report = draft('ep-r3-terminal')
    const tool = makeTool(services)
    const initial = await tool.execute({ result: report }, exec)
    assert.equal(concluded, 0)
    const args = compact(report, initial.reviewTicket, unresolved ? { recoveryBasis: null } : {})
    if (unresolved) for (let i = 0; i < 2; i++) await assert.rejects(tool.execute(args, exec))
    const outcome = await tool.execute(args, exec)
    assert.equal(outcome.stage, unresolved ? 'unresolved' : 'final')
    assert.equal(concluded, dedicated ? 1 : 0)
  }
})

test('两个并发复核仅能签收一份，重试同一修订回执稳定', async () => {
  const tool = makeTool(services), report = draft('ep-r3-parallel')
  const requests = await Promise.all([tool.execute({ result: report }, a), tool.execute({ result: report }, a)])
  assert.equal(requests[0].reviewTicket, requests[1].reviewTicket)
  const submits = ['待查客户承运发票。','待查运费结算记录。'].map(overall => compact(report, requests[0].reviewTicket, {
    changes: { summary: { ...report.summary, overall } },
  }))
  const answers = await Promise.allSettled(submits.map(args => tool.execute(args, a)))
  assert.equal(answers.filter(answer => answer.status === 'fulfilled').length, 1)
  const first = answers.findIndex(answer => answer.status === 'fulfilled')
  assert.deepEqual(await tool.execute(submits[first], a), answers[first].value)
})

test('模型把修订清单放在报告层时按修订签收；拒绝冲突的双重清单和改写原问题', async () => {
  const report = draft('ep-r3-native-changes')
  const tool = makeTool(services)
  const first = await tool.execute({ result: report }, a)
  const changes = { summary: { ...report.summary, overall: '实际交付成本须在客户结算后确认。' } }
  const logicReview = { ...review, ticket: first.reviewTicket }
  await assert.rejects(tool.execute({ result: { ...report, changes, logicReview: { ...logicReview, changes } } }, a), /两处 changes/)
  await assert.rejects(tool.execute({ result: { ...report, logicReview, changes: { event: '改题' } } }, a), /可编辑/)
  const receipt = await tool.execute({ result: { ...report, logicReview, changes } }, a)
  assert.equal(receipt.report.summary.overall, changes.summary.overall)
  assert.deepEqual(await tool.execute(compact(report, first.reviewTicket, { changes }), a), receipt)
})

test('精简修订可单独替换一个完整视角，缺字段、重复或陌生视角会被退回', async () => {
  const report = draft('ep-r3-lens-patch')
  const tool = makeTool(services)
  const first = await tool.execute({ result: report }, a)
  const replace = perspectives => tool.execute(compact(report, first.reviewTicket, { changes: { perspectives } }), a)
  const lens = { ...report.perspectives[0], narrative: '事件期间须核对运单与公司销售区域能否对应。' }
  await assert.rejects(replace([{ id: lens.id }]), /视角格式错误/)
  await assert.rejects(replace([lens, lens]), /唯一 id/)
  await assert.rejects(replace([{ ...lens, id: 'unknown' }]), /唯一 id/)
  const final = await replace([lens])
  assert.equal(final.report.perspectives.length, 5)
  assert.equal(final.report.perspectives[0].narrative, lens.narrative)
  assert.equal(final.report.perspectives[1].narrative, report.perspectives[1].narrative)
  assert.deepEqual(await replace({ [lens.id]: lens }), final)
})

test('有公司具体合同敞口与经营条件时，实际登记的工具可以签收非空条件利好榜', async () => {
  const tools = new Map()
  apply({ tools: { register: tool => tools.set(tool.name, tool) } })
  const result = draft('ep-r3-conditional-contract')
  const exposureQuote = '牧原股份已与甲省客户签订新增生猪销售合同'
  result.event = '假设' + exposureQuote + '，未来三个月按原定价额外交付5%，新增价款高于新增养殖和配送成本，其他客户交付量维持原计划，现有产能足够。请判断牧原股份的经营影响。'
  result.summary.overall = '按题设，新合同如能交付验收且不挤占其他客户，将增加商品猪外销收入与贡献利润。'
  const industry = result.perspectives.find(p => p.id === 'industry')
  industry.narrative = '新增外部合同收入需要实际交付和确认；自身产能和单位新增成本决定增量利润。'
  industry.reasoning = { supportMode: 'conditional', basis: '题设指定公司、客户地区与新增合同，并明确价格及成本条件。',
    mechanism: '实际交付、客户验收且足额收款后，有正贡献的新增外销量才兑现为利润。', countercase: '原条件内客户延迟验收会使三个月窗口内确认量不足。' }
  industry.affectedTickers = ['002714.SZ']
  result.bullish = [{ ticker:'002714.SZ', name:'牧原股份', market:'CN', direction:'bull', score:20,
    confidence:'low', mechanism:'若新增销售能够在窗口内交付验收且不挤占原客户，合同贡献利润将增加。',
    perspectives:['industry'], needsVerify:true, verifyReason:'输入为假设，需验收记录和实际增量成本核对。', watch:'核对客户验收量及向外部客户的实际发票。' }]
  const scan = await tools.get('event_predict_scan').execute({ event:result.event, request_id:result.request_id },a)
  assert.ok(scan.candidates.some(company => company.ticker === '002714.SZ'))
  const tool = tools.get('event_predict_result')
  const initial = await tool.execute({result},a)
  const args = compact(result, initial.reviewTicket, { netDirection:'conditional', exposureQuote,
    upside:'若客户在观察窗内实际验收，相同单价下新增对外销量产生正的贡献利润。',
    downside:'客户推迟到期验收可能让本期新增收入低于合同金额。',
    netTest:'比较原计划与实际新增验收量、第三方确认收入和新增成本，扣除任何替代原订单的份额。',
    recoveryTest:'核对客户实际验收日期及延期提货量，不预设交付时长。',
    carryover:'延后到下一期确认的收入不能算入本期；已发生的配送成本单独记录。',
    samePremiseFalsifier:'新增合同仍存续而本期全部验收延期，且原客户销量不变，则本期新增收入判断失效。' })
  const accepted = await tool.execute(args,a)
  const displayed = tool.output.presentationMeta(args,accepted)
  assert.equal(accepted.ok,true)
  assert.deepEqual(displayed.bullish.map(row=>[row.ticker,row.score]),[['002714.SZ',20]])
  assert.equal(displayed.logicReview.netDirection,'conditional')
})

test('两家公司可以同轮分列两榜，逐家公司核查自己的假设并保留到展示与历史投影', async () => {
  const tools = new Map()
  apply({ tools: { register: tool => tools.set(tool.name, tool) } })
  const report = draft('ep-r3-two-contracts')
  const quoteA = '牧原股份已与甲省客户签订新增生猪销售合同'
  const quoteB = '东瑞股份拥有当地唯一停运的生猪交付线路'
  report.event = '假设' + quoteA + '，新增销量有正贡献且不挤占原订单。另假设' + quoteB + '，延期交付须赔偿。未来三个月两家经营影响如何？'
  report.summary.overall = '若新增合同能按期交付、延期赔偿由公司承担，两家公司面临相反的合同影响。'
  const industry = report.perspectives.find(p => p.id === 'industry')
  industry.reasoning = { supportMode: 'conditional', basis: '题设分别给定新签合同与停运线路。', mechanism: '新增贡献须随实际交付确认，延期赔付须核对合同。', countercase: '客户延迟验收或免除赔付可使原经营推断失效。' }
  industry.affectedTickers = ['002714.SZ','001201.SZ']
  const base = { market: 'CN', confidence: 'low', perspectives: ['industry'], needsVerify: true,
    watch: '逐周对比合同计划与实际交付量及赔付额。', verifyReason: '需要原合同和实际履约记录。' }
  report.bullish = [{ ...base, ticker: '002714.SZ', name: '牧原股份', direction: 'bull', score: 20, mechanism: '按期实际交付可兑现新增合同贡献。' }]
  report.bearish = [{ ...base, ticker: '001201.SZ', name: '东瑞股份', direction: 'bear', score: -10, mechanism: '若停运造成延期赔偿，需扣除相应成本。' }]
  const tool = tools.get('event_predict_result')
  const first = await tool.execute({ result: report }, a)
  const entries = [{ ticker: '002714.SZ', exposureQuote: quoteA }, { ticker: '001201.SZ', exposureQuote: quoteB }]
  const submit = companyExposures => compact(report, first.reviewTicket, { netDirection: 'conditional', companyExposures })
  await assert.rejects(tool.execute(submit([entries[0]]), a), /001201.SZ 缺少/)
  await assert.rejects(tool.execute(submit([entries[0], { ...entries[1], exposureQuote: quoteA }]), a), /001201.SZ 缺少/)
  await assert.rejects(tool.execute(submit([...entries, { ticker: 'TEST', exposureQuote: quoteA }]), a), /TEST 不是本轮/)
  await assert.rejects(tool.execute(submit([entries[0], entries[0]]), a), /logicReview/)
  const args = submit(entries)
  const accepted = await tool.execute(args, a)
  const displayed = readResultMeta(tool.output.presentationMeta(args, accepted), report.request_id)
  assert.deepEqual(displayed.logicReview.companyExposures, entries)
  assert.deepEqual([...displayed.bullish, ...displayed.bearish].map(row => row.name), ['牧原股份', '东瑞股份'])
})

test('高置信限定于有依据的主要判断，旁支保留低评级；分数与视角数量不构成高置信', async () => {
  const companies = [
    {ticker:'111111.SH', name:'海岬物流', quote:'甲港中转线路承运本公司已签运量，封闭期间须另行租车履约。'},
    {ticker:'222222.SZ', name:'海岚货运', quote:'甲港中转线路用作本公司备用转运通道，实际启用量依客户需求而定。'},
  ]
  const candidates = companies.map((c,i)=>({...c,market:'CN',source:{kind:'issuer-disclosure',companyTicker:c.ticker,
    document:c.name+'运输合同公告',publishedAt:'2024-06-01',page:2,url:'https://example.org/transport-'+i+'.pdf',locator:c.quote}}))
  const report=draft('ep-r3-primary-confidence')
  report.event='假设甲港中转线路封闭一周。请判断海岬物流未来三个月的经营影响。'
  report.summary={overall:'海岬物流仍需履行已签运输义务，替代租车使受影响线路的运输开支增加。海岚货运仅作条件观察。',
    horizonDays:90,confidence:'high',confidenceRationale:'高置信仅限海岬物流已签线路的运输开支。已披露备用履约安排；若核得现有自有运力足以完成订单而不增加租车费，则下调。'}
  report.dataGaps=['备用承运商未公布实际启用量。']
  report.bearish=candidates.map((c,i)=>({ticker:c.ticker,name:c.name,market:'CN',direction:'bear',score:i?-12:-25,
    confidence:i?'low':'high',mechanism:i?'备用运量若实际启用，才可能增加转运费用。':'须以额外租车承担已签运量，运输开支增加。',
    watch:'核对该线路实际运单、租车发票与合同约定的客户补偿。',perspectives:[i?'adversarial':'industry'],
    evidence:[{scope:'exposure',source:c.source.document,locator:'第2页',date:c.source.publishedAt,url:c.source.url,detail:c.source.locator}]}))
  for(const [i,c] of candidates.entries()){
    const p=report.perspectives.find(p=>p.id===(i?'adversarial':'industry'))
    p.affectedTickers=[c.ticker]
    p.confidence=i?'low':'medium'
    p.narrative=i?'备用线路是否被用到仍缺少客户运单。':'已经签约的线路义务可能通过额外租车落实。'
    p.reasoning={supportMode:'documented',basis:c.quote,quote:c.quote,sourceRef:c.source.url,
      mechanism:i?'备用线路启用量决定是否需要额外运输支出。':'既有自有运力如不能替代封闭路段，执行原客户合约将需增加外部租车。',
      countercase:i?'若客户未启用备用线路，相关转运支出判断不成立。':'若客户承担全部改道租车费用，公司净承担费用不会增加。'}
  }
  const host=()=>makeTool({scan:async()=>({candidates})})
  const submit = async candidate => {
    const tool=host()
    const first=await tool.execute({result:candidate},a)
    return tool.execute(compact(candidate,first.reviewTicket,{netDirection:'supported',companyExposures:
      candidate.bearish.map(row=>({ticker:row.ticker,exposureAnchor:'甲港中转线路'}))}),a)
  }
  const accepted=await submit(report)
  assert.equal(accepted.stage,'final')
  assert.deepEqual(accepted.report.bearish.map(row=>[row.confidence,row.score]),[['high',-25],['low',-12]])
  assert.equal(accepted.report.summary.confidenceRationale,report.summary.confidenceRationale)
  for(const change of [
    r=>{r.event+='同时判断海岚货运。'},
    r=>{r.summary.overall='海岬物流和海岚货运均明确受损。'},
    r=>{r.summary.confidenceRationale='两家公司均有不少资料。'},
    r=>{r.perspectives.find(p=>p.id==='industry').confidence='low'},
    r=>{delete r.bearish[0].confidence},
  ]){
    const invalid=structuredClone(report)
    change(invalid)
    await assert.rejects(submit(invalid),e=>e.code==='EP_VALIDATION' && /高置信/.test(e.message))
  }
  const tooBroad=structuredClone(report)
  tooBroad.bearish.pop()
  tooBroad.summary.overall='海岬物流的租车开支上升，因此全行业营业收入必然增长。'
  await assert.rejects(submit(tooBroad),e=>e.code==='EP_VALIDATION' && /同层面/.test(e.message))
  const conflicting=structuredClone(tooBroad)
  conflicting.event+='全行业营业收入不会增长。'
  await assert.rejects(submit(conflicting),e=>e.code==='EP_VALIDATION' && /同层面/.test(e.message))
  tooBroad.summary.overall='全行业营业收入不一定增长。海岬物流直接承担该线路租车费。'
  assert.equal((await submit(tooBroad)).stage,'final')
  tooBroad.summary.overall='不能据此推出全行业营业收入必然增长。海岬物流直接承担该线路租车费。'
  assert.equal((await submit(tooBroad)).stage,'final')
  const omitted=structuredClone(tooBroad)
  omitted.event='甲港中转线路封闭一周。请分别判断海岬物流与海岚货运未来三个月的经营影响。'
  await assert.rejects(submit(omitted),e=>e.code==='EP_UNIVERSE' && /海岚货运/.test(e.message))
  omitted.event='甲港中转线路封闭一周。请以海岚货运为参照，判断海岬物流的运输开支。'
  assert.equal((await submit(omitted)).stage,'final')
  const natural=structuredClone(report)
  natural.summary.confidenceRationale='海岬物流年报说明了改道后的租赁义务；若其他运力已覆盖已签单量，这一经营判断便要调整。'
  assert.equal((await submit(natural)).stage,'final')
  const prompt=buildPredictionPrompt(report.event,report.request_id)
  assert.match(prompt,/高、中、低三档均请在 summary.confidenceRationale/)
  assert.match(prompt,/档位不是命中率/)
  const modest=structuredClone(report)
  modest.summary.confidence='medium'
  delete modest.summary.confidenceRationale
  assert.equal((await submit(modest)).report.summary.confidence,'medium')
  const narrow=structuredClone(report)
  narrow.bearish=[]
  narrow.summary={...narrow.summary,confidence:'low'}
  narrow.perspectives.find(p=>p.id==='industry').confidence='high'
  const tool=host(), first=await tool.execute({result:narrow},a)
  const final=await tool.execute(compact(narrow,first.reviewTicket),a)
  assert.equal(final.report.summary.confidence,'low')
  assert.equal(final.report.perspectives.find(p=>p.id==='industry').confidence,'high')
})
