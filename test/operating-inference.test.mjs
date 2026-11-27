import assert from 'node:assert/strict'
import test from 'node:test'
import { operatingInferenceProblems } from '../src/shared/operating-inference.js'

const check = text => operatingInferenceProblems({ summary: { overall: text } })
test('没有检测到差异只限制能识别的效应，不能推出零或归因于共同周期', () => {
  for (const sentence of [
    '若与实际经营数据相比窗口内无明显变化，则本期carryover为0，仅保留未决政策风险。',
    '若行业整体上行而中微并无超额变化，差异应归因于行业周期。',
    '若分部数据无显著差异，则说明事件未改变其经营节奏。',
  ]) assert.ok(check(sentence).some(s => s.includes('未辨认出影响')), sentence)
  for (const sentence of [
    '总量基本平稳，只能说明尚未辨认出净影响，仍可能存在分部抵消。',
    '指标无显著差异也不能说明事件未改变其经营节奏。',
    '窗口内没有明显变化，不能直接归因于行业周期。',
    '全部合同逐一核对，客户支付约定的全部新增运费，该合同由公司承担的增量运费为0。',
  ]) assert.deepEqual(check(sentence), [], sentence)
})

test('规则适用、实际履约阻碍及其合并影响逐步区分', () => {
  const premature = '若正式规则确认清单覆盖中微主力机型且限制其出口，则推翻净影响未定，修正为利空占优。'
  assert.ok(check(premature).some(s => s.includes('适用范围')))
  for (const sentence of [
    '若清单覆盖主力机型，将出现需办许可的路径；须核对公司具体境外合同与许可进度。',
    '清单覆盖主力机型，不能判为利空。',
    '若清单覆盖主力机型且公司已签外销合同因许可被拒而违约，无法通过其他订单弥补，则对应公司经营净影响为负面。',
  ]) assert.deepEqual(check(sentence), [], sentence)
})

test('研报需区分未检索到与明确不存在、地域重合与全部传导、经营假设与已实现损失', () => {
  assert.ok(check('本次扫描材料未显示任何正式措施已生效，因此只能按未生效处理。').length)
  assert.ok(check('确认与主要产能零重叠或占比可忽略，则直接改为“经营影响为零”。').length)
  assert.ok(check('断运期压栏成本与可能的本地折价为已发生损失。').length)
  assert.ok(check('若省外销售骤降而省内屠宰量上升，说明内部消化成立，净影响偏中性。').length)
  assert.deepEqual(check('若内部销售替代原有外调，只有对外实际成交量价、额外成本均与原合同匹配时才可判断合并利润持平。'), [])
  assert.deepEqual(check('若受灾省无公司基地和原定运单，这一基地直接受阻路径可排除，间接价格影响仍待核。'), [])
  assert.deepEqual(check('合同显示已经按折价结算，可核对相对基准的已实现价差。'), [])
})

test('不同口径总量的算术比与同群体的内部消化份额分开', () => {
  const bad = '公司销售商品猪3,861.5万头（含对屠宰业务销售部分），屠宰生猪1,723.4万头，只证明其一体化规模和自营屠宰约占45%，属全国总量。'
  assert.ok(check(bad).some(issue => issue.includes('内部消化率')))
  assert.ok(check('当期商品猪销量100万头、屠宰量45万头，内部消化率为45%。').length)
  assert.deepEqual(check('全国屠宰量相当于全国商品猪销量的44.6%，不知屠宰猪源，不能推定内部承接率。'), [])
  assert.deepEqual(check('商品猪销量及屠宰总量不能证明自营屠宰约占45%。'), [])
  const premise = '题设明确该公司的自营屠宰占45%。'
  assert.deepEqual(operatingInferenceProblems({ event: premise, summary: { overall: bad } }), [])
  assert.ok(operatingInferenceProblems({ event: premise.replace('45','25'), summary: { overall: bad } }).length)
  const counts = '本期公司自养生猪出栏100万头，其中45万头送入自有屠宰厂。'
  assert.deepEqual(operatingInferenceProblems({ event: counts, summary: { overall: bad } }), [])
  assert.ok(operatingInferenceProblems({ event: counts.replace('45万头','20万头'), summary: { overall: bad } }).length)
})

test('总量与弱对照只说明存在偏离；对合并损益的因果判断另需逐项核算', () => {
  const observed = '若公司销量与屠宰量负偏离，且没有减产公告、未受影响渠道业务未同步下降'
  assert.ok(check(observed + '，则说明行业影响已传导到公司合并结果。').some(issue => issue.includes('可比窗口')))
  assert.ok(check(observed + '，则推翻“净影响无法估计”的主判断，转向“存在实质影响”。').length)
  assert.deepEqual(check(observed + '，只能确认总体数量低于基线，分部净影响需查实际结算。'), [])
  assert.deepEqual(check(observed + '，不能说明事件已经导致公司净利润下降。'), [])
  assert.deepEqual(check(observed + '，同时将全部受阻批次的对外结算价、数量和新增成本逐一与同期原合同核对并计入其他业务的抵销，证实事件造成合并损益变化。'), [])
})

test('提前锁单可以改变订单节奏，只有履约和确认条件也提前才能跨至收入', () => {
  for (const text of [
    '若客户预期收紧→提前锁单（收入前移）或推迟采购。',
    '提前锁单应表现为合同负债或收入前移并在下期回落。',
  ]) assert.ok(check(text).some(s => s.includes('提前签单改变订单日期')), text)
  for (const text of [
    '若客户提前锁单，只能确认签订日期提前；收入取决于实际交货和验收。',
    '客户提前下单不代表收入前移，需与原合同对照。',
    '若客户提前下单且实际交付和验收均早于原合同，控制权已转移并满足收入确认条件，则这笔合同收入前移。',
    '若提前锁单能否导致收入前移尚待核实，应查合同条款和实际验收。',
  ]) assert.deepEqual(check(text), [], text)
})

test('政策覆盖、当地销售和未指明向上向下的差异不能推出净利空', () => {
  const shortcut = '若正式清单明确覆盖其刻蚀设备，且中微公司对受限地区存在实质性销售，同时该部分相对基期和未受影响业务显著背离，则原“净方向无法判定”将修正为明显偏利空。'
  assert.ok(check(shortcut).some(s => s.includes('未说明变化方向')), shortcut)
  for (const text of [
    '若清单覆盖其型号且当地销售相比对照显著偏离，只能说有待解释的变化，仍须核查变化方向与许可原因。',
    '若清单覆盖中微公司主力型号且受限型号的已签订单因许可被拒而发生撤单，相比原合同收入减少且无法由其他订单或豁免弥补，则对公司修正为明显偏利空。',
    '若清单覆盖且指标显著偏离，不能直接修正为明显偏利空。',
  ]) assert.deepEqual(check(text), [], text)
})

test('地区收入和合同负债可筛查异常，不能替代订单及原因；具体客户证据可以支持明确条件', () => {
  for (const text of [
    '若海外收入或合同负债高于基期，则证明新增订单。',
    '若海外分部收入、合同负债相对基期显著偏离，则“未辨认出影响”的判断被推翻。',
    '可推翻“净方向无法判定”的观察是境外收入或合同负债显著变动。',
    '比较分地区收入和合同负债。再以未受影响业务作对照。若受限相关量相对基期下降，方向偏利空。',
  ]) assert.ok(check(text).some(s => s.includes('合同负债还受预收和履约结转影响')), text)
  for (const text of [
    '海外收入或合同负债上升，只作为查证线索；需核对受限型号新签合同与取消记录。',
    '分地区收入高于基线并不能证明新增订单。',
    '若海外收入变动，且逐笔订单及签订日证实新增订单已经签订，则可以说明新增订单。',
    '若受限型号客户合同注明因拟议许可而撤单、签订日与取消日可核实，并与未受影响合同对照，海外收入随后下降，则有依据推翻“未辨认出政策影响”的判断。',
    '合同负债相对上一季度偏离，足以推翻原先“这项余额没有变化”的说法。',
  ]) assert.deepEqual(check(text), [], text)
})

test('方向与幅度分别判断，允许有明示敞口上限的条件判断', () => {
  for (const text of ['可推翻“净方向无法判定、影响有限”核心判断的观察是订单显著偏离。','方向不明，故公司整体冲击较小。']) {
    assert.ok(check(text).some(s => s.includes('并不限定影响幅度')), text)
  }
  for (const text of [
    '净方向无法判定，营业损失也可能较大，暂无金额依据。',
    '行业方向未定不意味着影响有限。', '净方向未知，不能据此断言影响有限。',
    '若受限订单收入不超过公司同季收入的1%，则该批合同对当季收入的直接影响有限，但合并利润方向不明。',
    '合同约定本批次违约费用封顶，其他地区履约各自核对；公司净方向仍未定。',
    '净方向未知及影响有限的假设尚待核实。',
  ]) assert.deepEqual(check(text), [], text)
})

test('份额需对应同一批次，允许原始比值、未核事项及已取得的同口径披露', () => {
  const incorrectlyAllocated = 'H1公司销售商品猪3,861.5万头（含对屠宰、肉食业务销售部分）、屠宰生猪1,723.4万头，约44.6%的商品猪销量存在自有屠宰环节承接。'
  for (const text of [incorrectlyAllocated, '本期约44.6%的商品猪销量由自有屠宰厂承接。']) {
    assert.ok(operatingInferenceProblems({logicReview: { changedPremise: text }}).some(s => s.startsWith('另行情景') && s.includes('内部消化率')), text)
  }
  for (const text of [
    '屠宰量除以同期商品猪销量为44.6%，未知当中的自养猪源及实际去向。',
    '不能认定44.6%的商品猪销量存在自有屠宰环节承接。', '“44.6%的商品猪销量由自有屠宰厂承接”的说法未获证实。',
    '若有受影响地区接单、剩余加工产能和运输安排，则该批次可能转内销，实际占比未知。',
  ]) assert.deepEqual(check(text), [], text)
  const snippet = '本期公司自养生猪出栏1000万头，其中446万头送入自有屠宰厂。'
  const scoped = quote => operatingInferenceProblems({perspectives: [{title:'产业', narrative:incorrectlyAllocated, reasoning:{supportMode:'documented',quote}}]})
  assert.deepEqual(scoped(snippet), [])
  assert.ok(scoped(snippet.replace('446万头','110万头')).length)
  assert.ok(scoped('半年内屠宰446万头，公司另销售生猪1000万头。').length)
  assert.ok(operatingInferenceProblems({event:'不能认定44.6%的商品猪销量存在自有屠宰环节承接。',summary:{overall:incorrectlyAllocated}}).length)
})

test('数量不能直接与金额结算，分别衡量、乘成交价折算金额及明确否定均可', () => {
  const formula = '净额=窗口内累计销量与收入相对基期之差再扣新增成本'
  for (const text of [formula, '销量加收入合计后扣除费用。']) {
    assert.ok(operatingInferenceProblems({logicReview: { netTest:text }}).some(s => s.startsWith('净效应对照') && s.includes('数量与货币')), text)
  }
  for (const text of [
    '分别比较销量与收入，按同一币种核对实际对外收入相对原合同的变化，再扣新增费用。',
    '净额等于增量销量乘实际结算单价，再扣以同一币种计量的增量成本。',
    '不能用' + formula + '。',
    '“' + formula + '”的写法有误，应分别记录数量和货币。',
    '缺少实际结算金额，先列发货量，增量收益保留未知。',
  ]) assert.deepEqual(check(text), [], text)
})

test('加工方收购价和销量的影响分开，有购销差或成本抵消的条件可判断毛利', () => {
  for (const text of [
    '若省内屠宰收购量价被压低，屠宰/肉食环节毛利承压。',
    '收购价下降，买方毛利率随之下降。',
    '尚不确定最终销量，但采购价格回落，加工企业毛利受损。',
  ]) assert.ok(operatingInferenceProblems({logicReview: { recoveryTest:text }}).some(s => s.startsWith('恢复核验') && s.includes('原料成本')), text)
  for (const text of [
    '收购价下降不能证明加工企业毛利下降。',
    '不能从收购价下降断言采购方利润下降。',
    '收购价下降，“买方毛利率随之下降”的结论不成立。',
    '若收购价下降但成品售价降幅超过原料单位成本降幅，销量与其他单位成本不变，则加工企业毛利承压。',
    '若采购价回落，但产量下降产生的闲置固定成本超过采购节省，则肉食业务毛利下降。',
    '若生猪收购价下降而其他单位成本不变，出售活猪的养殖户每头毛利承压。加工方另核对外结算。',
    '省内收购量下降，屠宰场可能因固定成本摊薄困难而承压。产成品售价、销量和采购单价均待查。',
  ]) assert.deepEqual(check(text), [], text)
})

test('局部合同毛利无法给全集团净利润或其增量设界，核实已知账目才可限定', () => {
  const event = '宁德时代签订新增合同，约定营业收入300万元、营业成本200万元。集团其他业务、费用和税项均未知。请判断合同毛利和集团净利润。'
  const issues = (text, premise=event) => operatingInferenceProblems({event:premise,summary:{overall:text}})
  const needsScope = text => issues(text).some(issue=>issue.includes('集团净利润或其同期变动设上限'))
  for (const text of [
    '集团同期其他业务、费用与税项均未知，净利润增量方向与幅度未定：其值＝100万元－该合同对应的增量期间费用与税费，因此上限为100万元。',
    '还须扣除所得税、增量期间费用并叠加集团其他业务同期结果，净利润增量应小于100万元。',
    '即使按常见税率、费用率估算，集团净利润增量也小于100万元。',
    '集团净利润增量＝100万元－增量销售费用－所得税；方向与幅度未定，上限100万元。',
    '本航次毛利80万元，因此航运集团净利润不能超过80万元。',
    '海上风电项目毛利120万元，如果只有项目税费非负，集团净利润的上限为120万元。',
    '若该批服务合同全部增量费用与税费非负，也没有任何其他收益，则集团净利润增量不超过合同毛利。',
    '即使其他业务较基期不变，且该项目无其他收益、仅扣除非负费用和税费，集团净利润不超过合同毛利。',
    '若合同无其他损益且全部费用和税费非负，合同净利润贡献小于100万元。',
    '运输合同单项毛利50万元，相关费用与税款未知，合同净利润贡献的上限为50万元。',
  ]) assert.ok(needsScope(text),text)
  for (const text of [
    '在正确履约时，合同毛利＝300万元减200万元，对应100万元；集团其他业务未知，集团净利润及变动均无法设上限。',
    '一笔工程合同毛利50万元，不能说集团净利润不超过50万元。',
    '若本航次无其他增减项，且全部费用与税费均非负，则本航次税后贡献不超过80万元。集团净利待合并核对。',
    '若本项目没有其他收益，所有费用与税费均非负且总扣减额大于零，则本项目净利润贡献小于120万元。',
    '若集团其他业务较基期不变，本项目无其他损益且仅扣除非负费用与税费，则集团净利润增量不超过合同毛利。',
    '若除本项目外无其他业务，各项扣减额非负且无其他调整，则集团本期净利润不超过项目毛利。',
    '若集团净利润低于100万元，则需重新检查项目费用；该观察没有给集团净利设界。',
    '集团净利润未知，但合同运费上限为2万元，触发后查结算单。',
    '集团净利润可能低于100万元，也可能超过；合同毛利的算术不变。',
    '集团净利润不低于100万元只是核查触发条件，须看集团其他项目。',
  ]) assert.deepEqual(issues(text),[],text)
  const disclosed='合同只是其中一项。公司公告披露集团净利润上限为800万元。'
  assert.deepEqual(issues('集团净利润上限为800万元。合同对它的贡献仍待核对。',disclosed),[])
})

test('税额的现金结算与不含税毛利口径分开，不用局部扣费公式默认集团净利偏正', () => {
  const event = '企业的装修项目使用不含税收入。集团其他业务、费用与税项未知。'
  const issues = text => operatingInferenceProblems({event,logicReview:{netTest:text}})
  for (const text of [
    '集团净利润增量＝100万元－增量销售/管理费用－增值税及附加－所得税。',
    '按新航次不含税收入与成本算出毛利，净利润还须扣除增量费用、销项增值税和所得税。',
    '本项目税后贡献=毛利减去销项税额。',
  ]) assert.ok(issues(text).some(i=>i.includes('代收的销项增值税')),text)
  for (const text of [
    '不含税收入已剔除销项增值税，净利润不能再扣除销项增值税。',
    '就现金流而言从含税货款扣除销项增值税是资金结算观察，另核对进项抵扣与实际缴付。',
    '项目毛利确认为正；现金净流入要从含税回款扣除销项税额、再核对相关抵扣和应付。',
    '可按本项目归集的税金及附加、所得税和依法不得抵扣的进项税核对，依法计入成本的金额不重复扣除。',
    '以不含税收入确定毛利，随后依法扣除增值税附加、所得税费用；未知项单列待核。',
    '销售合同中销项增值税列为负债，不能从毛利再扣。集团净利润未知。',
  ]) assert.ok(issues(text).every(i=>!i.includes('代收的销项增值税')),text)
  for (const text of ['集团净利润增量＝该项目毛利减去增量所得税。','合同已签署，集团净利润增量预计为正。',
    '可推翻的是“净利润贡献为正”的倾向判断：项目费用高于其毛利。']) assert.ok(issues(text).some(i=>i.includes('预设净利偏正')),text)
  for(const text of [
    '对项目有正毛利无需预设集团净利方向。若其他业务同时亏损，集团净利仍可下降。',
    '集团净利润变动＝该项目毛利减去其全部增量费用与税费，加上集团其他业务的同期损益变动。',
    '若集团其他业务损益保持不变且该项目全部费用与税费合计低于毛利，无其他增减项，集团净利润增量预计为正。',
    '不能默认集团净利润增量预计为正。',
  ]) assert.deepEqual(issues(text),[],text)
})

test('实际金额与合同题设不同只触发同口径重算，毛利可上可下，跨期须看履约', () => {
  const actual = '若验收记录或控制权转移日期显示履约未在题设90天窗口内完成，或单据与核对手续显示实际确认金额、成本归集金额与300万元/200万元不符，则该合同毛利结论按实际数据下修或改期。'
  const card = overturn => operatingInferenceProblems({verificationPlan:{overturn}})
  const downside = '若验收或控制权转移日期显示履约未在题设90天窗口内完成，或单据核对显示实际确认金额与300万元/200万元不符，则该合同毛利结论需按实际数据下修或改期。'
  assert.ok(operatingInferenceProblems({logicReview:{downside}}).some(s=>s.startsWith('不利条件') && s.includes('按同一口径重算')))
  for (const text of [actual,'若施工结算收入或成本与预算不一致，则调高项目毛利。',
    '如果实际收入与预算不一致，项目毛利就推迟确认。','若实际金额有出入，则调低本航次毛利。']) {
    assert.ok(card(text).some(s=>s.includes('按同一口径重算')),text)
  }
  for (const text of [
    '若收入或成本与预算不符，则用实际不含税收入减同批营业成本，毛利可上修或下修。',
    '不能仅因实际收入或成本与预算不符便下修合同毛利。',
    '如按同一运量核出实际收入低于原值、成本不变，实际金额与原计划不符，则下修本航次毛利。',
    '若实际成本减少、收入不变，实际金额与原计划不符，则上修项目毛利。',
    '若合同结算金额与预算不一致，比较重算后毛利高于原值的差额并据此上修。',
    '若收入金额与原预算不一致先重算；另有证据显示验收日期跨期，才改期确认。',
    '在同一期间，实际金额与预算不一致，不能据此判断毛利应改期。',
    '“实际金额与预算不符就下修毛利”的说法没有依据。',
  ]) assert.deepEqual(card(text),[],text)
})

test('成本中混入非增量项目不能单独推出合同毛利下降', () => {
  assert.ok(check('若实际验收失败或控制权转移跨期，或成本归集含非增量项，合同毛利低于100万元。').some(issue => issue.includes('剔除后')))
  for (const sentence of [
    '若营业成本中含有其他项目成本，剔除后应同口径重算毛利。',
    '原成本混入不相关费用，并非合同毛利下降的证据。',
    '因收入减少且原成本不含非增量项，合同毛利低于100万元。',
    '原成本混入不相关费用，且实际收入降幅超过剔除额，合同毛利下降。',
  ]) assert.deepEqual(check(sentence), [], sentence)
})

test('0.4.9 税后贡献不能把未知正扣减写成事实，有完整单项前提时可限定', () => {
  const event = '假设该合同毛利为100万元。集团其他业务、费用和税项均未知。'
  const bound = (text,premise=event) => operatingInferenceProblems({ event:premise, summary:{ overall:text } })
    .filter(message => message.includes('设上限'))
  for (const sentence of [
    '无论毛利如何，费用与税项为正使单合同税后贡献严格小于100万元。',
    '抵消路径：增值税附加、分摊费用与所得税为正，使该单税后贡献严格小于100万元。',
    '费用与税项为正 → 单合同税后贡献<100万元。',
    '增值税附加、期间费用与所得税为正时，该合同税后贡献严格小于100万元。',
    '本合同无其他增减项，全部费用与税费非负且总扣减额大于零，本合同税后贡献小于100万元。',
  ]) assert.ok(bound(sentence).length,sentence)
  for (const sentence of [
    '若费用与税费为正，已列扣减会压低合约税后收益；其他增减项还需核实，单项净额未知。',
    '若本合同无其他增减项，所有扣减额非负且总扣减额大于零，则本合同税后贡献小于100万元。',
    '不能确认税费为正，因此无法断言本合同税后贡献小于100万元。',
  ]) assert.deepEqual(bound(sentence),[],sentence)
  const given = event + '题设另给本合同无其他增减项，全部扣减额非负，且本合同总扣减额严格大于零。'
  assert.deepEqual(bound('本合同税后贡献小于100万元。',given),[])
})

test('收款和发票核对应收，改变收入需独立的价格、退货或履约事实', () => {
  for (const text of [
    '发票回款不符→收入重计。','合同运费回款与票面金额不一致或存在退货权，则收入另行计量。',
    '若设备款回款延迟，则销售毛利无法确认。','发票和回款不符且实际退款，则收入下调。','收款不足或客户实际退货，合同收入下调。',
  ]) assert.ok(check(text).some(e=>e.includes('应收账款') && e.includes('摘要「')),text)
  for (const text of [
    '工程款回款与开票金额不一致，应先核对分期条款、预收款和含税口径。',
    '回款不符不代表收入下降。', '回款不符，需核查收入是否需要重新计量。',
    '运费发票与回款不符，客户签认的实际交易价格降低且履约成本不变，合同毛利下降。',
    '若回款不足且已证实退货，相应收入下调。',
    '若开票金额不符或客户逾期，但另有验收记录证明控制权尚未转移，该批收入不能确认。',
    '若发票与回款不一致且可变对价估计有证据下调，该合同收入重新计量。', '开票延迟，且控制权尚未转移，已发货部分的收入不能确认。',
    '发票金额不符，含税收入和应收账款分别对账；下一步核对已经生效的价格调整。',
  ]) assert.deepEqual(check(text),[],text)
})

test('信用减值不同于销售毛利；退货和坏账的不同分支须分别说明', () => {
  for (const text of ['若出现退货或坏账，则毛利与净利进一步下调。', '应收账款减值导致已确认的销售毛利下降。']) {
    assert.ok(check(text).some(e=>e.includes('信用减值') && e.includes('「')),text)
  }
  for(const text of [
    '客户坏账风险增加，先看应收账款的可回收额和减值准备，若另确认信用减值则净利润受影响。',
    '坏账或逾期并非合同毛利下降的证据。',
    '坏账发生且同时有已经生效的实际销售折让，折让款按变更后的交易价格核算；实际折让才会冲减收入。',
    '若客户实际退货，则相应收入冲回并处理相应商品成本；若客户拖欠，则先核对应收账款与坏账准备。',
  ]) assert.deepEqual(check(text),[],text)
})

test('先核归属再判断成本方向，收入和其他成本固定时剔除他单成本可提高毛利', () => {
  for(const text of [
    '若200万元成本含分摊或跨期项目，则毛利下调。','工程成本中含其他项目的人工分摊，因此项目毛利下降。',
    '本航次成本含分摊，就应上修合同毛利。','成本是否全部归属未知，成本台账含有分摊，毛利需下调。',
  ]) assert.ok(check(text).some(e=>e.includes('剔除后') && e.includes('摘要「')),text)
  for(const text of [
    '成本含合理分摊的制造费用，先核受益对象、分配基础、期间及当前是否已入账。',
    '在同一笔交易确认300万元收入、200万元成本且不挤占其他订单的前提下，毛利增加100万元。',
    '若成本台账含其他订单成本，且该笔误分金额已剔除，收入和其他成本不变，该合同毛利提高。',
    '若核查发现漏记本航次的直接运费，收入不变，航次毛利下降。',
    '原成本混入其他项目，且实际收入降幅超过剔除额，合同毛利下降。',
    '若成本含分摊，不能据此认定毛利下调；确定归属后再以同口径结算。',
  ]) assert.deepEqual(check(text),[],text)
})

test('不同视角、路径、反证分别列字段及原句，逐项修正后对应反馈消失', () => {
  const report={perspectives:[
    {id:'industry',title:'产业链',reasoning:{countercase:'若该单成本含分摊，则毛利下调。'}},
    {id:'adversarial',title:'反方',reasoning:{countercase:'若出现退货或坏账，则毛利与净利进一步下调。',mechanism:'发票回款不符→收入重计。'},mechanisms:['成本含分摊→毛利下调。']},
  ]}
  const feedback=()=>operatingInferenceProblems(report).join('\n')
  for(const label of ['产业链视角·反证「','反方视角·反证「','反方视角·传导「','反方视角·路径1「']) assert.ok(feedback().includes(label),label)
  report.perspectives[0].reasoning.countercase='若成本含分摊，应核对受益对象与该期实际成本。'
  assert.ok(!feedback().includes('产业链视角·反证') && feedback().includes('反方视角·传导'))
  report.perspectives[1].reasoning={countercase:'信用减值先影响应收与净利润。',mechanism:'发票回款不符先对账。'}
  report.perspectives[1].mechanisms=['收入及其他成本不变，已确认混入的他单支出剔除后再计算单项毛利。']
  assert.equal(feedback(),'')
})

test('净扣减金额未知时，单项税后结果可为正、零或负，完整足额比较才可断方向', () => {
  const event='该合同毛利为100万元。集团同期其他业务、费用和税项均未知。'
  const message = (text,e=event)=>operatingInferenceProblems({event:e,logicReview:{upside:text}})
  for (const text of [
    '该合同本身无其他增减项时，其税后贡献为正，具体金额取决于实际税金及附加、所得税与可归属费用。',
    '若仅明确费用与税费均非负，本单税后贡献为正。',
    '该合同无其他损益，全部费用与税费合计为140万元，所以本单税后贡献为正。',
    '尚未证实总扣减低于毛利，但本单税后贡献为正。',
    '即使全部费用与税费合计低于毛利，其他损益调整尚待核对，但合同税后贡献为正。',
  ]) assert.ok(message(text).some(e=>e.includes('净扣减') && e.includes('有利条件「')),text)
  for(const text of [
    '本单税后贡献可能为正，也可能为零或负；须核对可归属费用、税项及其他增减项。',
    '若该项目无其他增减项，全部费用与税费合计低于该项目毛利，则该项目税后贡献为正。',
    '若本合同无其他增减项，全部费用与税费合计为60万元，则本合同税后贡献为正。',
    '若本合同无其他损益、全部费用与税费均为零，则本合同税后贡献为正。',
    '若本合同税后贡献为正，则需要核对该项贡献与合并结果的勾稽。',
    '不能断言税后贡献为正。', '税后贡献是否为正仍待核实。',
  ]) assert.deepEqual(message(text),[],text)
  assert.ok(message('若该项目无其他调整且全部费用与税费合计为60万元，则该项目税后贡献为正。','该项目毛利为50万元。费用和税项未知。').length)
})

test('分部增量只能筛出待查差异，真正的单笔勾稽及唯一交易例外', () => {
  const event='假设工程企业新增一笔施工合同，其他项目仍在履约。'
  const feedback=text=>operatingInferenceProblems({event,logicReview:{samePremiseFalsifier:text}})
  for(const text of [
    '若分部收入增量明显小于300万元、或成本增量高于200万元，则说明该合同未在当期确认或成本误分。',
    '以两期报表的分部收入、成本及合同负债对照，区分当期确认与顺延金额。',
    '下一次财报中核对该合同是否已在分部收入与成本中体现。', '若事业部收入下滑，则说明本单延期。以后再查该合同确认分录。',
  ]) assert.ok(feedback(text).some(i=>i.includes('分部合计') && i.includes('同前提反证')),text)
  for(const text of [
    '分部收入及总成本与上一季波动，仅标出待查期间；本单仍需核合同号及本期真实确认分录。',
    '分部收入增量低于300万元，不能据此说明该合同未在当期确认。',
    '若报表附注单列该合同的已验收金额及日期，并依据合同编号核实本期确认明细，分部收入变动只是旁证，则说明该合同已入账。',
    '若该分部仅有本合同且本期、币种及确认口径完全相同，分部收入与合同收入逐项相符，则说明该合同已入账。',
    '以分部收入作为基准而提出一项问题：哪些项目在报告期发生了变化？仍须逐笔核验。',
  ]) assert.deepEqual(feedback(text),[],text)
})

test('外部凭据不可见保留未知；独立证实未履约、客观签收跨期可改变收入确认期', () => {
  const event='假设某航运公司收到一笔运输合同。'
  const feedback=text=>operatingInferenceProblems({event,verificationPlan:{overturn:text}})
  for(const text of [
    '若题设中验收、控制权转移未获记录证实，或退货权无法可靠估计→本期不确认收入。','外部研究者未取得验收单，则本期毛利贡献为0。',
    '公开报告未披露该合同验收明细，所以收入不得在当期确认。','未获得项目凭证，毛利顺延。',
  ]) assert.ok(feedback(text).some(i=>i.includes('研究者未取得凭据') && i.includes('核验卡')),text)
  for(const text of [
    '未获得合同验收单，只能记录中期确认状态未知；不能据此证明本期不确认收入。',
    '不能单凭外部未取得验收单就说本期不确认收入。',
    '未获取验收记录，外部无法确认收入是否已在账上。','验收单未公开，仍需独立核对交付记录和合同条款。',
    '若企业公告证实控制权未转移，虽外部未取得验收单，该笔收入不得在当期确认。',
    '若未取得验收单，但客户书面拒绝验收且按合同验收是唯一控制权转移条件，本期不确认收入。',
    '若公司正式披露实际验收日期晚于期末，按合同确定该履约义务应在下期确认收入。',
  ]) assert.deepEqual(feedback(text),[],text)
})

test('没有专项披露或量价差异不显著，不能单独证明事件影响轻微', () => {
  const audit = text => operatingInferenceProblems({logicReview:{samePremiseFalsifier:text}})
  for (const text of [
    '若该区当月销量与结算均价相对基期及同行均无显著下降，且无额外运费、折价、压栏成本专项披露，则推翻显著净影响，改为影响轻微。',
    '无显著偏离→支持轻微影响。', '未见额外费用专项披露，因此该航线净影响有限。',
    '跟踪期没有明显变化。因此净影响轻微。',
    '尚未完成等效检验，没有明显变化，因此净影响轻微。',
  ]) assert.ok(audit(text).some(x=>x.includes('同前提反证「') && x.includes('尚未辨认出影响')),text)
  for (const text of [
    '无显著偏离且没有额外成本的公开记录，只说明暂未辨认出净影响，需核收入、成本及测量精度。',
    '地区量价无显著偏离，不能据此认定净影响轻微。',
    '现有数据没有显著偏离，可能是轻微影响，也可能是测量误差大而没有检出较大影响。',
    '无额外成本披露，是否足以据此认定影响轻微？',
    '受影响航线相对原计划的收入确实少10万元、对应营业成本少4万元，若同期油价、季节因素均已控制，毛利减少6万元。',
    '虽未见额外成本专项披露，若作业明细核实窗口内净损益差额低于事先声明的重大性阈值，则该项目净影响轻微。',
  ]) assert.deepEqual(audit(text),[],text)
})

test('事件归因需用收入差对成本差，单笔真正新增收入与报表原值可各自核对', () => {
  const audit = (text,event='该客运线路一周运输受阻。') => operatingInferenceProblems({event,logicReview:{downside:text}})
  for (const text of [
    '须按该区销量×实际结算单价−新增成本−内部屠宰承接净成本，判断净影响。',
    '若以本期实际销售收入减新增成本作为本事件的损益，则转为负面方向。',
    '按运量乘以实际成交单价扣除新增运费计入该事件影响。',
  ]) assert.ok(audit(text).some(x=>x.includes('不利条件「') && x.includes('混用了总额与增量')),text)
  for (const text of [
    '净影响可按受影响航线同期实际收入减无事件可比收入，再扣实际成本与可比成本之差。控制需求和燃油价格后仍无法估出基准，就不填净额。',
    '若核实新增收入减新增成本均随此次事件产生，在同期其他变化已排除的前提下计入本事件损益。',
    '不能用总销售收入减去新增成本计算净影响。', '当期实际销售收入减新增成本不能代表事件损益。',
    '计算中间金额：实际收入减新增成本用于资金勾稽，不推算事件损失。',
    '实际销售收入减新增成本，再扣除无事件可比收入，其他费用均无变化，差额作为该线路净影响。',
  ]) assert.deepEqual(audit(text),[],text)
  assert.deepEqual(audit('若本单履约，实际收入减新增营业成本得出本事件对这笔交易的毛利净影响。','假设完全新增的销售合同不挤占其他订单，相关成本均已列齐。'),[])
})

test('具名同行的暴露需各自确认，允许备选对照、真实题设和另行核实的资料', () => {
  const audit = (text, event='发生区域性停航，未公布线路清单。', extra={}) =>
    operatingInferenceProblems({event,verificationPlan:{question:text},...extra})
  const assertion='将甲航运、乙物流作为未受影响的对照组，按月比较受阻公司的到货及毛利。'
  for(const [text,event] of [
    ['与未受影响同业（温氏、东瑞）的月度对外销量作对照。'],
    [assertion], [assertion,'甲航运受本次停航影响，而乙物流未受影响。'],
    [assertion,'甲航运、乙物流是否未受本次影响仍待核实。'],
  ]) assert.ok(audit(text,event).some(x=>x.includes('核验卡「') && x.includes('具名同行')),text)
  for(const [text,event,extra] of [
    ['甲航运与乙物流是待筛对照候选，须先核实其航线没有重叠，条件不符则弃用。'],
    ['若已确认甲航运与乙物流未受影响，则将甲航运、乙物流作为未受影响的对照组。'],
    ['待核实未受影响线路后，再比较同期可比订单。'],
    ['查询甲航运、乙物流已公布的分航线月度报表，并考虑它们也可能受波及。'],
    [assertion,'题设明确甲航运未受本次停航影响，乙物流同期航运业务也未受本次停航影响。'],
    [assertion,'对照组待查。',{perspectives:[{id:'industry',reasoning:{supportMode:'documented',sourceRef:'https://example.org/disclosure',quote:'甲航运与乙物流本次运营均未受停航影响。'}}]}],
  ]) assert.deepEqual(audit(text,event,extra),[],text)
})
