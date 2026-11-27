import assert from 'node:assert/strict'
import test from 'node:test'
import { logicReviewProblems, logicReviewSourceProblems, readLogicReview, requiresLogicReview } from '../src/shared/logic-review.js'
import { buildPredictionPrompt } from '../src/shared/contract.js'
import { requiresPerspectiveReasoning } from '../src/shared/perspective-reasoning.js'
import { createResultView } from '../src/client/panel/result-view.js'

const priorEvent = '假设某主产区暴雨导致生猪跨省调运中断一周，但省内主要屠宰场仍正常采购。目前没有受影响省份名单。请判断牧原股份未来三个月的经营影响，以及哪项事实足以推翻判断。'
const equipment = '假设某监管机构发布半导体设备出口许可的征求意见稿。正式规则尚未生效，涉及的设备型号和实施日期均未公布。请判断中微公司未来三个月订单和收入可能受到什么影响。'
const r3 = { netDirection: 'undetermined', recoveryBasis: 'unknown',
  upside: '客户消耗现有库存，替代渠道可能补回部分延期交货。',
  downside: '额外仓储和延期交付可能压缩实际毛利。',
  netTest: '对比原合同计划与未受影响客户的实际验收量、成交价和仓储支出。',
  recoveryTest: '观察真实发运是否重新达到中断前同季水平。',
  carryover: '物流恢复也不意味已付运费被退回；只有补运并取得回款后，延期销量才可能补回。',
  samePremiseFalsifier: '在原中断期间，若客户仍按原计划验收且实际支出未变，将推翻利润下降的假设。' }
const view = (overrides = {}) => ({ request_id: 'ep-r3-realistic', event: priorEvent, summary: { overall: '净方向尚待研判。' },
  bullish: [], bearish: [], perspectives: [], logicReview: { ...r3 }, ...overrides })
const errors = r => logicReviewProblems(r).join('。')

test('公布原事故名单是补齐事实，与扩大范围或改变时长分别处理', () => {
  const r = view()
  r.logicReview.changedPremise = '若未来公布受影响省份名单且确认公司基地位于该省，属新增前提的情景更新。'
  assert.match(errors(r), /补齐原情景/)
  r.logicReview.changedPremise = '公布原省份名单是补充事实，不属于新增前提。如果受灾范围扩大到其他省份，可作为另外的情景。'
  assert.deepEqual(logicReviewProblems(r), [])
})

test('R3正式题启用五角与二次复核，旧回执保留原叙述，不伪造复核结构', () => {
  assert.ok(requiresLogicReview('ep-r3-test') && requiresPerspectiveReasoning('ep-r3-test') && requiresPerspectiveReasoning('ep-r2-test'))
  assert.deepEqual(logicReviewProblems({ requestId: 'ep-r2-saved', summary: { overall: '历史原文' } }), [])
  const p = buildPredictionPrompt(equipment, 'ep-r3-test')
  for (const item of ['reviewTicket','stage=review','carryover','samePremiseFalsifier','未生效的政策也可能已引发推迟']) assert.ok(p.includes(item))
  const publicFields = readLogicReview({ ...r3, ticket: 'one-time', changes: { summary: {} }, unknown: 'other' })
  assert.deepEqual(publicFields, r3)
  assert.deepEqual(logicReviewProblems(view()), [])
})

test('原文只有具名问句、未知地区/型号或角色，与明确公司敞口不同；两条真实 R2 失效机制', () => {
  const company = { name: '牧原股份', ticker: '002714.SZ', mechanism: '收入需基于实际出栏与售价。' }
  const r = view({ bearish: [company] })
  assert.match(errors(r), /净方向未定|两边公司榜须为空/)
  r.logicReview.netDirection = 'conditional'
  r.logicReview.exposureQuote = '牧原股份未来三个月的经营影响'
  assert.match(errors(r), /缺少把本事件直接连到公司的敞口/)
  r.event = '假设牧原股份承担受灾省份80%的跨省生猪销售。其他条件不变。'
  r.logicReview.exposureQuote = '牧原股份承担受灾省份80%的跨省生猪销售'
  assert.deepEqual(logicReviewProblems(r), [])
  for (const [event, quote] of [
    ['若牧原股份承担受灾省份80%的跨省销售，有待确认。', '牧原股份承担受灾省份80%的跨省销售'],
    ['牧原股份承担受灾省份80%的跨省销售有待确认。', '牧原股份承担受灾省份80%的跨省销售'],
    ['跨省销售由他人承担。请判断牧原股份的销售敞口。', '跨省销售由他人承担。请判断牧原股份的销售敞口。'],
    ['假设牧原股份承担受灾省份80%的跨省生猪销售。其他条件不变。','牧原股份'],
  ]) assert.match(errors({ ...r, event, logicReview: { ...r.logicReview, exposureQuote: quote } }), /缺少把本事件/)
  r.logicReview.netDirection = 'supported'
  assert.match(errors(r), /仅有题设敞口/)
  const evidenced = view({ event: '假设甲港中转线路关闭。请判断运输公司的经营影响。', bearish: [
    { name: '运输公司', ticker: 'TEST', evidence: [{ scope: 'exposure', detail: '公司全部原料由甲港中转线路运输。' }] }] })
  evidenced.logicReview = { ...r3, netDirection: 'supported', exposureAnchor: '甲港中转线路' }
  assert.deepEqual(logicReviewProblems(evidenced), [])
  evidenced.bearish[0].evidence[0].scope = 'business'
  assert.match(errors(evidenced), /缺少把本事件/)
  const unsupported = view({ event: equipment, verificationPlan: { overturn: '若证实征求意见稿由外国监管机构发布、拟限制其本国设备对华出口，则对中微公司的判断翻转为国产替代需求抬升的温和利好，需改评国内订单与中标数据。' } })
  assert.match(errors(unsupported), /竞争方受限/)
  unsupported.verificationPlan.overturn = '若订单增加即意味着当期收入上升，则调整盈利结论。'
  assert.match(errors(unsupported), /新订单或中标/)
  unsupported.verificationPlan.overturn = '客户下达新增订单只属预期渠道。收入要等履约达到合同确认条件，并与未受影响型号的验收进度比较。'
  unsupported.falsifiers = ['若三个月内正式规则未出台，或最终设备清单不含刻蚀设备，则出口许可对当期订单与收入无直接约束，事件影响趋近于零。']
  assert.match(errors(unsupported), /累计损益接近零/)
})

test('不把没有依据的恢复日和累计近零侧载进任何视角，允许固定节点的观察或反证', () => {
  for (const part of [
    { summary: { overall: '经营影响预计在调运恢复后1–2周内消退。' } },
    { perspectives: [{ narrative: '预计两周恢复常态。' }] },
    { perspectives: [{ reasoning: { mechanism: '影响预计持续两周。' } }] },
    { perspectives: [{ mechanisms: ['冲击可能在两个星期消失。'] }] },
    { falsifiers: ['正式规则未出台，三个月的累计影响趋近于零。'] },
  ]) assert.match(errors(view(part)), /时长缺少对应原文|累计损益接近零/)
  for (const line of ['第14日观察是否恢复。','假若90日末仍未恢复，将推翻快速补货的说法。','截至观察日未见数据。','已实现损失不会自动归零。','不意味着累计影响接近零。']) {
    assert.deepEqual(logicReviewProblems(view({ summary: { overall: line }, falsifiers: [line] })), [], line)
  }
})

test('恢复时长的真实来源应明确过程和时间；来源存在、规模与发表日期不足以支持恢复估计', () => {
  const url = 'https://example.org/public-report.pdf'
  const candidate = { source: { kind: 'issuer-disclosure', url, locator: '此前同线在10天内恢复全部正常发运，并按月披露货运量。' } }
  const r = view({ summary: { overall: '若可比条件成立，预计在10天内恢复。' } })
  r.logicReview = { ...r3, recoveryBasis: 'sourced', recoverySourceRef: url, recoveryQuote: '同线在10天内恢复全部正常发运', recoveryComparability: '运输线路相同，但本次未给铁路备选容量，仅作为条件对照。' }
  assert.deepEqual(logicReviewProblems(r), [])
  assert.deepEqual(logicReviewSourceProblems(r, [candidate]), [])
  assert.match(logicReviewSourceProblems(r, [{ source: { ...candidate.source, locator: '报告期销售商品猪3,861万头。' } }]).join(''), /实际时长/)
  r.summary.overall = '预计在12天内恢复。'
  assert.match(errors(r), /时长缺少对应原文/)
  r.logicReview.recoveryQuote = '报告期销售商品猪3,861万头。'
  assert.match(logicReviewSourceProblems(r, [{ source: { ...candidate.source, locator: r.logicReview.recoveryQuote } }]).join(''), /实际时长/)
})

test('公开界面仅为已完成 R3 的报告展示逐项复核，他代不显示冒名字段', () => {
  const h = (tag, props, ...children) => ({ tag, props, children: children.flat(Infinity) })
  const render = createResultView({ createElement: h })
  const report = { ...view(), requestId: 'ep-r3-realistic', reasoningProtocol: 'ep-r3', summary: {}, lowConfidence: [], openQuestions: [], falsifiers: [], dataGaps: [], disclaimers: [] }
  const before = JSON.stringify(render({ result: { ...report, reasoningProtocol: 'ep-r2' } }))
  assert.ok(!before.includes('经营净影响复核'))
  const after = JSON.stringify(render({ result: report }))
  for (const shown of ['经营净影响复核', '净方向未定', r3.upside,r3.downside,r3.carryover,r3.samePremiseFalsifier]) assert.ok(after.includes(shown), shown)
})

test('原生回合的口径、基线、公报月份、复核日及物流期限不构成经营恢复时长', () => {
  for (const line of [
    '而非把题设的一周当作恢复期。',
    '以“量与价回到事件前参照”认定恢复：牧原月度商品猪销量与销售均价回到2026年6—8月均值或上年同期水平±正常波动带。',
    '观测时点为官方调运恢复公告、2026年9月及10月《生猪销售简报》发布日。',
    '第90天是考察终点而非预计恢复日。',
    '跨省调运中断一周后恢复，但企业的销量、实现售价与毛利能否恢复仍待核实。',
    '待一周物理中断结束，观察后续运输恢复时公司能否补回延期交货。',
    '董事会于11月22日恢复其总裁、首席执行官及董事职务。',
    '11月22日恢复CEO职务，经营影响的持续时间仍不清楚。',
  ]) assert.deepEqual(logicReviewProblems(view({ summary: { overall: line } })), [], line)
  for (const line of [
    '第14日观察签收记录，但经营影响预计在三周内消退。',
    '观测时点是9月月报发布日且预计两周内恢复。',
    '请观察单日价格且供应商说经营恢复需时3 周。',
    '经营净影响将在两周后基本恢复，但第90天才复核成本。',
    '董事会于11月22日恢复其总裁职务，预计经营影响会在两周内消退。',
  ]) assert.match(errors(view({ summary: { overall: line } })), /summary.overall「.+」/, line)
})

test('有真实经营对照及费用拆分的待检验盈亏平衡解释可以保留，改前提或只改称“备择”不足', () => {
  const hypothesis = '备择假说是累计净影响趋近零。'
  const checked = {
    id: 'adversarial', narrative: hypothesis, mechanisms: [], reasoning: {
      supportMode: 'conditional', basis: '这一替代解释尚未证实，须与未受影响地区同周基线比较。',
      mechanism: '比较实际销量与销售收入，拆分额外运费、滞留损耗以及客户补偿，检验升降是否相抵。',
      countercase: '若实收没有增加且公司承担了全部额外运费，零影响解释应被推翻。',
    },
  }
  assert.deepEqual(logicReviewProblems(view({ perspectives: [checked] })), [])
  assert.match(errors(view({ summary: { overall: '备择假说是正式规则未出台，因此事件累计影响趋近零。' } })), /累计损益接近零/)
  assert.match(errors(view({ perspectives: [{ ...checked, narrative: '备择假说是正式规则未出台，因此事件累计影响趋近零。' }] })), /累计损益接近零/)
  assert.match(errors(view({ perspectives: [{ ...checked, reasoning: { supportMode: 'conditional', basis: '目前未证实，需要核查。' } }] })), /累计损益接近零/)
})

test('经营流程时间要与本题披露或条款对应，比较报告日、观察日、未证实假设不能被当作预测', () => {
  const summary = overall => view({ event: equipment, summary: { overall } })
  const draft = '设备收入确认滞后于订单数月，三个月窗口内可能先影响订货。转化需要客户验证与招标周期，通常超过三个月。'
  const result = summary(draft)
  const problem = errors(result)
  assert.match(problem, /经营流程时长缺少依据|经营流程时长缺少对应/)
  assert.ok(problem.includes('订单数月') && problem.includes('超过三个月'))
  for (const text of [
    '设第14天为观察节点，核查当日是否已验收并确认收入。',
    '比较2026年9月与前三个月的订单、验收情况，实际履约周期尚未知。',
    '若本合同的验收耗时超过三个月，则收入可能延后；这只是敏感性假设，须取得客户签收及合同条款核实。',
    '实际收入确认是否滞后于订单数月，目前没有合同原文可核实。',
  ]) assert.deepEqual(logicReviewProblems(summary(text)), [], text)
  const contract = '合同约定该批设备交付后30天内验收'
  assert.deepEqual(logicReviewProblems(view({ event: contract + '。请判断三个月收入。', summary: { overall: contract + '，回款日仍待核对。' } })), [])
  assert.match(errors(view({ event: contract + '吗？', summary: { overall: contract + '。' } })), /经营流程时长/)
  assert.match(errors(view({ event: '请判断未来三个月经营影响。', summary: { overall: '发货后超过三个月才能确认收入。' } })), /经营流程时长/)
  const citation = { supportMode: 'documented', sourceRef: 'https://example.org/warehouse-filing.pdf', quote: '以前同类合同：客户验收通常超过三个月。' }
  const comparable = summary('以前同类合同的客户验收通常超过三个月；本期仍需核对具体合同。')
  comparable.perspectives = [{ id: 'industry', reasoning: citation }]
  assert.deepEqual(logicReviewProblems(comparable), [])
  comparable.summary.overall = '交货后付款通常超过三个月。'
  assert.match(errors(comparable), /经营流程时长/)
  comparable.summary.overall = '客户验收通常不超过三个月。'
  assert.match(errors(comparable), /经营流程时长/)
  comparable.summary.overall = '客户验收通常超过六个月。'
  assert.match(errors(comparable), /经营流程时长/)
})

test('追问尚未知方向为何断言与旧例方向相反，同时允许方向相反的两个假设渠道', () => {
  const prior = '既往出口管制案例的监管主体、管制对象与本次假设不同，且方向相反（旧例限制外国设备对华出口，本次“出口许可”方向未定）。'
  assert.match(errors(view({ perspectives: [{ id: 'history', narrative: prior }] })), /何以确认它与旧例方向相反/)
  for (const text of [
    '若限制本公司的出口与若限制海外竞品的出口，是两个方向相反的条件分支；本次方向未定。',
    '旧例针对进口，本次出口许可方向未定，尚不能确认两者方向相反。',
    '过去案例和本次均为出口许可。公司订单与当期利润的变化方向相反，仍需具体合同核验。',
  ]) assert.deepEqual(logicReviewProblems(view({ perspectives: [{ id: 'history', narrative: text }] })), [], text)
})

test('核验未知而不表述为接近零时可以提交；前一个否定不能掩盖后一个归零断言', () => {
  for (const text of [
    '成本对照完成前，净影响保留未知，不表述为接近零。',
    '缺少量价和成本对照前，累计净影响保留为未知，不表述为趋近于零。',
    '暂不能把行业未见差异表述为公司累计损益归零。',
  ]) assert.deepEqual(logicReviewProblems(view({ summary: { overall: text } })), [], text)
  for (const text of [
    '不能明确恢复日，但净效应接近零。','无法确认恢复时间却断言累计损失归零。',
    '不能确定行业变化，而净影响趋近于零。',
  ]) assert.match(errors(view({ summary: { overall: text } })), /累计损益接近零/, text)
})

test('类比描述运营重排时不能偷渡具体用时，观察节点和无数字的类比保留', () => {
  const historic = narrative => view({ perspectives: [{ id: 'history', narrative }] })
  assert.match(errors(historic('因此只可类比“数周内重新排布”这一机制。')), /经营流程时长/)
  assert.match(errors(historic('线路在两周内改排。')), /经营流程时长/)
  assert.deepEqual(logicReviewProblems(historic('可类比断运后重新排布线路的机制，本次实际用时未知。')), [])
  assert.deepEqual(logicReviewProblems(historic('第二周观察实际排产记录，是否重新排布、需要多久均待核验。')), [])
})

test('上游类比前提不能替代运营时长依据，也不能从时间直接算出平移的销量', () => {
  const historic = mechanism => view({ perspectives: [{ id: 'history', reasoning: { mechanism } }] })
  const full = '若先例可类比：断运期区域价差扩大→恢复后外调集中回补→一至两周内完成重排。'
  assert.match(errors(historic(full)), /经营流程时长.*history.reasoning.mechanism/)
  assert.deepEqual(logicReviewProblems(historic('若先例可类比：断运后外调需要重排，何时完成应由签收记录确认。')), [])
  assert.deepEqual(logicReviewProblems(historic('若本次重排确实需时一至两周，则会占用仓储；此处只作待核的敏感性假设。')), [])
  const quantity = '恢复后集中出栏造成次月数据错移，三个月累计约为1–2周销量平移加一次性成本，但该估算依赖未披露的占比。'
  assert.match(errors(view({ perspectives: [{ id: 'industry', reasoning: { mechanism: quantity } }] })), /期间业务量.*industry.reasoning.mechanism/)
  assert.deepEqual(logicReviewProblems(historic('观察断运后两周销量与正常季节基准的差异。实际后移数量仍待取得发运明细。')), [])
  assert.deepEqual(logicReviewProblems(historic('不能说有1–2周销量平移；受影响份额未明。')), [])
  const stated = '合同清单明确本批延期交付额相当于两周正常销量。'
  assert.deepEqual(logicReviewProblems(view({ event: stated, summary: { overall: stated } })), [])
  assert.match(errors(view({ event: stated, summary: { overall: '本批延期交付额相当于两周正常产量。' } })), /期间业务量/)
})

test('真实复核中的直接否定含引号时不作恢复预测；对比后的新时长仍独立核验', () => {
  for (const text of ['因此不表述为“预计几周消退”。', '不估计为几周消退。', '目前不表述为「预计两周内恢复」，只观察下期发货记录。']) {
    assert.deepEqual(logicReviewProblems(view({ summary: { overall: text } })), [], text)
  }
  for (const text of ['时间无法确定，但预计两周消退。', '不表述为“预计两周消退”而预计三周恢复。']) {
    assert.match(errors(view({ summary: { overall: text } })), /经营恢复时长缺少对应原文/, text)
  }
})

test('若A，或B，则C 的第二个可观察前提可带阈值，结论内预测和单指标近零推论仍须证据', () => {
  const conditional = '若公司路线未受影响，或实际销量未低于事件前基期且区域价差一周内收敛，则应进一步核对受影响业务的实际运费与成交价。'
  assert.deepEqual(logicReviewProblems(view({ perspectives: [{id:'industry',reasoning:{countercase:conditional}}] })), [])
  const unproved = '若公司路线未受影响，或实际销量未低于事件前基期且区域价差一周内收敛，则公司累计净影响趋近零。'
  const issues = errors(view({ perspectives: [{id:'industry',reasoning:{countercase:unproved}}] }))
  assert.match(issues, /累计损益接近零/)
  assert.doesNotMatch(issues, /恢复时长/)
  for (const forecast of [
    '若公司路线未受影响，或预计区域价差一周内收敛，则下季度再复核。',
    '若公司路线未受影响，或销量正常，则预计区域价差一周内收敛。',
  ]) assert.match(errors(view({ summary: {overall:forecast} })), /经营恢复时长缺少对应原文/, forecast)
})

test('原话拒绝采用引号内的恢复天数，只豁免这一段被否定的引语', () => {
  for (const line of [
    '本轮无定位依据说明影响恢复时长，不作“几周内消退”表述。',
    '资料尚待披露，不采用「预计两周内恢复」的判断。',
    '本轮不做"经营恢复需要三周"的估计。',
    '不作『经营三周内恢复』这类预测，第90日再检查实际交付进度。',
  ]) assert.doesNotMatch(errors(view({ summary: { overall: line } })), /经营恢复时长/, line)
  for (const line of [
    '不作“几周内消退”表述，但预计四周内恢复。',
    '不作“三周内恢复”表述。供应预计五周内恢复。',
    '不作“规模预测”，预计三周内消退。',
    '我们采用“几周内消退”的判断。',
    '不作“利润变化”表述而预计两周恢复常态。',
    '不作“几周内消退」表述。',
  ]) assert.match(errors(view({ summary: { overall: line } })), /经营恢复时长/, line)
})

test('未知省份的地域交集是待核事实，真正新增影响范围才改变题设', () => {
  for(const text of [
    '若名单显示其产地不在受灾范围，属前提变化，按独立情景处理。',
    '若受灾省份不在其主产区，属前提变化。',
    '前提变化（另列情景）：若名单确认受灾省份不含主要养殖省份。',
    '若名单与地域零重合，属前提变化。',
  ]) assert.match(errors(view({ summary: { overall: text } })), /补齐原情景/, text)
  for(const text of [
    '省份名单显示未覆盖公司基地，这属于补充原题事实，不属于新增前提。',
    '若名单披露后受灾范围实际扩大到外省，属前提变化。',
  ]) assert.doesNotMatch(errors(view({ summary: { overall: text } })), /补齐原情景/, text)
  assert.doesNotMatch(errors(view({ event: '假设名单已明确涵盖公司基地。', summary: { overall:'若名单确认公司基地未受灾，属前提变化。' } })), /补齐原情景/)
})

test('集团量价未偏离只允许描述观察，断言省内或内部渠道吸收需要逐批去向', () => {
  const observed = '若省内屠宰收购量价保持中断前水平，且公司销量、销售均价无显著偏离、自宰量未异常下降，'
  assert.match(errors(view({ verificationPlan:{overturn:observed+'改为影响基本被内部/省内渠道吸收（累计净额仍需运费与成本核证）。'} })), /同批次原定去向/)
  for(const text of [
    observed+'仅能说明未辨认出变化，不能判断影响已被内部渠道吸收。',
    observed+'可能被省内渠道吸收，属于尚待核验的解释。',
    observed+'逐批核对受阻订单原定去向与实际省内签收记录，证实这些批次被省内渠道吸收。',
  ]) assert.doesNotMatch(errors(view({ summary:{overall:text} })), /同批次原定去向/, text)
})

test('履约条件的时间和对应环节可以复述，不能当作行业周期或已经实现的业绩', () => {
  const event='假设公司签订一份新增外部合同。如在未来90天内按期交付、客户验收并满足收入确认条件，确认收入300万元、营业成本200万元。'
  const testLine = (overall, source = event) => errors(view({event:source,summary:{overall}}))
  for(const allowed of [
    '按题设前提（新增合同、不挤占其他订单、90天内交付并验收且满足收入确认条件），合同毛利为100万元。',
    '题设明确给出不含税收入300万元、不挤占其他订单、90天内交付验收并满足收入确认条件，据此计算毛利。',
    '在原题设全部成立（新增、不挤占、90天内交付并验收）时，可以比较单笔合同毛利。',
    '没有证据证明公司已经在90天内完成验收。',
  ]) assert.doesNotMatch(testLine(allowed), /经营流程时长|有条件的履约窗口/,allowed)
  for(const rejected of [
    '本行业一般在90天内交付并验收。',
    '按题设前提分析，但设备行业通常在90天内完成验收。',
    '该合同已经在90天内完成验收。',
    '按题设前提，公司已经在90天内完成交付并验收。',
    '该项目在90天内已完成交付验收。',
    '设备交付通常至少需要90天。',
    '按题设前提（90天内回款），资金已收回。',
    '按题设前提（90天内取得许可），该设备可以出口。',
  ]) assert.match(testLine(rejected), /经营流程时长|有条件的履约窗口/,rejected)
  assert.match(testLine('预计经营影响将在90天内恢复。'), /经营恢复时长/)
  assert.match(testLine('按题设前提（90天内交付并验收），毛利增加。','某项目受供应影响，请分析未来90天经营表现。'), /经营流程时长/)
})

test('原题前提仍成立标明条件作用域，不把其后的行业周期或其他现金流当作已给事实', () => {
  const event = '如在未来90天内按期交付、客户验收并满足收入确认条件，合同不含税收入300万元，营业成本200万元。'
  const check = overall => errors(view({ event, summary: { overall } }))
  for(const statement of [
    '在原题全部前提（90天内交付、验收、满足收入确认、收入300万元、新增成本200万元）仍成立时，合同毛利是算术结果。',
    '原题全部前提仍成立（90天内完成交付与验收、满足收入确认）时，合同毛利有条件确定。',
  ]) assert.doesNotMatch(check(statement), /经营流程时长|有条件的履约窗口/)
  for(const statement of [
    '在原题全部前提仍成立时，行业通常在90天内交付并验收。',
    '原题条件列在这里，但集团已经在90天内交付并验收。',
    '原题的全部前提（90天内回款并付款）仍成立时，合同资金到账。',
    '原题全部前提仍成立，预计经营损失将在90天内恢复。',
  ]) assert.match(check(statement), /经营流程时长|有条件的履约窗口|经营恢复时长/)
})

test('0.4.8 宁德原生引文跨句：每个肯定敞口必须在逐字引文内独立连到该公司', () => {
  const quote = '假设宁德时代与外部客户签订了一份新增电池销售合同，不挤占其他订单。如在未来90天内按期交付、客户验收并满足收入确认条件，不含税收入为300万元，新增营业成本为200万元。'
  const row = { name: '宁德时代', ticker: '300750.SZ', mechanism: '逐笔核对客户验收与实现收入。' }
  function linked(event, excerpt) {
    const report = view({ event, bullish: [row], logicReview: { ...r3, netDirection: 'conditional',
      companyExposures: [{ ticker: row.ticker, exposureQuote: excerpt }] } })
    return !errors(report).includes('缺少把本事件直接连到公司的敞口')
  }
  assert.equal(linked(quote + '集团其他经营损益未知。请判断该合同影响。', quote), true)
  assert.equal(linked(quote, '宁德时代与外部客户签订了一份新增电池销售合同'), true)
  for (const unrelated of [
    '请判断宁德时代的销售敞口。比亚迪签订了新增电池销售合同。',
    '宁德时代负责厂区清洁，比亚迪与客户签订了电池合同。',
    '宁德时代的供应商与外部客户签订新增电池销售合同。不挤占其他订单。',
    '宁德时代旁观比亚迪签订新增电池销售合同。请分析宁德时代。',
    '宁德时代与供应商讨论比亚迪签订的新增电池销售合同。集团影响未知。',
    '宁德时代与外部客户不签订新增电池销售合同。其他公司正常交付。',
    '签约的是比亚迪而非宁德时代。客户订单金额为300万元。',
    '若收到额外补助，宁德时代签订新增电池销售合同。补助金额尚未决定。',
    '宁德时代是否签订销售合同尚待核实。比亚迪已签订销售合同。',
  ]) assert.equal(linked(unrelated, unrelated), false, unrelated)
  assert.equal(linked(quote, '假设宁德时代与外部客户'), false, '不能借用引文外的签约谓语')
  assert.equal(linked(quote, '与外部客户签订了一份新增电池销售合同，不挤占其他订单'), false, '不能借用引文外的签约主体')
  const claim = '宁德时代签订新增电池销售合同'
  const two = '尚不能证实' + claim + '。后续独立核对显示' + claim + '。'
  assert.equal(linked(two, claim), false, '同一引文两次出现且上下文不同')
  assert.equal(linked(two, '后续独立核对显示' + claim + '。'), true)
  assert.equal(linked('无法证实，' + claim + '。比亚迪按约交付。', claim + '。比亚迪按约交付。'), false)
  assert.equal(linked('假设300750.SZ签订新增电池销售合同。交付日另行约定。', '300750.SZ签订新增电池销售合同。交付日另行约定。'), true)
  assert.equal(linked('新增电池合同由宁德时代负责交付。行业订单未知。', '新增电池合同由宁德时代负责交付。行业订单未知。'), true)
})
