import { contractGrossProfit } from './contract-gross-profit.js'
import { companyImpactPassages } from './impact-periods.js'

// A null observation cannot identify a zero effect or its cause. Eligibility for
// a permit identifies a regulatory channel, not its realized company-wide weight.
// Slaughter volume can include externally purchased pigs. Dividing it by
// commodity-pig sales does not identify the share of company pigs processed.
const shareNumber = String.raw`(\d+(?:\.\d+)?\s*[%％]|[一二三四五六七八九十\d]+成)`
const labelledShare = new RegExp('(?:自营屠宰|自屠|内部消化|内部承接|自有猪源|自养猪源)(?:率|比例|占比|比重|约|占|为|达|近|的|\\s)*' + shareNumber, 'u')
const countedShare = new RegExp(shareNumber + '(?:左右)?的?(?:公司)?(?:自养|自有)?(?:商品猪|生猪)(?:出栏量|销售量|销量|出栏)?(?:中)?(?:存在|可由|由|经|送往|送入|进入|用于|被)?(?:公司)?(?:自有|自营|内部)(?:屠宰(?:厂|环节)?(?:承接|消化)?|消化|承接)', 'u')
const shareClaim = s => labelledShare.exec(s) || countedShare.exec(s)
const salesAndSlaughter = text => /销售商品猪|商品猪销[售量]|生猪销量/u.test(text) && /屠宰/u.test(text)
function measuredSubset(text, target) {
  if (typeof text !== 'string' || !/[％%]$/u.test(target)) return false
  const match = /(?:公司自养|自有|自养)(?:商品猪|生猪)?(?:出栏|销售)\s*([\d,.]+)(万|亿)?头[^。；]{0,15}其中\s*([\d,.]+)(万|亿)?头[^。；]{0,10}(?:自营屠宰|自有屠宰|内部屠宰|内部消化)/u.exec(text)
  if (!match) return false
  const amount = (number, unit) => Number(number.replace(/,/gu, '')) * ({ 万: 1e4, 亿: 1e8 }[unit] || 1)
  const denominator = amount(match[1], match[2])
  const numerator = amount(match[3], match[4])
  const percent = Number.parseFloat(target)
  const precision = target.match(/\.(\d+)/u)?.[1].length ?? 0
  return denominator > 0 && numerator <= denominator && Math.abs(100 * numerator / denominator - percent) <= 0.5 * 10 ** -precision
}
const denial = /(?:不能|不足以|无法|不宜|未证实|不能证明)[^，。；]{0,12}$/u
function statesPercentage(text, target) {
  if (typeof text !== 'string') return false
  return text.split(/[。；！？\n]/u).some(line => {
    const found = shareClaim(line)
    return found && found[1].normalize('NFKC') === target.normalize('NFKC') &&
      !deniedClaim(line, found) &&
      !/^(?:[”」])?(?:缺乏依据|未获证实|尚待核验)/u.test(line.slice(found.index + found[0].length))
  })
}

function attributionFromTotals(sentence) {
  const claim = /(?:说明|证明|表明|证实|确认).{0,12}(?:事件|断运|行业影响).{0,14}(?:传导|导致|造成).{0,12}(?:合并结果|合并损益|经营利润|净利润)|推翻[“「]?净影响(?:无法估计|未定)[”」]?.{0,18}转向[“「]?存在实质影响/u.exec(sentence)
  if (!claim || denial.test(sentence.slice(0, claim.index))) return false
  const before = sentence.slice(0, claim.index)
  if (!/(?:销量|屠宰量|总量|总收入|总营收)/u.test(before) || !/(?:负偏离|下滑|下降)/u.test(before) ||
      !/(?:无|没有|未见).{0,20}(?:减产|公告)|(?:未受影响|对照|同业).{0,14}(?:未同步|稳定|平稳)/u.test(before)) return false
  const matchedOperations = /受影响(?:分部|订单|合同)|受阻批次|逐笔合同/u.test(before) &&
    /成交价|对外(?:结算|售价)|实现售价/u.test(before) && /成本|费用/u.test(before) &&
    /原合同|原计划|同窗|可比窗口|同期/u.test(before)
  return !matchedOperations
}

// Orders, performance and accounting balances describe different transactions/times.
// A proposed source is not the missing link unless the conclusion is explicitly conditional on it.
const earlyOrder = /提前(?:锁单|下单|签约|订货|采购)|抢单|订单(?:时点)?前移/u
const earlyRevenue = /(?:收入|营收)(?:确认|入账)?(?:时点)?(?:前移|提前)|提前(?:确认|实现)(?:销售)?收入/u
const qualifyingNegative = /(?:不(?:能|等于|代表|意味|说明|证明|足以|应|宜)|尚难|未必|无法|不足以)[^，,。；;]{0,15}$/u
function bookingAsRevenue(sentence) {
  const booking = earlyOrder.exec(sentence)
  if (!booking) return false
  const revenue = earlyRevenue.exec(sentence.slice(booking.index + booking[0].length))
  if (!revenue) return false
  const before = sentence.slice(0, booking.index + booking[0].length + revenue.index)
  if (qualifyingNegative.test(before) || /(?:是否|能否|须核验|有待证实)[^，,。；;]{0,10}$/u.test(before)) return false
  const earlierPerformance = /(?:交付|验收|控制权转移|履约)(?:时点|日期)?[^，；。]{0,12}(?:(?:也|均|较.+)?提前|早于(?:原定|原计划|原合同))|(?:提前|前移)[^，；。]{0,9}(?:交付|履约|完成验收|转移控制权)/u.test(sentence)
  const recognition = /符合(?:其|公司)?(?:原有)?收入确认|满足(?:其|合同)?(?:收入)?确认条件|控制权(?:已)?转移|已?转移控制权|履约义务.{0,5}(?:已履行|完成)/u.test(sentence)
  return !(earlierPerformance && recognition)
}

const accountingProxy = /合同负债|预收(?:账款|款)|分地区(?:收入|营收)|(?:海外|境外)(?:汇总|合计|整体|总|相关分部|分部)?(?:收入|营收)/u
const unsignedDeviation = /显著(?:背离|偏离|变动|变化)|明显(?:背离|偏离|变动|变化)|上升或下降|不成比例/u
const datedOrder = /(?:受限型号|相关型号|涉及型号|具体客户|该客户|受影响客户|逐笔|逐份|逐项)[^。；]{0,16}(?:订单|合同)|(?:订单|合同)[^。；]{0,14}(?:明细|对应型号|客户型号|当地客户)/u
const orderEvidence = /签订日|签单日|新签|取消|撤单|拒签|变更|损失|交付延误|验收延迟|金额下降|签单金额|订单减少/u
const policyLink = /因(?:该|拟议|出口|新)?(?:许可|管制|限制|新规|规则|政策)|(?:许可|审批)[^。；]{0,10}(?:遭拒|被拒|未获批|超过合同|延误)|客户[^。；]{0,10}(?:注明|确认|函告|说明)[^。；]{0,12}(?:许可|政策|条款)/u
function proxyAsCommercialEffect(sentence, previous) {
  const carries = /^(?:若|如果|当)?(?:该指标|指标|受限相关量|上述(?:两?项)?指标|两项指标|观察值)/u.test(sentence)
  const facts = carries ? previous + '。' + sentence : sentence
  if (!accountingProxy.test(facts)) return false
  const claim = /(?:证明|说明|据此确认|意味着|表明|可认定|证实)[“「]?(?:存在)?(?:海外|受限型号|客户)?(?:新增订单|订单(?:增加|增长|减少|流失)|客户抢单|政策引起|政策影响已确认)|(?:推翻[“「]?(?:净方向(?:无法判定|不明)|未辨认出(?:政策|事件)?影响)|[“「](?:未辨认出(?:政策|事件)?影响|净方向(?:无法判定|不明))[^。；]{0,12}被推翻)|(?:方向|转为|净影响为)(?:明显|实质)?偏(?:利空|负面|正面|多)/u.exec(sentence)
  if (!claim || qualifyingNegative.test(sentence.slice(0, claim.index))) return false
  const matchedOrder = datedOrder.test(facts) && orderEvidence.test(facts)
  const onlyOrders = /(?:新增订单|订单(?:增加|增长|减少|流失)|客户抢单)/u.test(claim[0])
  return !(matchedOrder && (onlyOrders || policyLink.test(facts)))
}

// The sign of an estimate and the size of its plausible range answer different questions.
function unsupportedSmallMagnitude(sentence) {
  const unknown = /(?:净(?:影响)?方向|方向)(?:仍|尚)?(?:未定|不定|未知|不明|未明|无法判定|不能判断|无法判断|尚难判定)/u.exec(sentence)
  const limited = /(?:公司(?:整体)?|合并|整体|经营|净)?(?:影响|冲击)(?:幅度|程度|规模)?(?:较为|相对|很|较)?(?:有限|轻微|很小|较小|不大)/u.exec(sentence)
  if (!unknown || !limited) return false
  if (/(?:不能|不应|不宜|并非|未必|不意味|不等于|不足以|没有证据|还需验证)[^，。；]{0,12}$/u.test(sentence.slice(0, limited.index)) ||
      /^(?:[”」])?(?:的)?(?:说法|假定|假设|判断)?(?:尚待核实|缺少依据|证据不足|不能成立|未经证实|有待验证)/u.test(sentence.slice(limited.index + limited[0].length))) return false
  const premise = sentence.slice(0, limited.index)
  const exposure = /(?:受限|受影响|可能损失|涉及|涉事|延期)[^，。；]{0,16}(?:收入|订单|营业额|产能|支出|运费|成本|毛利|净利)[^，。；]{0,22}(?:占[^，。；]{0,12}(?:低|小|不足|不到|不超过|\d+%|\d+％)|上限|最多|封顶|不足|不超过)|(?:没有|无|不含)[^，。；]{0,9}(?:受限订单|受影响合同|受限客户)|(?:合同|条款)[^，。；]{0,16}(?:费用|赔偿|损失|付款)[^，。；]{0,8}(?:上限|封顶)/u.test(premise)
  const exposurePremise = /若|如果|只要|假设|已核实|合同(?:约定|明确)|公司(?:公告|披露)|经核对/u.test(premise)
  return !(exposure && exposurePremise)
}

// Identify an asserted accounting operation and its units, rather than treating a list of measures as a formula.
const quantity = '(?:累计)?(?:销量|销售量|出栏量|发运量|交付量|成交量|头数|件数|吨数)'
const money = '(?:累计)?(?:销售)?(?:收入|金额|成本|费用|净利|货款)'
const unlikeSum = new RegExp(quantity + '\\s*(?:与|和|加上?|减去?|[+＋−－])\\s*' + money + '|' + money + '\\s*(?:加上?|减去?|[+＋−－])\\s*' + quantity, 'u')
function deniedClaim(sentence, match) {
  const before = sentence.slice(0, match.index)
  const after = sentence.slice(match.index + match[0].length)
  return /(?:不(?:能|应|宜|可|足以)|无法|尚难|未能|未证实|没有证据|不能证明|不意味着|不等于)[^，,。；;]{0,16}$/u.test(before) ||
    /^[”」）)]?(?:的)?(?:结论|推论|计算|说法|公式)?(?:有误|不成立|无依据|没有依据|缺乏依据|尚待核验|尚待验证|未获证实)/u.test(after)
}
function mixesUnits(sentence) {
  const sum = unlikeSum.exec(sentence)
  if (!sum || deniedClaim(sentence, sum)) return false
  const before = sentence.slice(0, sum.index)
  const after = sentence.slice(sum.index + sum[0].length)
  // “分别比较销量与收入” is valid, as is pricing incremental units before adding or subtracting monetary amounts.
  if (/^[^，,]{0,28}[”」](?:的)?(?:写法|公式|算法|推论)(?:有误|不成立|缺乏依据)/u.test(after)) return false
  if (/分别(?:核对|列示|比较|对比|观察)|分项(?:核对|列示|比较)/u.test(before) &&
      !/(?:净额|利润|净损益)\s*[=＝]/u.test(before)) return false
  return /(?:净额|净收益|净损益|损益|利润|影响金额)\s*(?:[=＝]|等于|按|为)/u.test(before) ||
    /(?:相加|相减|加总|合计|之和)(?:后)?(?:扣|即为|作为|得到)/u.test(after) ||
    /[+＋−－]|加上|减去/u.test(sum[0]) && /(?:得到|即为|作为)(?:公司)?(?:净额|净损益|利润|金额)/u.test(after)
}

function lowerInputAsMarginPressure(sentence) {
  const input = /(?:收购|采购|原料|进货)(?:量与价|价与量|量价|价量|单价|价格|价)[^，,。；;]{0,7}(?:被压低|压低|下降|下跌|回落|走低|降低)/u.exec(sentence)
  if (!input) return false
  const rest = sentence.slice(input.index + input[0].length)
  const margin = /(?:屠宰(?:[\/与及、]肉食)?|加工|肉食|采购方|买方|下游)(?:业务|企业|环节|企业的|方)?(?:的)?(?:毛利率?|利润|盈利)(?:将|会|必然|一定|随之|因此)?(?:承压|下降|受损|下滑|减少)/u.exec(rest)
  if (!margin || deniedClaim(rest, margin) || deniedClaim(sentence, input)) return false
  const conditions = sentence.slice(0, input.index + input[0].length + margin.index)
  const measuredSpread = /(?:购销|加工|销售与采购|产品与原料)(?:价差|单位毛差)(?:已|亦|确实)?(?:缩窄|收窄|下降|减少)|(?:对外售价|成品售价|产品售价|出厂价|销售单价|对外结算价)[^，。；]{0,15}(?:跌幅|降幅)[^，。；]{0,8}(?:大于|超过|高于)[^，。；]{0,15}(?:采购|原料|收购|进货)|(?:减产|闲置|停工|开工不足|固定成本|成本摊薄|单位加工成本|产量下降)[^。；]{0,24}(?:超过|高于|大于|盖过|抵消不了|不能抵消)[^，。；]{0,14}(?:原料|采购|收购|进货|节省)/u.test(conditions)
  return !measuredSpread
}

// Gross profit is scoped to a transaction. The change in consolidated profit
// also includes the change in every other consolidated result, relative to a baseline.
const localBusiness = /(?:合同|订单|项目|单航次|航次|单店|单笔业务|单项业务)/u
const profitMeasure = /(?:净利(?:润)?|税后(?:净)?(?:收益|贡献))/u
const boundValue = String.raw`(?:[+＋−－-]?\s*\d[\d,.]*\s*(?:千|万|亿)?(?:元|美元|港元|欧元)?|(?:该|本|合同|项目|订单|单项|新增|当地|本笔)*(?:毛利|毛利润)(?:增量|贡献)?)`
const upperBound = new RegExp('(?:上限|上界)(?:应当|应|至多)?(?:约?为|是|等于|不超过|不得高于)?\\s*' + boundValue + '|(?:不(?:会|得|能)?超过|不(?:会)?高于|最多(?:为)?|至多(?:为)?|不大于|应?小于|应?低于|[≤<])\\s*' + boundValue, 'gu')
const localNet = /(?:合同|项目|订单|航次|门店|单项业务|[该本此]单)(?:的|自身|单项|单独)*(?:对(?:公司|集团)(?:合并)?净利(?:润)?的?(?:增量)?贡献|税后(?:贡献|收益)|净利(?:润)?(?:贡献|增量)?)|(?:按|仅就)(?:该|本|这笔)?(?:合同|项目|订单|航次|门店)单独(?:归集|核算)/u
const groupNet = /(?:集团|公司整体|全公司|合并)(?:同期|整体|本期|合并|层面|口径|的)*(?:净利(?:润)?|税后收益)/u
function profitBoundProblem(sentence, previous, event, quote) {
  if (!localBusiness.test([event, previous, sentence].join('')) || !profitMeasure.test(previous + sentence)) return false
  // A subject may continue after a semicolon, e.g. “集团净利润增量……；费用未知，上限100万元”.
  for (const bound of sentence.matchAll(upperBound)) {
    const lead = sentence.slice(0, bound.index)
    const context = previous + '；' + lead
    const lastProfit = [...context.matchAll(/净利润?|税后(?:净)?(?:收益|贡献)/gu)].at(-1)
    if (!lastProfit) continue
    const at = lastProfit.index + lastProfit[0].length
    const subject = context.slice(Math.max(0, lastProfit.index - 35), at + 15)
    const gap = context.slice(at)
    const following = sentence.slice(bound.index + bound[0].length)
    const currentClause = lead.split(/[，,；;。]/u).at(-1)
    const testedThreshold = /^(?:如果|假如|若|如|当|一旦|观察到)/u.test(currentClause) && /^[元万亿元）)]*(?:时)?[，,]?(?:则|将|应|可|需|触发|重新|复查|检查|查看)/u.test(following)
    const absoluteFloor = /(?:不|不得|不可|不能|不会|至少|不少于)$/u.test(lead) && /^(?:小于|低于|<)/u.test(bound[0])
    if (testedThreshold || absoluteFloor || /^(?:仅|只是|作为)(?:复核|观察|试验|压力测试)(?:的)?(?:阈值|门槛|条件)/u.test(following)) continue
    // An upper bound on fees, delay, or tax is not itself an upper bound on net profit.
    if (/(?:费用|运费|成本|税费|税率|收入|毛利|赔偿|补贴|销量|售价|时长)(?:的|以)?$/u.test(lead) ||
        /(?:费用|成本|税费|赔偿)(?:合计|总计)?\s*$/u.test(lead) ||
        /(?:可能|或许|有时|未必|不一定|也许|能否|是否)(?:会|将)?$/u.test(lead) ||
        deniedClaim(sentence, bound) || /(?:无法|不能|不宜|不可|没有依据)[^，,。；]{0,15}(?:断言|设定|认定|估为|证明)[^，,。；]{0,15}$/u.test(lead) ||
        /^(?:的)?(?:结论|假设|说法|判断)?(?:不成立|待证|无依据|没有依据)/u.test(sentence.slice(bound.index + bound[0].length))) continue
    const unknownProfitSubject = !groupNet.test(subject) && !localNet.test(context) && !localBusiness.test(subject)
    if (unknownProfitSubject && !groupNet.test(event + previous) && !/净利(?:润)?(?:增量|贡献)|集团其他业务/u.test(context)) continue
    const ownContribution = localNet.test(subject) || !groupNet.test(subject) && localNet.test(lead)
    const conditions = [event, quote, previous, lead].filter(Boolean).join('。')
    // A separately supplied consolidated ceiling is a different source of a
    // bound. It must use the same measure and limit as the statement being repeated.
    const directSource = [event, quote].some(source => typeof source === 'string' && source.split(/[。；]/u).some(item => {
      if (!/(?:披露|公告|审计|题设明确|预算明确|合同约定)[^。；]{0,32}(?:集团|合并)/u.test(item)) return false
      const delta = /净利(?:润)?(?:的)?(?:增量|变动|变化|增长额|增幅)|税后收益(?:增量|变动)/u
      return groupNet.test(subject) && groupNet.test(item) && delta.test(subject) === delta.test(item) &&
        item.includes(bound[0]) && !/(?:没有|尚未|未见|未能)(?:披露|公告)|能否|是否/u.test(item)
    }))
    if (directSource) continue
    const completeDeductions = /(?:其他|其余)(?:一切|所有)?(?:增量)?(?:损益|调整|项目|收支)(?:均|全部|都)?(?:为零|不变|仅为扣减|不产生正收益)|(?:没有|无|不含|不存在)(?:任何)?其他(?:收益|损益|调整|增减项|正向项目|加回|抵减)|(?:全部|所有)(?:其余|其他)?(?:增量)?(?:项目|调整|损益)(?:均|都|只|仅)(?:为)?(?:扣减|非正)|(?:仅|只)(?:扣除|涉及|包括)[^。；]{0,18}(?:费用|税费)/u.test(conditions)
    const nonnegative = /(?:费用|税项|税费|税款|扣减额|扣减项)[^。；，]{0,18}(?:非负|不小于零|不低于零|大于等于零|为零|均为正|大于零|为正数|严格为正)|(?:各项|所有|均为|都是|扣除)非负(?:费用|支出|扣减)/u.test(conditions)
    const positive = /(?:总扣减额|扣减总额|费用与税费合计|费用及税费合计|至少一项扣减)(?:严格|必定|均)?(?:大于零|为正)/u.test(conditions)
    const closesOtherChanges = /(?:其他|其余)(?:一切|所有|全部)?(?:业务|项目|损益|收支)[^。；，]{0,10}(?:与基期一致|较基期不变|均不变|保持不变|没有变动|均为零|不再产生损益|均无变化)|(?:除.{0,12}(?:合同|项目|订单)外)[^。；]{0,10}(?:无其他|没有其他)(?:业务|损益)/u.test(conditions)
    const groupChange = /净利(?:润)?(?:的)?(?:增量|变动|变化|增长额|增幅)|税后收益(?:增量|变动)/u.test(subject + gap.slice(0, 8))
    const noOtherProfit = /(?:除.{0,12}(?:合同|项目|订单)外)[^。；]{0,10}(?:无其他|没有其他)(?:业务|损益)|(?:其他|其余)(?:全部)?(?:业务|损益|项目)(?:的)?(?:当期损益)?(?:均|全部)?为零/u.test(conditions)
    const strictBound = /(?:小于|低于|^<)/u.test(bound[0]) && !/不(?:会)?高于/u.test(bound[0])
    // A report cannot supply a missing positive deduction by stating it as a fact.
    // A stress scenario or a quoted/given deduction can establish a conditional ceiling.
    if (strictBound && /税后(?:净)?(?:贡献|收益)/u.test(subject) && /(?:费用|税项|税费)[^。；]{0,20}(?:未知|待核|未给|未提供)/u.test(event)) {
      const scoped = /(?:若|如果|假设|假定|只要|在.{0,18}前提下)[^。；]{0,130}(?:费用|税费|税项|扣减)[^。；]{0,25}(?:为正|大于零)|(?:费用|税项|税费|扣减)[^。；]{0,20}(?:为正|大于零)(?:时|的情况下|\s*→)/u.test(previous + '。' + lead)
      const supplied = [event, quote].some(source => typeof source === 'string' && source.split(/[。；]/u).some(part =>
        /(?:本|该|此)(?:合同|项目|订单|航次|单项)[^。；]{0,36}(?:总扣减额|扣减总额|扣减额合计|费用与税费合计)[^。；]{0,8}(?:大于零|严格为正)/u.test(part) &&
        !/(?:未知|待核|未给|未提供|是否|未确认|无依据|不能认定|无法确认)/u.test(part)))
      if (!scoped && !supplied) return true
    }
    if (!(ownContribution || (groupChange ? closesOtherChanges : noOtherProfit)) ||
        !completeDeductions || !nonnegative || (strictBound && !positive)) return true
  }
  return false
}

// Output VAT collected separately on a tax-exclusive sale is a liability.
function deductsOutputVat(sentence, previous, event) {
  if (!/(?:不含税|未税)(?:收入|销售额|价款|售价|金额)|(?:收入|销售额|售价|价款)(?:为|按|均为)?(?:不含税|未税)/u.test([event, previous, sentence].join('。'))) return false
  const formula = previous + '；' + sentence
  const previousEnd = previous.length + 1
  const vat = /(?:销项增值税|增值税销项税额|销项税额|增值税(?:及附加|和附加|以及附加|本身|税额|税款)?)(?!附加|进项)/gu
  for (const match of sentence.matchAll(vat)) {
    const after = sentence.slice(match.index + match[0].length)
    if (/^(?:附加|相关附加|的附加|附加税|不可抵扣进项|不得抵扣进项)/u.test(after)) continue
    const lead = formula.slice(0, previousEnd + match.index)
    const measure = [...lead.matchAll(/净利润?|毛利(?:润)?|税后(?:贡献|收益)|利润总额|现金流(?:量)?|现金净流入|含税回款|含税货款|银行存款/gu)].at(-1)
    if (!measure || /现金|回款|货款|银行/u.test(measure[0])) continue
    const bridge = lead.slice(measure.index + measure[0].length)
    if (!/(?:[−﹣－-]|(?:再|须|还须|应)?扣(?:除|减|去)?|减去|减掉)[^。；，,]{0,22}$/u.test(bridge) ||
        /[。；，,](?:若|假设|查询|分别核对)[^。；，,]*$/u.test(bridge) ||
        deniedClaim(sentence, match) || /^(?:[”」])?(?:的)?(?:做法|处理|计算)?(?:错误|有误|不成立)/u.test(after)) continue
    return true
  }
  return false
}

function assumesGroupProfit(sentence, event) {
  if (!localBusiness.test(event + sentence) || !/(?:其他|其余)(?:业务|损益|项目)[^。；]{0,22}(?:未知|未给|不明|缺失)|(?:未给出|缺少)(?:其他|其余)(?:业务|损益)/u.test(event + sentence)) return false
  const formula = /(?:集团|合并|公司整体)(?:同期)?净利润?(?:的)?(?:增量|变动|变化)?\s*(?:[=＝]|等于)\s*(?:(?:该|本|此)?(?:合同|项目|订单)毛利(?:贡献|增量)?|[+＋]?\d+(?:\.\d+)?(?:万元|亿元|元))[^。；]{0,50}(?:[−－-]|减去|扣除)/u.exec(sentence)
  if (formula && !deniedClaim(sentence, formula) && !/(?:再加|加上|[+＋])(?:本期|集团|同期)*(?:其他|其余)(?:业务|项目|损益)|其他(?:业务|损益)[^，。；]{0,8}(?:均不变|较基期不变|为零)/u.test(sentence + event)) return true
  const tilt = /(?:集团|合并|公司整体)(?:同期)?净利(?:润)?(?:增量|贡献|变动)?(?:仍|方向)?(?:倾向|大概率|通常|默认|预计)(?:于|为|是|会)?(?:正|改善|增长)|[“「](?:集团)?净利(?:润)?贡献为正[”」]的倾向判断/u.exec(sentence)
  if (!tilt || deniedClaim(sentence, tilt)) return false
  return !/(?:若|如果|仅当)[^。；]{0,110}(?:集团其他业务|其他损益)[^，。；]{0,12}(?:不变|为零)[^。；]{0,60}(?:费用|税费)[^，。；]{0,10}(?:低于|小于|已结算)/u.test(sentence)
}

// A change in payments, credit exposure, allocated cost, or contract price
// affects a different observable. Check each alternative premise against the
// proposed change to recognized revenue or gross profit.
const accountingAdvice = {
  magnitude: '量价未显著偏离或缺专项披露，只能说尚未辨认出影响。要断言幅度轻微，须用同口径收入、成本差和测量精度约束净影响，或给可检验的界限。',
  eventChange: '实际销售总收入减新增成本混用了总额与增量。应以同主体同期间的实际收入减无事件可比收入，再减两种情形的成本差；核对不重复扣减，反事实无法估计时保留未知。',
  comparator: '具名同行只是待筛的对照候选。先核实其同期地区、客户或线路敞口及可比性，不能把未经核实的公司直接列为未受影响。',

  netContribution: '单项毛利为正还不能确定税后贡献为正。核对同一交易全部其他收益和费用、税项后的净扣减；只有其总额小于该笔毛利时才能确定为正。费用金额未知可保留正、零、负三种可能。',
  aggregate: '分部合计可作背景或异常线索，不能从分部变动识别单笔合同何时入账、归集多少成本。须见公开单列、可合法取得的本合同明细，或同范围完整剔除其余业务后的可复核勾稽；缺少时单笔待核。',
  access: '研究者未取得凭据，只能保留“合同确认状态未核实”。只有履约条件实际未满足、控制权尚未转移或已证实跨期才能判断确认期间；其他备选原因要各自核实。',
  payment: '收款、开票差异先核付款期、应收账款和含税口径。改动收入或毛利另需实际交易价格、已履约数量或控制权转移的证据；合同列有退货权不等于发生退货。',
  credit: '坏账或逾期应先判断信用减值，对净损益按减值变动核算；单凭坏账不能冲减已履约销售的营业收入或毛利。实际退货、价格调整须另证。',
  allocation: '先区分正常归属本单的成本、误分入的他单成本、遗漏的本单成本和跨期项目。归属未决只能复核；确认不应计入并剔除后，收入及其他成本不变则毛利提高，漏记本单成本则反向。',
}
const accountingClaim = /(?:毛利(?:率)?(?:与净利(?:润)?)?|(?:营业|销售)?收入)([^，,。；;：:→]{0,17}?)(下调|下修|调低|下降|减少|受损|低于|上调|上修|提高|增加|重计|另行计量|重新计量|无法确认|不能确认|顺延|改期)|(?:下调|下修|调减|冲减|上修|上调|提高|重计|重新计量|推迟确认)(?:已确认的?)?(?:单项|营业|销售|合同)?(?:收入|毛利)/gu
const signsPayment = /(?:回款|收款|发票|开票|付款)[^，,。；;]{0,26}(?:不符|不一致|偏离|差异|晚于|少于|逾期|不足|延迟|少收)|(?:未(?:按期|及时)?(?:付款|回款|开票)|少开票|未收款)/u
const signsCredit = /坏账|信用减值|应收账款减值/u
const signsAllocation = /(?:成本|台账|已列费用)[^，,。；;]{0,25}(?:分摊|非增量|非本单|不相关|(?:含有?|混入|计入|摊入|来自)(?:了)?其他(?:项目|订单)|并非全部|未全部|跨期)|(?:分摊|误计|混入)[^，,。；;]{0,8}(?:非本单|非增量|其他(?:项目|订单))|实际确认金额.{0,15}不符.{0,20}成本归属/u
const changedPriceOrPerformance = /(?:实际|已经|确已|发生|证实|确认|已执行|生效的)(?:销售)?(?:退货|折让|降价|减价|提价|减少交付|少交付)|(?:退货|折让|调价|价格调整)(?:已经?发生|已经?执行|已经?生效|已经确认|金额已确定)|(?:交易价格|实际不含税售价|实际成交价|实际交付量)[^，,。；]{0,8}(?:降低|减少|下降|低于|上升|增加|高于)|(?:验收|交付|履约|控制权转移)[^，,。；]{0,12}(?:未完成|未能完成|延迟|跨期|未发生|失败)|(?:尚未|未能|未完成)(?:履约|交付|验收)|控制权(?:尚)?未转移|可变对价(?:估计|约束)[^，。；]{0,12}(?:已重新核定|有证据下调|有证据上调|已据实修订)/u
const amountAfterOffsets = /(?:收入降幅|收入损失|额外成本|漏记的?本单成本|新增归属成本)[^。；]{0,15}(?:超过|大于|高于)[^，。；]{0,8}(?:剔除额|误分金额|剔除金额|多计金额)/u
const omittedCost = /(?:漏(?:记|计)|遗漏|少计|未计入)[^，。；]{0,18}(?:本单|本项目|该合同|该航次|本批)[^，。；]{0,15}(?:成本|材料|运费|人工)/u
const confirmedRemoval = /(?:剔除|扣除|转出|移除|冲回)[^，。；]{0,15}(?:他单|其他订单|外项目|误分|误计|重复|不属于|多计|非本单)(?:[^，。；]{0,8}成本)?|(?:他单|其他订单|多计|误分|误计|重复|非本单)[^，。；]{0,18}(?:已剔除|应剔除|予以剔除|已转出|剔除后)/u

const positiveContribution = /(?:税后(?:净)?(?:贡献|收益)|单项净利(?:润)?贡献)(?:仍|就是|一定|必然|将|方向)?(?:为正|是正的|正向|大于零|为正数)/u
const segmentTotal = /(?:集团|公司|分部|区域|产品线|事业部|板块|门店合计)(?:的|同期|合并|总计|整体|总|合计|累计|汇总|披露的|的同比)*[^。；，,]{0,10}(?:营收|收入|营业成本|毛利|销售额|合同负债)|(?:分部|产品线|事业部|板块)(?:数据|总数|合计|总额)/u
const singleContract = /(?:该|本|这|某)(?:一?[笔份项])?(?:合同|订单|项目|交易|航次)|一[笔份项][\p{Script=Han}]{0,9}(?:合同|订单|项目)|单笔|单项合同|本单/u
const missingAccess = /(?:未能?|没能|没有|无法|不能|未曾)(?:取得|获(?:取|得)?|查到|见到|拿到|检索到|披露|公开|看到)[^。；，,]{0,22}(?:凭据|凭证|合同|单据|验收单|交付单|记录|资料|明细)|(?:未获|未得到|未经|尚无)[^，。；]{0,25}(?:证实|印证|佐证|证明|披露)|(?:凭证|凭据|单据|验收单|验收记录|交付单|确认明细)(?:尚未公开|不可获取|未公开|无法取得|未获披露|缺失)/u
const statusConclusion = /(?:本期|当期)?(?:不予|不能|不|尚未|无法|未|不得)(?:在当期|在本期)?(?:确认|计入|入账)(?:销售|合同)?收入|(?:收入|营收)(?:因而|即|应|便|必须)?(?:未|不能|不得|不|无法)(?:在当期|在本期)?(?:确认|入账)|(?:毛利(?:贡献)?|收入|确认日|确认期)(?:本期|应当|因此|应|已|将)?(?:为零|为0|延后|延期|顺延|跨期)/u
const itemizedRecord = /(?:本单|这笔合同|本合同|该(?:合同|订单|项目))[^，。；]{0,22}(?:单列|逐笔|交易编号|合同编号|确认分录|收入明细|入账明细|验收记录)|(?:披露|报表附注|结算单|总账|明细账)[^，。；]{0,15}(?:单独列明|单列|逐笔列示)[^，。；]{0,16}(?:合同|订单|项目)|(?:剔除|扣除|逐项勾稽)[^，。；]{0,18}(?:其余|其他)(?:所有|全部)?(?:合同|订单|收入|成本|项目|业务)[^，。；]{0,22}(?:同口径|余额|勾稽|仅余|仅剩)|(?:分部|产品线)[^，。；]{0,12}(?:只有|仅有|仅含|只含)(?:本单|这一笔|该合同|本合同)/u
const actualNonperformance = /(?:公告|客户签函|客户|验收报告|交付记录|原始记录|独立证据|履约台账)[^，。；]{0,22}(?:证实|确认|明示|记录|书面说明|书面拒绝)[^，。；]{0,16}(?:未履约|尚未交付|未交付|拒绝验收|尚未验收|未验收|验收(?:晚于|延迟|推迟)|控制权(?:尚)?未转移)|(?:客户|买方)(?:已|明确)?书面拒绝验收|实际验收日期(?:确实|已)?(?:晚于|超过)|合同约定[^，。；]{0,24}(?:验收|签收)[^。；]{0,28}(?:客户|买方)(?:确认|书面说明)(?:尚)?未(?:验收|签收)/u

function numericallyCoveredMargin(facts, event) {
  const expected = contractGrossProfit(event)
  const stated = /(?:合同|订单|项目|航次|单笔|本单)(?:的)?毛利(?:为|等于|是|＝|=)?([0-9]+(?:\.[0-9]+)?)([亿万千]?(?:美|港|欧)?元)/u.exec(event)
  const gross = expected || (stated && {amount:stated[1],unit:stated[2]})
  if (!gross || gross.amount.length > 12) return false
  const deductions = /(?:净扣减额|净扣减总额|扣减总额|全部扣减|费用与税费|税费和费用|费用及税项|扣减额合计)[^，。；]{0,10}?(?:合计)?(低于|小于|少于|为|合计为|等于)([0-9]+(?:\.[0-9]+)?)([亿万千]?(?:美|港|欧)?元)/u.exec(facts)
  if (!deductions || deductions[2].length > 12 || deductions[3] !== gross.unit) return false
  return /低于|小于|少于/u.test(deductions[1])
    ? Number(deductions[2]) <= Number(gross.amount) : Number(deductions[2]) < Number(gross.amount)
}

function scopedClaims(sentence, previous, event) {
  const findings = []
  const positive = positiveContribution.exec(sentence)
  if (positive && localBusiness.test(event + previous + sentence) && !deniedClaim(sentence, positive)) {
    const before = sentence.slice(0, positive.index)
    const after = sentence.slice(positive.index + positive[0].length)
    const qualified = /(?:可能|也许|未必|不能断言|能否|是否|不能推定)[^，,。；]{0,5}$/u.test(before) ||
      /^(?:的)?(?:说法|结论|判断)?(?:无依据|尚待核实|不成立)|^[、，,或][^；。]{0,10}(?:为零|为负|也可能)/u.test(after) ||
      /(?:若|如果|仅当)[^，,]{0,16}$/u.test(before) && /^[，,](?:则|将|须|需)/u.test(after)
    const facts = [event, previous, before].join('。')
    const usableComparison = facts.split(/[。；]/u).filter(part => !/(?:是否|能否|未(?:能)?证实|尚未确认|无法确认|无法证实|没有证据|并不低于|不一定低于)/u.test(part)).join('。')
    const complete = /(?:无|没有|不存在)其他(?:增减项|损益|收支)|(?:所有|全部)(?:可归属|增量|相关|其他)*(?:净扣减|损益增减项)|净扣减总额/u.test(usableComparison)
    const underMargin = /(?:净扣减额|净扣减总额|扣减总额|全部扣减|费用与税费|税费和费用|费用及税项|扣减额合计)[^，。；]{0,13}(?:低于|少于|小于)[^，。；]{0,9}(?:单笔|本单|合同|项目|单项)?毛利/u.test(usableComparison)
    const positiveGross = /(?:合同|项目|订单|本单|单笔)(?:的)?毛利(?:为正|大于零|为[1-9]\d*(?:\.\d+)?[万千亿]?元)/u.test(usableComparison) || Number(contractGrossProfit(event)?.amount) > 0
    const noDeductions = /(?:全部|所有|各项)(?:其他)?(?:扣减额|增量费用和税费|费用与税费|损益调整)(?:均|全部)?为零/u.test(usableComparison)
    // An unknown amount is not a positive residual. A bound relative to the very
    // same gross profit is sufficient, even when no absolute number is published.
    if (!qualified && /(?:费用|税项|税费|可归属支出)[^。；]{0,23}(?:未知|待核|未给|未提供|不明)|具体金额(?:取决于|尚待)/u.test(event + sentence) &&
        !(complete && (underMargin || numericallyCoveredMargin(usableComparison, event) || noDeductions && positiveGross))) findings.push(['netContribution', sentence.slice(Math.max(0,positive.index-16),positive.index+positive[0].length+27)])
  }
  const priorSegment = /^(?:若分部|若其|由此|这(?:就)?说明|因此|则说明|若该分部|据此)/u.test(sentence) && segmentTotal.test(previous)
  const segment = segmentTotal.exec(sentence) || (priorSegment ? segmentTotal.exec(previous) : null)
  if (segment) {
    const context = (priorSegment ? previous + '。' : '') + sentence
    const conclude = /(?:则说明|因此|意味着|证实|证明|判定|据此|据以|则可认定)[^。；，,]{0,22}(?:合同|订单|项目|本单|交易)[^。；，,]{0,26}(?:未在当期确认|尚未确认|确认|入账|顺延|延期|成本归属有误)|(?:区分|确定|算出)[^。；，,]{0,10}(?:当期确认与顺延金额|本单确认金额|单笔确认金额)|核对(?:本单|该合同|这笔订单)是否已在[^。；]{0,35}(?:分部|产品线)[^。；]{0,40}(?:体现|入账)/u.exec(sentence)
    const priorEvidence = conclude ? (priorSegment ? previous + '。' : '') + sentence.slice(0,conclude.index) : ''
    const matched = priorEvidence.split(/[。；，,]/u).some(part => itemizedRecord.test(part) &&
      !/(?:待查|拟查|尚未|未获|未取得|未单列|将查|以后再查|打算|尚待|没有|无法取得|能否)/u.test(part))
    if (conclude && !deniedClaim(sentence,conclude) && !/(?:不能|不足以|不表示|不代表|无法)[^，,]{0,8}$/u.test(sentence.slice(0,conclude.index)) &&
        singleContract.test(event + context) && !matched) {
      findings.push(['aggregate', segment[0] + '…' + sentence.slice(conclude.index,conclude.index+36)])
    }
  }
  const missing = missingAccess.exec(sentence)
  if (missing) {
    const tail = sentence.slice(missing.index + missing[0].length)
    const outcome = statusConclusion.exec(tail)
    const deniesImplication = /(?:不能|不可|不应)(?:仅|单)?(?:据|凭|因|由)[^，,。；]{0,16}$/u.test(sentence.slice(0,missing.index)) &&
      !/[，,](?:但|仍|可是|必须)/u.test(tail.slice(0,outcome?.index || 0))
    if (outcome && !deniesImplication && !/^是否|^能否/u.test(tail.slice(outcome.index + outcome[0].length)) &&
        !/(?:能否|是否|无法判断|不能确定|不能断言|不能(?:据此)?(?:判断|推定|说明|证明)|不足以证明|不代表)[^，,→]{0,10}$/u.test(tail.slice(0,outcome.index))) {
      const basis = sentence.slice(0,missing.index + missing[0].length + outcome.index)
      // If documentation is merely missing OR a real delivery failure occurred,
      // only the latter branch could support a deferral.
      const records = basis.split(/或者|或(?!许|可|能)/u).find(s => missingAccess.test(s)) || basis
      if (!actualNonperformance.test(records)) findings.push(['access',missing[0] + '…' + outcome[0]])
    }
  }
  return findings
}

function accountingLinks(sentence) {
  const findings = []
  for (const claim of sentence.matchAll(accountingClaim)) {
    if (deniedClaim(sentence, claim) || /(?:并非|不代表|不等于|不表示|未必|不能说明)[^，,。；]{0,12}$/u.test(sentence.slice(0,claim.index)) ||
        /^[”」]?(?:的)?(?:因果关系|说法|推断)(?:有误|不成立|没有依据)/u.test(sentence.slice(claim.index + claim[0].length)) || /(?:是否|能否|不能据此|不足以|并不意味|不应|不宜|不得|未必|不会|未经核实不能)/u.test(claim[1] || '') ||
        /(?:需核查|待核实|检查是否|无法判定|不能确定)[^，,]{0,15}$/u.test(sentence.slice(0, claim.index))) continue
    const premise = sentence.slice(0, claim.index)
    const pieces = premise.split(/(?:或者|或是|或(?!许|可|将|能|有))/u)
    const gross = /毛利/u.test(claim[0])
    const downward = /下调|下修|调低|下降|减少|受损|低于|冲减|调减/u.test(claim[0])
    const upward = /上调|上修|提高|增加/u.test(claim[0])
    for (const [key, trigger] of [['payment', signsPayment], ['credit', signsCredit], ['allocation', signsAllocation]]) {
      if (key === 'allocation' && !(gross && (downward || upward))) continue
      const hit = trigger.exec(premise)
      if (!hit || /(?:未|不|没有)(?:混入|含有?|包含|多计|发生)/u.test(hit[0])) continue
      const driver = pieces.find(part => trigger.test(part)) ?? premise
      if (key === 'allocation' && ((downward && amountAfterOffsets.test(driver)) ||
          (downward && omittedCost.test(driver) && !/混入|误分|并非全部|他单|其他订单|非本单/u.test(driver)) ||
          (upward && confirmedRemoval.test(driver) && /(?:收入|售价|价格)[^，。；]{0,7}(?:不变|相同|维持原额)/u.test(driver)))) continue
      const commonEvidence = premise.split(/但(?:同时)?|另有(?:独立)?(?:证据|记录)|且另据/u).slice(1)
      if ((key === 'credit' || key === 'payment') &&
          (changedPriceOrPerformance.test(driver) || commonEvidence.some(s => changedPriceOrPerformance.test(s)))) continue
      const link = premise.slice(hit.index, hit.index + 26).trim()
      findings.push([key, link + (premise.length - hit.index > 26 ? '…' : '') + claim[0]])
    }
  }
  return findings
}

function oneWayReconciliation(sentence) {
  const difference = /(?:收入|成本|结算额|确认金额|归集金额|实际金额|结算金额)[^。；，,]{0,42}(?:不符|不一致|有出入|存在差异|有所偏离|有偏差|出现差异)/u.exec(sentence)
  if (!difference || !/(?:毛利|盈利|利润|结论|测算|预测)/u.test(sentence)) return false
  const after = sentence.slice(difference.index + difference[0].length)
  const revision = /下修|调低|调减|下调|上修|调高|调增|上调|改期|推迟确认/u.exec(after)
  if (!revision || deniedClaim(after, revision)) return false
  if (/(?:不能|不应|不可|不足以)(?:仅)?(?:因|凭|据)[^，,；。]{0,50}$/u.test(sentence.slice(0, difference.index + difference[0].length + revision.index))) return false
  if (/^(?:毛利|利润)?[”」](?:的)?(?:说法|结论|做法)(?:没有依据|无依据|不成立|有误)/u.test(after.slice(revision.index + revision[0].length))) return false
  const routes = after.slice(0, revision.index + revision[0].length + 18)
  if (/(?:上修|调增|调高|上调)[或、和/与到至者\s]*(?:也可|可能)?(?:下修|调减|调低|下调)|(?:下修|调减|调低|下调)[或、和/与到至者\s]*(?:也可|可能)?(?:上修|调增|调高|上调)/u.test(routes)) return false
  const conditions = sentence.slice(0, difference.index + difference[0].length + revision.index)
  const down = /下修|调低|调减|下调/u.test(revision[0])
  const up = /上修|调高|调增|上调/u.test(revision[0])
  const lowerRevenue = /(?:收入|售价|销售额|结算收入)(?:实际|确认额|较原定)?(?:下调|减少|下降|低于|少于|更低)/u
  const higherCost = /(?:营业成本|成本|单位成本)(?:实际|发生额|较原定)?(?:上升|增加|高于|多于|更高)/u
  const higherRevenue = /(?:收入|售价|销售额|结算收入)(?:实际|确认额|较原定)?(?:上调|增加|上升|高于|多于|更高)/u
  const lowerCost = /(?:营业成本|成本|单位成本)(?:实际|发生额|较原定)?(?:下降|减少|低于|少于|更低)/u
  if (up || down) {
    const loss = lowerRevenue.test(conditions) || higherCost.test(conditions)
    const gain = higherRevenue.test(conditions) || lowerCost.test(conditions)
    const plausible = down ? loss && !gain : gain && !loss
    // If the sign is already established by a like-for-like gross profit comparison, use it directly.
    const net = down ? /(?:已核|实际|重算后)(?:单项|合同|项目)?毛利(?:减少|低于|下降)/u : /(?:已核|实际|重算后)(?:单项|合同|项目)?毛利(?:增加|高于|上升)/u
    return !plausible && !net.test(conditions)
  }
  return !/(?:验收|交付|控制权转移|收入确认)[^，。；]{0,18}(?:跨期|推迟|延后|未完成|早于|晚于)|未在[^，。；]{0,16}(?:履约|完成|交付|验收)/u.test(conditions)
}

// An insensitive observation does not bound the effect. A measured equivalence
// range or a reconciled amount below a declared threshold answers a different question.
const nonDetection = /(?:无|未见|未有|没有|未出现|未发现|未)(?:明显|显著|可辨|可识别)?(?:偏离|变化|变动|差异|下降|下滑|波动)|(?:量价|销量|均价|售价|销售额|订单量)(?:均)?(?:平稳|持平|稳定)|(?:差异|偏离)(?:不显著|不明显)/u
const missingExpense = /(?:未(?:见|有|获)|没有|缺少|无)[^。；，,]{0,24}(?:披露|证据|记录)|(?:成本|支出|损失|费用)[^，。；]{0,8}(?:未单列|未披露|未公开)/u
const smallResult = /(?:净?(?:影响|冲击)(?:趋近|趋于|偏向|大致|相对|较为|较|很|为|仍)?(?:轻微|中性|有限|很小|较小|不大|可忽略)|(?:轻微|有限)(?:净)?影响)/u
function unmeasuredMagnitude(sentence, previous) {
  const claim=smallResult.exec(sentence)
  if (!claim || deniedClaim(sentence,claim) || /(?:是否|能否)(?:据此)?[^，,。；]{0,8}$/u.test(sentence.slice(0,claim.index))) return null
  const before = sentence.slice(0, claim.index)
  const after = sentence.slice(claim.index + claim[0].length)
  if (/(?:可能|也许|若|假设)(?:是|为)?$/u.test(before) &&
      /^(?:[，,、]?(?:亦|也|还)?可能|[，,](?:则|应|再)|[，,]?(?:仍待|需核))/u.test(after)) return null
  const context=(/^(?:故|从而|因此|据此|所以|则|可见|应改为)/u.test(sentence.trim()) ? previous+'；' : '')+sentence.slice(0,claim.index)
  if (!nonDetection.test(context) && !missingExpense.test(context)) return null
  if (/(?:需核实|仍待证实|未获证实|不成立|不能证实|缺乏依据|不能成立)/u.test(sentence.slice(claim.index+claim[0].length,claim.index+claim[0].length+10))) return null
  const bounded = /(?:等效(?:性)?检验)(?:已)?(?:通过|证实)|(?:区间上界|置信区间|误差上界|最大损失|收入与成本差额|净损益差额|净影响绝对值|净损益变动)[^。；]{0,26}(?:落在|小于|低于|不超过|未达)[^。；]{0,18}(?:界限|阈值|门槛|元|%|％)/u
  const reconciled = /(?:实际|相对基准|对照)(?:营业|销售)?收入差[^。；]{0,65}(?:全部|对应|实际)?成本差[^。；]{0,35}(?:低于|小于|不超过)[^。；]{0,15}(?:阈值|门槛|界值)/u
  if (context.split(/[；。]/u).some(c => {
    const bound = bounded.exec(c) || reconciled.exec(c)
    return bound && !deniedClaim(c,bound) && !/(?:尚不清楚|仍待核实|未知)(?:是否)?[^，。；]{0,10}$/u.test(c.slice(0,bound.index))
  })) return null
  return claim
}

const revenueLevel = /(?:(?:销量|销售量|交付量|发运量|客运量|运量|数量|件数)\s*(?:[×*＊]|乘以?)\s*(?:实际|平均|对外|含税|不含税|结算|成交|销售|实现)*(?:单价|售价|价格|均价)|(?:(?:总|实际|全期|销售|营业|结算)*)收入)\s*(?:[−－-]|扣除|扣减|减去?)\s*(?:新增|额外|增量)(?:营业|运输|经营|履约)?(?:成本|支出|运费|费用)/u
function levelAsEventChange(sentence, previous, event) {
  const formula=revenueLevel.exec(sentence)
  if (!formula || deniedClaim(sentence,formula) || /(?:新增|增量|多出|增加的|变动的|额外)(?:的)?$/u.test(sentence.slice(0,formula.index))) return null
  const context=previous+'；'+sentence
  if (!/(?:本次|该|本)事件(?:的)?(?:影响|损益|净额|贡献)|(?:归因|归属于)(?:本次|该|本)(?:事件|政策)|净(?:影响|方向|损益|效应)|(?:改为|判断为|转为)[^，；]{0,6}(?:负面|正面)|据此入榜|事件(?:带来|造成|导致)的(?:损益|损失|收益)/u.test(context)) return null
  if (/(?:不能|不应|不可|不足以|无法|并非|不等于)[^，,。；]{0,18}(?:净影响|归因|事件损益|影响金额)|(?:算法|计算|公式)(?:不成立|有误|缺乏依据)/u.test(sentence.slice(formula.index+formula[0].length))) return null
  // The same total can be compared with its no-event counterpart, or equal
  // incremental sales for a genuinely additional transaction with a zero base.
  const revenueDelta=/(?:再)?(?:减去?|扣除|相减|相比|对比|比较|之差|扣回)[^，,。；]{0,16}(?:无事件|若无[^，。；]{0,8}|未受影响|反事实|原计划|可比基准|基准情形)[^，,。；]{0,14}(?:收入|毛利|损益)|(?:无事件|反事实|原计划|可比基准)[^，,。；]{0,14}(?:收入|毛利|损益)(?:之差|相减|的差额|作差)/u
  const zeroBase=/(?:无事件|未发生|无此事件|原计划)[^。；]{0,24}(?:收入|销量|销售额|订单额)(?:本)?(?:均)?为零|(?:完全|全部|纯)?新增[^，。；]{0,12}(?:业务|订单|合同)[^。；]{0,38}(?:不挤占|不替代|不影响其他订单)/u
  if (revenueDelta.test(sentence) || zeroBase.test(event+'。'+sentence)) return null
  return formula
}

// A named comparator needs its own exposure check. Merely looking up a peer's
// disclosure, or explicitly proposing it subject to screening, makes no factual claim.
const unaffectedPeers = '(?:未受影响|未受波及|未受冲击)(?:的)?(?:同行(?:公司|企业)?|同业(?:公司|企业)?|可比(?:公司|企业)|对照(?:公司|企业|组)|同行业公司)'
const peerGroups = [
  new RegExp(unaffectedPeers + '[（(]([^（）()；。]{2,75})[）)]', 'gu'),
  new RegExp('(?:将|把|以|选择|采用)([a-zA-Z0-9\u4e00-\u9fff、]{2,38}?)(?:列为|用作|当作|视作|作为|充当|为)' + unaffectedPeers, 'gu'),
]
function namedComparator(sentence, proofs) {
  for (const pattern of peerGroups) for (const match of sentence.matchAll(pattern)) {
    const before = sentence.slice(0,match.index)
    const after = sentence.slice(match.index+match[0].length)
    if (deniedClaim(sentence,match) || /(?:候选|备选|待筛|可能|假定|假设)(?:的|为)?$/u.test(before) ||
      /(?:先|须|需|待|仅在)[^，。；]{0,14}(?:核实|核查|确认|核对)[^。；]{0,55}(?:确未受影响|是否受影响|敞口|区域|线路|暴露)|(?:仅|暂)(?:作为|作|列为)?(?:候选|备选)/u.test(after)) continue
    const names = match[1].split(/[、,，及与]/u).map(s=>s.trim()).filter(Boolean)
    // A set chosen by eligibility is not an assertion about any identified firm.
    if (/经核实|无敞口|未受阻|核实后|可比样本|无重叠|已确认|匹配的|符合条件|同行业企业|其他企业|其他公司/u.test(match[1])) continue
    const sourceClauses = proofs.flatMap(s=>s.split(/[。；！？，,\n]|但|而/u))
    const unaffected = c => /不受(?:本次|该|此次|此轮)?[^，。；]{0,10}影响|未受(?:该|本次|此次|此轮)?[^，。；]{0,10}(?:影响|波及)|(?:区域|线路|客户|业务)(?:均)?(?:无重叠|不重合)/u.test(c) &&
      !/是否|未知|未确认|未明确|尚待|不能认定|无法确认|无法证实|并非|不代表|未能证实|若|如果/u.test(c)
    if (!names.length || names.every(name=>sourceClauses.some(c=>c.includes(name) && unaffected(c)))) continue
    // A separately tested precondition within this sentence can establish a hypothetical control.
    if (/(?:若|如|当|仅在)[^。；]{0,30}(?:已)?(?:核实|确认|查证)[^。；]{0,90}(?:未受影响|未受波及|无敞口|不重合)/u.test(before) &&
        names.every(name=>before.includes(name))) continue
    return match
  }
  return null
}

export function operatingInferenceProblems(report, precedents = [], { rankedOnly = false } = {}) {
  const sections = rankedOnly ? [
    ['净效应对照', report.logicReview?.netTest], ['累计损益', report.logicReview?.carryover], ['同前提反证', report.logicReview?.samePremiseFalsifier],
    ['恢复核验', report.logicReview?.recoveryTest], ['另行情景', report.logicReview?.changedPremise],
    ...[...(report.bullish || []), ...(report.bearish || [])].flatMap(row => [row.mechanism, row.watch, row.verifyReason].map(value => [row.ticker || '公司行', value])),
    ['有利条件', report.logicReview?.upside], ['不利条件', report.logicReview?.downside],
  ] : [
    ['摘要', report.summary?.overall], ['置信依据', report.summary?.confidenceRationale],
    ...['question', 'overturn'].map(key => ['核验卡', report.verificationPlan?.[key]]),
    ['净效应对照', report.logicReview?.netTest], ['累计损益', report.logicReview?.carryover], ['同前提反证', report.logicReview?.samePremiseFalsifier],
    ['恢复核验', report.logicReview?.recoveryTest], ['另行情景', report.logicReview?.changedPremise],
    ...[...(report.bullish || []), ...(report.bearish || [])].flatMap(row => [row.mechanism, row.watch, row.verifyReason].map(value => ['公司行', value])),
    ['有利条件', report.logicReview?.upside], ['不利条件', report.logicReview?.downside],
    ...(report.falsifiers || []).map((s, i) => ['失效条件' + (i + 1), s]),
    ...(report.perspectives || []).flatMap(p => {
      const quote = p.reasoning?.supportMode === 'documented' ? p.reasoning.quote : undefined
      const label = {politics:'政策视角',industry:'产业链视角',history:'历史视角',conspiracy:'非主流视角',adversarial:'反方视角'}[p.id] || p.title
      return [['结论',p.narrative],['依据',p.reasoning?.basis],['传导',p.reasoning?.mechanism],['反证',p.reasoning?.countercase],
        ['争点',p.critique?.question],['支持观察',p.critique?.ifConfirmed],['反向观察',p.critique?.ifRefuted],
        ...(p.mechanisms || []).map((item,i)=>['路径'+(i+1),item]),
        ...(p.companyImpacts ?? []).flatMap(row=>companyImpactPassages(row).map(([field,value])=>[row.ticker+' '+field,value])),
        ['公司证据缺口',p.companyGap]].map(([part,value])=>[label + '·' + part,value,quote])
    }),
  ]
  const issues = new Set()
  const audit = new Map()
  const comparatorProofs = [report.event, ...(report.perspectives || []).filter(p=>p.reasoning?.supportMode === 'documented' && p.reasoning.sourceRef).map(p=>p.reasoning.quote),
    ...[...(report.bullish || []), ...(report.bearish || [])].flatMap(row=>(row.evidence || []).filter(e=>e.scope==='exposure' && e.url).map(e=>row.name+'：'+e.detail))].filter(s=>typeof s==='string')

  const noDifference = /无(?:明显|显著|超额|可见|可辨|实质)(?:变化|差异|波动|影响)|(?:未见|未出现|没有)(?:显著|明显|超额)(?:变化|差异|波动)|并无超额变化|(?:总量|均值|总体销量|总收入)(?:保持|基本)?平稳/u
  const attribution = /(?:carryover|累计(?:影响|损失|损益)|净(?:效应|影响)|经营影响)\s*(?:即|便|就|均|应)?(?:为|是|等于|归)(?:零|0)(?![.\d])|(?:差异|变化|结果|影响)?(?:应|须|可直接|必然|应当)?归因于(?:行业|产业|宏观|季节)|(?:说明|证明|证实)(?:该|本次)?事件(?:没有|未曾|未)(?:改变|影响)/iu
  const cautious = /(?:不能|不足以|无法|不(?:可|应|能|宜)|尚不能|并非|未必|不表示|不代表|不等于)[^，,。；]{0,16}$/u
  const ruleCovers = /(?:清单|许可制度|管制规则|正式规则).{0,25}(?:覆盖|包含|包括|涉及|列入|纳入|限制)|(?:型号|机型|产品).{0,8}(?:进入|列入|纳入)(?:许可|清单|管制)/u
  const directional = /(?:利空|负面|负向)(?:占优|成立)|(?:判为|修正为|转为|意味着|对公司构成|净影响为)(?:(?:明确|明显|偏|公司|短期|实质)){0,3}(?:利空|负面|负向)/u
  for (const [field, text, quote] of sections) {
    if (typeof text !== 'string') continue
    let priorProxy = ''
    let priorSentence = ''
    for (const sentence of text.split(/[。；;！？!?\n]/u)) {
      const counterfactualLinks = [
        ['magnitude',unmeasuredMagnitude(sentence,priorSentence)],
        ['eventChange',levelAsEventChange(sentence,priorSentence,report.event || '')],
        ['comparator',namedComparator(sentence,comparatorProofs)],
      ].filter(([,match])=>match).map(([kind,match])=>[kind,sentence.slice(Math.max(0,match.index-27),match.index+match[0].length+15)])
      for (const [kind, excerpt] of [...accountingLinks(sentence), ...scopedClaims(sentence, priorSentence, report.event || ''), ...counterfactualLinks]) {
        if (!audit.has(kind)) audit.set(kind, new Set())
        audit.get(kind).add(field + '「' + excerpt + '」')
      }
      if (oneWayReconciliation(sentence)) issues.add(field + '：实际金额与假设不一致只表明需要按同一口径重算。收入和成本分别可能高于或低于原值，按重算后的毛利差判断上修或下修；若履约或控制权转移跨期，另核实际确认期。')
      if (deductsOutputVat(sentence, priorSentence, report.event || '')) issues.add(field + '：题设收入已不含税，代收的销项增值税不能再从毛利扣一次来算净利润。按归属分别核算真实税金及附加、所得税和依法不得抵扣的进项税，不重复列支。')
      if (assumesGroupProfit(sentence, report.event || '')) issues.add(field + '：局部毛利只证明该交易的毛利。公司整体其他结果未知时，不宜把合同扣费公式写成集团净利公式或预设净利偏正。')
      if (profitBoundProblem(sentence, priorSentence, report.event || '', quote)) {
        const at = sentence.search(/上限|上界|低于|小于|不超过|不高于|至多|最多|[≤<]/u)
        const start = Math.max(0, at - 30)
        issues.add(field + '「' + sentence.slice(start, start + 90) + '」：合同或项目毛利不能给集团净利润或其同期变动设上限。'
          + '如资料只够算毛利，可删除税后数值上限并保留净利未知。若确要给单项税后贡献设界，须限定为同一单项、除列明扣减外没有其他增减项，且扣减合计非负；严格小于还须有正扣减。')
      }
      priorSentence = sentence
      const previous = priorProxy
      if (accountingProxy.test(sentence)) priorProxy = sentence
      if (mixesUnits(sentence)) issues.add(field + '：数量与货币不能直接相加减。先分别列示数量差和实际结算价，用一致的货币单位比较对外收入或毛利，再扣未计入的新增费用；未知金额可留空。')
      if (lowerInputAsMarginPressure(sentence)) issues.add(field + '：收购价下降会降低加工方的原料成本，采购量下降可能影响开工和固定成本。判断加工毛利需要对外售价、单位原料及加工成本，判断总毛利还须看实际销量；可按分别成立的条件分析。')
      if (unsupportedSmallMagnitude(sentence)) issues.add(field + '：公司净方向未定并不限定影响幅度。若要说某项影响有限，请指明受限合同、分部或具体费用的敞口上限及适用条件；无幅度依据时识别方向与估量大小都可留待核验。')
      if (bookingAsRevenue(sentence)) issues.add(field + '：提前签单改变订单日期；若断言收入提前，还须以原合同为参照确认履约、控制权转移或符合收入确认条件的验收节点确已提前。')
      if (proxyAsCommercialEffect(sentence, previous)) issues.add(field + '：海外或分部收入是已确认的汇总销售，合同负债还受预收和履约结转影响。两者的偏离只能提示查证；应把受限型号的客户订单或合同变更、发生日期和许可原因与可比业务核对，再判断政策影响。')
      const share = shareClaim(sentence)
      if (share && (countedShare.test(sentence) || salesAndSlaughter(sentence)) && !deniedClaim(sentence, share)) {
        if (![report.event, quote].some(item => statesPercentage(item, share[1]) || measuredSubset(item, share[1]))) {
          issues.add(field + '：全国屠宰量与商品猪销售量的比值不能证明内部消化率。请核对同期间同范围的自养出栏，以及其中实际进入自有屠宰厂的数量。')
        }
      }
      if (attributionFromTotals(sentence)) {
        issues.add(field + '：总量低于基期、没有减产公告或对照渠道持平，不足以确认事件造成合并经营损益。请在可比窗口逐项核对受影响分部或合同的对外成交、数量及新增成本，或仅记录已观察的偏离。')
      }
      if (/(?:扫描|材料|资料|本轮).{0,16}(?:未显示|未提及|未检索到|没有呈现).{0,28}(?:因此|故|所以|只能).{0,12}(?:按未生效|确认未生效|判定不存在)/u.test(sentence)) {
        issues.add(field + '：资料没有覆盖某项政策时，制度状态应列为待核。若要讨论无新增政策的分支，请明列为情景假设。')
      }
      if (/(?:产能|区域|地区|线路).{0,9}(?:零重叠|无重叠|可忽略)|(?:占比|占其出栏比例)可忽略/u.test(sentence) &&
          /(?:改为|判断|因此|说明|即)[^。；]{0,10}[“「]?(?:经营影响|公司影响|公司净影响|合并影响)(?:为|等于)(?:零|0)/u.test(sentence)) {
        issues.add(field + '：地区没有重合只排除已指明的直接路径，占比可忽略也不等于精确为零。行业价格、客户和采购仍可间接传导，请限定结论范围。')
      }
      if (/可能的.{0,10}(?:折价|损失|费用|成本)(?:为|已属|计入)已(?:发生|实现)/u.test(sentence)) {
        issues.add(field + '：潜在折价或费用要等实际成交、计费或结算才能计入已实现损益，请区分发生条件和已确认金额。')
      }
      const neutral = /(?:净影响|合并损益|合并利润|净损益).{0,8}(?:偏中性|为中性|持平|大致稳定|接近零)/u.exec(sentence)
      if (neutral && /(?:内部消化|内部销售|内部调拨|屠宰量|内部承接)/u.test(sentence.slice(0, neutral.index)) &&
          !cautious.test(sentence.slice(0, neutral.index)) &&
          !(/对外|外部客户|实际结算|实现售价/u.test(sentence) && /成本|费用|折价|毛利/u.test(sentence))) {
        issues.add(field + '：内部转移数量不能证明合并净影响中性。请比较面向外部客户的实际成交量价和新增成本，再判断是否抵消。')
      }
      const nullMatch = noDifference.exec(sentence)
      if (nullMatch) {
        const after = sentence.slice(nullMatch.index + nullMatch[0].length)
        const claim = attribution.exec(after)
        if (claim && !cautious.test(after.slice(0, claim.index))) {
          issues.add(field + '「' + sentence.slice(Math.max(0, nullMatch.index - 10), nullMatch.index + 72) +
            '」：汇总指标没有显著差异，只能说明目前未辨认出影响。要判断实际净额或归因于行业周期，请核对受影响合同、分部和对照，考虑抵消及指标精度。')
        }
      }
      const claim = directional.exec(sentence)
      if (!claim) continue
      const premises = sentence.slice(0, claim.index)
      const governing = premises.replace(/[“「](?:净方向|净影响|方向)(?:无法判定|不明|待定|未定)[”」]/gu, '')
      if (!ruleCovers.test(premises) || cautious.test(governing)) continue
      const materialCompanyLink = /公司.{0,12}(?:实际|在手|已签|待发|已确认|受阻).{0,10}(?:订单|合同|交付|外销|发货|损失)|(?:外销|出口|境外).{0,8}(?:占比|合同|订单).{0,14}(?:显著|较高|重大|[\d%％])|(?:许可|审批).{0,8}(?:遭拒|被拒|未获批|已延误|延误致|晚于合同)|(?:豁免|替代).{0,8}(?:不足以弥补|仍留缺口)/u
      if (unsignedDeviation.test(premises) && !(datedOrder.test(premises) && orderEvidence.test(premises) && policyLink.test(premises))) {
        issues.add(field + '：型号覆盖和有当地销售只表明适用范围。“显著偏离”未说明变化方向及其原因；需确认受限合同因许可遭拒、撤单或实际履约延后，再核规模、豁免和其他合同能否抵消，才可转向公司净利空。')
      } else if (!materialCompanyLink.test(premises)) {
        issues.add(field + '「' + sentence.slice(Math.max(0, claim.index - 42), claim.index + 40) +
          '」：型号被列入清单只确定适用范围。公司净方向还取决于相关合同的规模、许可获批或实际延误、豁免和抵消路径；如仅确定范围，请缩回到具体条件。')
      }
    }
  }
  const history = rankedOnly ? null : report.perspectives?.find(p => p.id === 'history')
  if (history?.reasoning?.supportMode === 'conditional') {
    const text = [history.narrative, history.reasoning.basis, history.reasoning.mechanism].join('。')
    const examples = text.match(/(?:19|20)\d{2}年[^，；。]{0,12}(?:暴雨|洪灾|洪涝|管制|禁令|制裁|疫情|停产|封锁|危机)/gu) || []
    const inPrecedents = example => Array.isArray(precedents) && precedents.some(p =>
      typeof p?.date === 'string' && example.startsWith(p.date.slice(0, 4) + '年') &&
      typeof p.title === 'string' && text.includes(p.title))
    if (examples.some(example => !report.event?.includes(example) && !inPrecedents(example))) {
      issues.add('历史视角援引具名年份的真实先例时，请附本轮可定位的披露与实际原句；若找不到相符来源，请保留需比较的条件与查证方法。')
    }
  }
  const links = [...audit].map(([kind, lines]) => [...lines].join('、') + '：' + accountingAdvice[kind])
  return [...links, ...[...issues].slice(0, 7)]
}
