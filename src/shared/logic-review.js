// Final review preserves what is actually known about the target, the baseline and the time window.
import { affirmsExposureText, eventDeniesCompanyExposure } from './exposure-statement.js'
import { operatingInferenceProblems } from './operating-inference.js'
import { companyImpactPassages } from './impact-periods.js'
export const LOGIC_REQUEST_PREFIX = 'ep-r3-'
export const DEEP_REQUEST_PREFIX = 'ep-r4-'
export function requiresLogicReview(id) {
  return typeof id === 'string' && id.startsWith(LOGIC_REQUEST_PREFIX)
}
export function requiresDeepDeduction(id) {
  return typeof id === 'string' && id.startsWith(DEEP_REQUEST_PREFIX)
}

const coreFields = ['upside', 'downside', 'netTest', 'recoveryTest', 'carryover', 'samePremiseFalsifier']
const comparableText = text => text.normalize('NFKC').replace(/\s/gu, '')
function statement(text) {
  if (typeof text !== 'string' || text.length > 500) return false
  const words = comparableText(text).replace(/[^\p{L}\p{N}]/gu, '')
  return words.length >= 5 && !/^(?:证据不足|资料不足|未知|待核验|待观察|看情况|尚不明确|后续再核实|等待后续验证|暂无相关数据|同上)+$/u.test(words)
}
function sourceUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\]/u.test(value)) return ''
  try {
    const uri = new URL(value)
    if (!['https:', 'http:'].includes(uri.protocol) || uri.username || uri.password || (!uri.search && uri.pathname === '/')) return ''
    uri.hash = ''
    return uri.href
  } catch { return '' }
}

function readCompanyExposures(input) {
  if (!Array.isArray(input) || input.length > 100) return null
  const seen = new Set()
  const entries = []
  for (const entry of input) {
    if (typeof entry?.ticker !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(entry.ticker)) return null
    const ticker = entry.ticker.toUpperCase()
    if (seen.has(ticker)) return null
    const copy = { ticker }
    for (const key of ['exposureQuote', 'exposureAnchor']) {
      if (entry[key] === undefined) continue
      if (typeof entry[key] !== 'string' || entry[key].trim().length < 2 || entry[key].length > 500) return null
      copy[key] = entry[key].trim()
    }
    if (!copy.exposureQuote && !copy.exposureAnchor) return null
    entries.push(copy)
    seen.add(ticker)
  }
  return entries
}

export function readLogicReview(value) {
  if (!value || !['undetermined', 'conditional', 'supported'].includes(value.netDirection) ||
      !['unknown', 'sourced'].includes(value.recoveryBasis)) return null
  const record = { netDirection: value.netDirection, recoveryBasis: value.recoveryBasis }
  for (const key of coreFields) {
    if (!statement(value[key])) return null
    record[key] = value[key].trim()
  }
  if (new Set(coreFields.map(key => comparableText(record[key]))).size !== coreFields.length) return null
  for (const key of ['exposureQuote','exposureAnchor','changedPremise']) {
    if (value[key] === undefined) continue
    if (typeof value[key] !== 'string' || value[key].trim().length < 2 || value[key].length > 500) return null
    record[key] = value[key].trim()
  }
  if (value.companyExposures !== undefined) {
    const entries = readCompanyExposures(value.companyExposures)
    if (!entries || record.exposureQuote || record.exposureAnchor) return null
    record.companyExposures = entries
  }
  if (value.recoveryBasis === 'sourced') {
    if (!sourceUrl(value.recoverySourceRef) || !statement(value.recoveryQuote) || value.recoveryQuote.length > 160 || !statement(value.recoveryComparability)) return null
    record.recoverySourceRef = value.recoverySourceRef.trim()
    record.recoveryQuote = value.recoveryQuote.trim()
    record.recoveryComparability = value.recoveryComparability.trim()
  } else if (['recoverySourceRef','recoveryQuote','recoveryComparability'].some(key => value[key] !== undefined)) return null
  return record
}

const number = '[0-9零〇一二两三四五六七八九十百半数几]+'
const unit = '(?:个?工作日|个?交易日|天|日|个?星期|周|个?月|个?季度|年)'
const durationExpression = number + '(?:\\s*' + unit + ')?(?:\\s*[~～—–至到-]\\s*' + number + ')?\\s*' + unit
const duration = new RegExp(durationExpression, 'gu')
const recovery = /恢复|复常|消退|消散|消失|回归常态|收敛|常态化|回补|修复|缓解|冲击.{0,5}(?:持续|结束)|影响.{0,5}(?:持续|结束)/u
const recoveryAction = '恢复|复常|消退|消散|消失|回归常态|收敛|常态化|回补|修复|缓解|复原'
const nextRecovery = new RegExp('^(?:(?:之?[内后]|左右|上下|时间|之久|前后|末|之际|时|即可|才|会|将|可|有望|逐步|大致|大体|基本|完全|经营影响|经营|冲击|价差|供应|产量|交付|生产|正常|全部|大部)\\s*)*(' + recoveryAction + ')', 'u')
const recoveryTakes = new RegExp('(?:' + recoveryAction + '|(?:冲击|影响)(?:预计|可能|将|会)?(?:持续|维持))(?:(?:通常|将|预计|需要|需时|需|耗时|用时|历时|约为|要|约|在|到|至|大约|时长|时间|周期|为|至少|可能)\\s*)*$', 'u')
const forecast = /预计|估计|必将|大概率|预计将|有望|可能(?:在|于|会)/u
const nonForecast = /(?:并非|而非|不是|不应|不能|无法|尚无依据|没有依据|没有证据|不代表|不意味|不足以|不宜|不表述为|不描述为|不写成|不估计为|不预测为|不认定为|能否|是否|不可)(?:[^，,。；;]{0,16})$/u

// A quoted estimate explicitly declined by the author is not a forecast.
// Match both ends of that particular quotation; later assertions stay visible.
function declinesQuotedEstimate(before, after) {
  const open = /(?:不作|不做|不采用|不使用)(?:出)?\s*([“「『‘"])[^“”「」『』‘’"]*$/u.exec(before)
  if (!open) return false
  const close = { '“': '”', '「': '」', '『': '』', '‘': '’', '"': '"' }[open[1]]
  const end = after.search(/[“”「」『』‘’"]/u)
  return end >= 0 && after[end] === close && /^(?:的)?(?:此类|这类)?(?:表述|说法|预测|估计|判断|推断|结论|估算|断言)/u.test(after.slice(end + 1).trimStart())
}

// Return only times syntactically attached to a recovery claim. A report date, research horizon,
// interruption duration and baseline are all times but usually modify different predicates.
function claimedRecoveryTimes(clause, event, coordinatedCondition = false) {
  const claims = []
  for (const match of clause.matchAll(duration)) {
    const before = clause.slice(0, match.index)
    const after = clause.slice(match.index + match[0].length)
    const following = nextRecovery.exec(after)
    if (!following && !recoveryTakes.test(before)) continue
    // Reinstatement on a board date concerns an office, not the time to recover operations.
    if (following?.[1] === '恢复' && /^(?:其|他|她|本人)?(?:的)?\s*(?:担任|出任)?\s*(?:董事|总裁|首席执行官|首席财务官|总经理|CEO\b|CFO\b|职务|职位)/iu.test(after.slice(following[0].length))) continue
    if (following && /^(?:公告|通报|报告|数据|基准|标准|指标|的假设|假设|情景|口径|的说法)/u.test(after.slice(following[0].length))) continue
    if (!following && /^(?:均值|基线|同期|水平|发布|公告|签收记录|时核对|时观察)/u.test(after)) continue
    // Only negation or a question governing this claim counts. A preceding observation in
    // another clause cannot excuse a separate forecast in the same sentence.
    const local = before.split(/但(?:是)?|然而|不过|同时|则|而且|并预计|而(?=是|预计|估计|预期|认为|会|将)/u).at(-1)
    if (nonForecast.test(local) || declinesQuotedEstimate(local, after)) continue
    if (coordinatedCondition && !forecast.test(clause) && !/将(?:在|于|会)|必然|一定会/u.test(clause)) continue
    if (/^(?:若|如果|倘若|假如|假若|一旦)/u.test(local.trim()) && !forecast.test(local)) continue
    if (!forecast.test(local) && /(?:道路|运输|调运|通行|交付)?(?:中断|停运|封闭|停驶|暂停)\s*$/u.test(before) &&
        comparableText(event).includes(comparableText(match[0])) &&
        !/经营|利润|收入|价差|销量|产量|成本/u.test(after.slice(0, 15))) continue
    claims.push(match)
  }
  return claims
}

const nearZero = /(?:接近于?|趋(?:近于?|于|向)|近乎|几乎|基本|大致|大体|约为)\s*(?:归?零|为?0)|(?:损益|损失|净影响|累计影响|累计冲击).{0,12}(?:归零|清零|抹平)/gu
// Scope a disclaimer to the zero assertion it governs. A contrast starts a fresh claim.
function questionsOrDeniesZero(sentence, zero) {
  const throughValue = sentence.slice(0, zero.index + zero[0].length)
  const assertion = throughValue.split(/[，,。；;！？!?]|但是|然而|不过|反之|相反|但|却|[而且](?=(?:实际|累计|净(?:效应|影响|额)|经营净额))/u).at(-1)
  return /(?:是否|能否|不(?:能|会|等于|意味|代表|表示|表述|描述|认定|断言|判定|写成|解释为|解读为|应|宜)|并非|勿将|无法|不足以|未必)[^，,。；;！？!?]{0,32}(?:零|抹平|0)$/u.test(assertion)
}
const comparison = /对照|比较|对比|相较|相比|相对|基线|基准|未受影响|事前|原计划|原定|同期|历史均值|正常水平|预算|反事实|匹配样本/u
const measured = /成交|售价|均价|价格|销量|数量|单量|出栏|减产|折扣|交付|签单|订单|验收|收货|回款|收入|成本|费用|经营现金|毛利|利润|履约|开工|产能|产量|供应量|采购量|客流|利用率|赔付|支出|天数|时长|净额|发运|库存/u
const statements = text => typeof text === 'string' ? text.split(/[。；;！？!?\n]/u) : []

// A process lag attaches to operational milestones (for example signing, acceptance and
// payment). A study horizon, calendar disclosure date or observation deadline is a different use.
const stageNames = [
  /收入确认|确认收入|营收确认/u, /订单|签约|签单|合同签署/u, /招标|投标|中标/u,
  /验收/u, /验证|认证/u, /交付|交货|发货/u, /回款|收款|付款|结算/u,
  /审批|许可|审核|通关/u, /施工|开工|投产|建设|安装|上线/u, /生产|制造|生产线|运输|配送|出货/u, /改排|重排|重新(?:排布|编排|安排|分配|排产)|改道|改线/u,
]
const lagBefore = /(?:滞后(?:于)?[^，,。；;]{0,12}|耗时|需时|历时|用时|长达|至少|至多|不少于|不超过|超过|约需|需要|需|延后|推迟|提前|延迟|周期(?:为|约为|通常为)|周期长于|间隔(?:为|约为))\s*$/u
const lagAfter = /^(?:个)?(?:后|内|后方|之后|之内)(?:才会|即可|才|方可|须|将|可|完成)?(?:验收|交付|发货|完工|投产|回款|付款|确认收入|通关|取得许可|上线|(?:重新)?(?:排布|排产|编排)|改排|重排|改道|改线)(?!记录|数据|报告|情况|指标|日期)/u
function processClaims(sentence) {
  const claims = []
  let previous = ''
  for (const piece of sentence.split(/[，,]/u)) {
    const clause = piece.trim()
    // An intermediate comma may separate a subject and a predicative duration, as in
    // “转化仍需客户验证与招标周期，通常超过三个月”.
    const background = /^(?:一般|通常|往往|大多|预计|平均|可能|约需|至少|超过)/u.test(clause) ? previous : ''
    previous = clause
    for (const term of clause.matchAll(duration)) {
      const before = clause.slice(0, term.index)
      const after = clause.slice(term.index + term[0].length)
      const directlyBefore = lagBefore.exec(before)
      if (/^(?:以前|以前的|均值|数据|记录|基准|历史|同比|同期|的合同样本)/u.test(after)) continue
      const local = before.split(/但是|然而|不过|但|则|[:：→⇒]/u).at(-1)
      const hypothesized = /(?:^若|如果|假如|假设|假定|压力测试|敏感性情景|待验证情景)/u.test(local) && !/通常|一般|往往|预计|必然/u.test(local)
      if (nonForecast.test(local) || hypothesized || /^(?:的)?(?:假设|情景|说法|可能性).{0,12}(?:尚待|未证实|无法确认|还需|不能断定)/u.test(after)) continue
      const measure = /^(?:的)?(?:正常|平时|日常|基准)?(销量|销售量|出货量|订单量|产量|发运量|客流量|营收|收入|支出|成本)/u.exec(after)
      if (measure && (/(?:相当于|折合|约为|等于|对应|将有|估计有|预计有)$/u.test(before) ||
          /^(?:的)?(?:正常|平时|日常|基准)?(?:销量|销售量|出货量|订单量|产量|发运量|客流量|营收|收入|支出|成本)(?:将|被|整体|发生|全部)?(?:平移|后移|延期|延后|推迟|损失|流失)/u.test(after))) {
        claims.push({ term: comparableText(term[0]), relation: 'volume', stages: [measure[1] === '销售量' ? '销量' : measure[1]],
          index: sentence.indexOf(clause) + term.index })
        continue
      }
      if (!directlyBefore && !lagAfter.test(after)) continue
      const text = background + clause
      const stages = stageNames.map((pattern, i) => pattern.test(text) ? i : -1).filter(i => i >= 0)
      if (!stages.length || /(?:按期复核|观察节点|观察窗|资料窗口|预测窗|研究窗|跟踪期|观察期)(?:为|约为|超过|不少于|不短于)?$/u.test(before)) continue
      const relation = /不超过|至多|最多/u.test(directlyBefore?.[0] || '') || /^内|^之内/u.test(after) ? 'within'
        : /超过|至少|不少于|长于|长达/u.test(directlyBefore?.[0] || '') ? 'beyond' : 'duration'
      claims.push({ term: comparableText(term[0]), stages, relation, index: sentence.indexOf(clause) + term.index })
    }
  }
  return claims
}

// A deadline in an if-clause is neither an observed delivery nor a general
// industry lead time. Keep its named milestones together across enumeration.
const milestoneChain = /^(?:之)?内\s*((?:(?:按期|按时|如期|完成|已然|已经|已|将|客户|并且|以及|且|并|及|与|和|、|满足|收入确认条件|确认收入|交付|交货|发货|验收|验证|认证|回款|付款|投产|交接|\s))+)/u
function milestoneWindows(sentence) {
  const windows = []
  for (const term of sentence.matchAll(duration)) {
    const after = sentence.slice(term.index + term[0].length)
    const chain = milestoneChain.exec(after)?.[1]
    if (!chain) continue
    const stages = stageNames.map((pattern, i) => pattern.test(chain) ? i : -1).filter(i => i >= 0)
    if (!stages.length) continue
    const before = sentence.slice(0, term.index)
    const context = before.split(/但是|然而|不过|但|反之|因此/u).at(-1)
    const claim = context.slice(context.lastIndexOf('，') + 1) + chain
    const strong = /通常|一般|往往|平均|必然|必定|已经|已(?:经)?(?:在|于|完成|交付|验收)|实际已|均在/u.exec(claim)
    const denied = strong && /(?:无法|不能|不足以|没有证据|未获证实|尚不能|未能)[^，。；]{0,16}$/u.test(claim.slice(0, strong.index))
    const definite = Boolean(strong && !denied)
    const conditional = /(?:题设|给定|所设|原题(?:的|所列|全部|所有|既定|原有)*(?:前提|条件)|按.{0,10}前提|如在|如果|假如|若|假设|假定|倘若|以.{0,16}为条件)/u.test(context)
    windows.push({ term: comparableText(term[0]), stages, conditional, definite, index: term.index })
  }
  return windows
}
function sameWindow(left, right) {
  return left.term === right.term && left.stages.every(stage => right.stages.includes(stage))
}

function supportedProcessTimes(result) {
  const quotes = (result.perspectives || []).flatMap(p =>
    p.reasoning?.supportMode === 'documented' && sourceUrl(p.reasoning.sourceRef) && typeof p.reasoning.quote === 'string' ? [p.reasoning.quote] : [])
  for (const row of [...(result.bullish || []), ...(result.bearish || [])]) {
    for (const entry of row.evidence || []) {
      if (entry.scope === 'exposure' && sourceUrl(entry.url) && typeof entry.detail === 'string') quotes.push(entry.detail)
    }
  }
  // The Host separately checks documented quotes against the original issuer excerpt.
  // The user's actual stated contract or scenario term is an admissible premise as well.
  return [result.event || '', ...quotes].flatMap((text, sourceIndex) => statements(text).flatMap(sentence => {
    const subject = sentence.replace(/^(?:(?:题设|情景)[:：]?\s*)?(?:假设|假定)/u, '')
    if (/请(?:判断|分析|评估|预测).{0,35}(?:是否|能否)|(?:期限|周期|时长)(?:未知|未确定|未公布)|是否|能否|可否|吗$|么$|有待确认|尚未证实/u.test(subject)) return []
    const conditionalTerms = sourceIndex === 0 ? milestoneWindows(sentence).filter(window => window.conditional && !window.definite) : []
    return processClaims(subject).filter(claim => !conditionalTerms.some(window => window.term === claim.term))
  }))
}

function oppositeDirectionQuestion(sentence) {
  // Opposite scenario branches are legitimate. Ask only about a claimed historical
  // comparison that also describes the compared current direction itself as unknown.
  return /(?:与|和|较|相比|对比).{0,10}(?:本次|本轮|此次|当前)|(?:本次|本轮|此次|当前).{0,18}(?:与|和|较|相比).{0,12}(?:历史|旧例|过往|当时)/u.test(sentence) &&
    /(?:方向(?:正好|恰好|完全)?相反|反其道而行)/u.test(sentence) &&
    /(?:本次|本轮|此次|当前)[^，；。]{0,22}(?<!净)方向(?:仍|尚)?(?:未定|不明|未知|未明确|不清楚)/u.test(sentence) &&
    !/(?:若|可能|或许|无法确认|尚不能|不能判断)[^，,。；;（）()]{0,8}方向(?:完全)?相反/u.test(sentence)
}

// A break-even alternative needs a target-level comparison and the offsetting costs. Simply
// calling the assertion hypothetical does not establish that earlier losses or orders cancel.
function isTestableZero(sentence, context, role) {
  if (/(?:接近|趋近于?|归)零[”」』']?(?:的)?(?:竞争)?(?:解释|假说|假设).{0,8}(?:被削弱|被推翻|不成立|待核|无法确认)/u.test(sentence)) return true
  const alternative = /竞争(?:解释|机制)|备择(?:解释|假说|假设|情景)|若|如果|只有|假如|条件是/u.test(sentence)
  if (!alternative) return false
  const outcome = /成交价|实现价|销售均价|销量|销售量|实收|验收量|回款|量价|价量|收入/u
  const cost = /运费|成本|费用|折扣|损耗|补偿|赔付/u
  const test = /对照|比较|基准|基线|原计划|未受影响|事前|同期/u
  const breakEven = /可抵|补回|补偿|抵[消销]|对冲|未增|不升|相抵|已付|无额外|未发生|分别核|拆分|另行|少量|实测|额外/u
  if (outcome.test(sentence) && cost.test(sentence) && test.test(context) && breakEven.test(context)) return true
  return role === 'adversarial' && outcome.test(context) && cost.test(context) && test.test(context) && breakEven.test(context) &&
    /未证实|不足|不能确定|尚不明确|无法判定|未取得|待检验|无足够/u.test(context) &&
    !/(?:规则未(?:出|落地)|期限已到|政策不生效|正式生效|仅凭|所以必然)/u.test(sentence)
}

function temporalProblems(result, review, { rankedOnly = false } = {}) {
  const sections = rankedOnly ? [
    ...coreFields.map(key => ['logicReview.' + key, review[key]]),
    ...(result.bullish || []).map(row => [row.ticker, row.mechanism]),
    ...(result.bearish || []).map(row => [row.ticker, row.mechanism]),
  ] : [
    ['summary.overall', result.summary?.overall], ['summary.confidenceRationale', result.summary?.confidenceRationale],
    ...coreFields.map(key => ['logicReview.' + key, review[key]]),
    ['verificationPlan.overturn', result.verificationPlan?.overturn], ['verificationPlan.timing', result.verificationPlan?.timing],
    ...(result.bullish || []).map(row => [row.ticker, row.mechanism]), ...(result.bearish || []).map(row => [row.ticker, row.mechanism]),
    ...(result.falsifiers || []).map((value, i) => ['falsifiers[' + i + ']', value]),
  ]
  const lensContext = new Map()
  if (!rankedOnly) {
    for (const p of result.perspectives || []) {
      if (p.reasoning?.supportMode === 'conditional') lensContext.set(p.id, [p.narrative,p.reasoning.basis,p.reasoning.mechanism,p.reasoning.countercase,...(p.mechanisms || [])].join('。'))
      sections.push([p.id + '.narrative', p.narrative])
      if (p.critique) for (const field of ['question','ifConfirmed','ifRefuted']) sections.push([p.id + '.critique.' + field, p.critique[field]])
      for (const key of ['basis', 'mechanism', 'countercase', 'difference']) sections.push([p.id + '.reasoning.' + key, p.reasoning?.[key]])
      for (const mechanism of p.mechanisms || []) sections.push([p.id + '.mechanisms', mechanism])
      for (const company of p.companyImpacts ?? []) for (const [field,value] of companyImpactPassages(company)) {
        sections.push([p.id + '.companyImpacts.' + company.ticker + '.' + field, value])
      }
      if (p.companyGap) sections.push([p.id + '.companyGap', p.companyGap])
    }
  }
  const processSources = supportedProcessTimes(result)
  const eventWindows = statements(result.event).flatMap(milestoneWindows).filter(window => window.conditional && !window.definite)
  const supported = new Set(claimedRecoveryTimes(review.recoveryQuote || '', '').map(match => comparableText(match[0])))
  const passages = new Map()
  function flag(issue, field, line, at) {
    const found = passages.get(issue) ?? []
    if (found.length < 5) {
      const start = Math.max(0, at - 20)
      found.push(field + '「' + line.slice(start, start + 65) + '」')
    }
    passages.set(issue, found)
  }
  for (const [field, section] of sections) for (const sentence of statements(section)) {
    const role = field.split('.')[0]
    if (oppositeDirectionQuestion(sentence)) flag('本次方向未定时，何以确认它与旧例方向相反？请说明同一比较维度和依据，或保留为可能不同', field, sentence, sentence.indexOf('方向相反'))
    const mentions = milestoneWindows(sentence)
    const matchedConditions = mentions.filter(mention => eventWindows.some(given => sameWindow(mention, given)))
    for (const mention of matchedConditions) {
      if (mention.definite && !processSources.some(source => source.relation === 'within' && sameWindow(mention, source))) {
        flag('题设给的是有条件的履约窗口；已发生的交付、验收或普遍适用周期须另有对应记录，不能从假设直接推定', field, sentence, mention.index)
      }
    }
    for (const claim of processClaims(sentence)) {
      if (claim.relation === 'within' && matchedConditions.some(mention => mention.index === claim.index && mention.conditional && !mention.definite)) continue
      if (!processSources.some(source => source.term === claim.term && source.relation === claim.relation &&
          claim.stages.every(stage => source.stages.includes(stage)))) {
        const problem = claim.relation === 'volume'
          ? '期间业务量缺少直接依据。中断几周并不能推出等量销量或订单发生平移；请核对期间基准量、实际受影响份额、替代渠道和补回记录，未知就保留方向与观察指标'
          : '经营流程时长缺少对应的题设条款或本轮已核披露短引。请指出合同、验收或履约事实及实际时间，未知则用可观察的里程碑或待核假设，勿把一般印象当作本公司周期'
        flag(problem, field, sentence, claim.index)
      }
    }
    for (const zero of sentence.matchAll(nearZero)) {
      if (!questionsOrDeniesZero(sentence, zero) &&
          !isTestableZero(sentence, lensContext.get(role) ?? section, role)) {
        flag('累计损益接近零需要相应的公司成交量价、成本与基准对照；请区分已实现和可能补回的金额，资料不足时保留未知', field, sentence, zero.index)
      }
    }
    // Inspect a clause rather than connecting an unrelated study-window number with a later verb.
    const implication = /[，,]\s*(?:则|那么|就可判断|即可推翻|便可排除)/u.exec(sentence)
    const conditional = implication && /若|如果|假如|在.{0,15}前提下/u.test(sentence.slice(0, implication.index))
    for (const part of sentence.matchAll(/[^，,]+/gu)) {
      const clause = part[0]
      const observationBranch = conditional && part.index < implication.index && /^\s*(?:或(?:者)?|并且|且|同时(?:满足|观察到|出现))/u.test(clause)
      for (const term of claimedRecoveryTimes(clause, result.event || '', observationBranch)) {
        if (!supported.has(comparableText(term[0]))) {
          flag('经营恢复时长缺少对应原文；请删除预计几天或几周消退的断言，把时间改为复核节点，说明用什么数据确认是否恢复', field, clause, term.index)
        }
      }
    }
  }
  return [...passages].map(([issue, found]) => issue + '。请复核 ' + found.join('、'))
}

// The cited text may span several clauses. Keep issuer, action and business object
// together inside its literal bounds, and use the surrounding source to check polarity.
const exposureObject = /客户|合同|产能|设备|供应商|基地|线路|订单|成本|收入|出货|外销|产量|销量|门店|业务|产区|销售|采购|交付|库存|敞口/u
const issuerAction = /^(?:已|将|正|仍|现|实际|主要|直接|全部|已正式|目前|均|仅)*(?:(?:与|同|向|从|为|在|经|由|对)(?:(?!不|没|未|有待|讨论|商讨|谈论|听闻|转述|获悉|披露|提及|表示|观察|得知|报道|见证|签订方|由另一|而非|而是)[^。；，,！？]){1,24}?)?(?:占|位于|采购|来自|销往|供应|供货|发往|出口|签[订有署]|从事|交付|持有|运营|经营|设有|覆盖|依赖|集中|拥有|涉及|负责|承担|位列|被列入|受限|落在|设在|经由|均在)/u
const issuerAsset = /^(?:未来[零一二两三四五六七八九十百0-9]+个?[天周月年])?的?(?:全部|部分|主要|唯一|[0-9.]+[%％]的?)?(?:电池|当地|跨省|销售|生产|养殖|自有)?(?:商品|货物|合同|订单|产能|设备|基地|线路|出货|外销|产量|销量|门店|业务|收入|库存).{0,8}(?:占|位于|来自|销往|交付|设在|经由|均在|受限|发往|出口|涉及)/u
const uncertainExposure = /请(?:判断|分析|评估|预测)|如何|能否|是否|会不会|有无|什么影响|何种影响|有待|尚待|待核实|待确认|未确认|未证实|未知|不清楚|可能|(?:无(?:法|从)|不能)(?:证实|确认|证明)|(?:若|如果|倘若|假如)/u
const reportedOrOtherParty = /^(?:的?(?:客户|供应商|竞争对手|同行|合作伙伴|母公司|子公司)(?:已|仍|将|正|与|同|签|从|向|经|位于|拥有|运营|经营)|(?:方面)?(?:称|表示|获悉|提及|透露|报道|询问|否认)|(?:除外|以外))/u

function issuerExposureClause(piece, row) {
  const text = piece.toUpperCase()
  for (const id of [row.name, row.ticker]) {
    if (!id) continue
    const at = text.indexOf(id.toUpperCase())
    if (at < 0) continue
    const before = piece.slice(0, at), after = piece.slice(at + id.length).trimStart()
    if (/(?:而非|而不是|并非|除(?:了)?)$/u.test(before) || reportedOrOtherParty.test(after)) continue
    // Apply the predicate to the issuer, not to a company in a preceding sentence
    // or an actor whose business the issuer is merely cited as commenting on.
    if (exposureObject.test(after) && (issuerAction.test(after) || issuerAsset.test(after))) return true
    if (/(?:由|归|属于)$/u.test(before) && exposureObject.test(before) && /^(?:直接|实际)?(?:负责|持有|运营|经营|承担|供应|交付)/u.test(after)) return true
  }
  return false
}

function hasEventExposure(event, row, quote) {
  if (!quote || !event.includes(quote)) return false
  const clauses = [...event.matchAll(/[^。；;！!？?\n，,]+/gu)]
  const confirmedPieces = new Map()
  for (let start = event.indexOf(quote); start >= 0; start = event.indexOf(quote, start + 1)) {
    const end = start + quote.length
    const confirms = clauses.some(({0: clause, index}, i) => {
      const left = Math.max(start, index), right = Math.min(end, index + clause.length)
      if (left >= right || uncertainExposure.test(clause)) return false
      const previous = clauses[i - 1]
      if (previous && /^[，,]$/u.test(event.slice(previous.index + previous[0].length, index)) &&
          /^(?:若|如果|假如|倘若|尚(?:不确定|待核实)|无法确认)/u.test(previous[0].trim())) return false
      const piece = event.slice(left, right).trim()
      if (!confirmedPieces.has(piece)) {
        confirmedPieces.set(piece, issuerExposureClause(piece, row) && affirmsExposureText(event, quote, piece))
      }
      return confirmedPieces.get(piece)
    })
    // Ambiguous repeated wording needs a longer quotation identifying the asserted instance.
    if (!confirms) return false
  }
  return true
}
function docExposure(row, review, event) {
  const anchor = review.exposureAnchor
  if (!anchor || !event.includes(anchor) || anchor === row.name || anchor.toUpperCase() === row.ticker.toUpperCase() || /^(?:本公司|该公司|经营|业务|营业收入|市场|行业|设备|产区|订单|供货|产品|生产|销售|生猪|芯片)$/u.test(anchor)) return false
  return !eventDeniesCompanyExposure(event, row, anchor) && row.evidence?.some(e => e.scope === 'exposure' && affirmsExposureText(e.detail, anchor))
}

export function logicReviewProblems(result, precedents = []) {
  const reqId = result?.request_id ?? result?.requestId
  const isR3 = requiresLogicReview(reqId)
  const isDeep = requiresDeepDeduction(reqId)
  if (!isR3 && !isDeep) return []
  const ranks = [...(result.bullish || []), ...(result.bearish || [])]
  if (isDeep && !ranks.length && result.logicReview === undefined) return []
  const review = readLogicReview(result.logicReview)
  if (!review && result.logicReview && typeof result.logicReview === 'object') {
    const missing = ['netDirection', 'recoveryBasis', ...coreFields].filter(key => result.logicReview[key] == null || result.logicReview[key] === '')
    if (missing.length) return ['logicReview 缺少 ' + missing.join('、') +
      '。恢复时间无可核依据时请将 recoveryBasis 明确填为 unknown，并在 recoveryTest 写复核办法。']
  }
  if (!review && result.logicReview?.companyExposures !== undefined &&
      (!readCompanyExposures(result.logicReview.companyExposures) || result.logicReview.exposureQuote !== undefined || result.logicReview.exposureAnchor !== undefined)) {
    return ['logicReview.companyExposures 须按证券代码逐家列一次，各填自己的 exposureQuote 或 exposureAnchor；不要同时填写整份报告共用的敞口字段']
  }
  if (!review) return ['logicReview 需完整写明 netDirection、双向路径、净效应对照、恢复口径和观察方法、累计损益、同前提反证；有来源的恢复估计还需原文网址、时长短引及可比条件。']
  const issues = []
  if (review.netDirection === 'undetermined' && ranks.length) issues.push('公司地域、产品或客户敞口等关键条件未确定时，两边公司榜须为空；可在视角或核验卡具名研究，勿填净影响分')
  if (review.netDirection !== 'undetermined' && !ranks.length) issues.push('没有能作净方向判断的公司行，请填写 netDirection=undetermined；行业层面的双向传导可继续保留')
  if (!comparison.test(review.netTest) || !measured.test(review.netTest)) issues.push('netTest 须说明把公司实际经营量与哪个基准、原计划或未受影响对象比较，以区分共同变化')
  const exposures = new Map((review.companyExposures || []).map(entry => [entry.ticker, entry]))
  const rankedTickers = new Set(ranks.map(row => row.ticker.toUpperCase()))
  for (const ticker of exposures.keys()) if (!rankedTickers.has(ticker)) issues.push(ticker + ' 不是本轮排名公司，请移除这条敞口或更正归属')
  for (const row of ranks) {
    const proof = review.companyExposures === undefined ? review : exposures.get(row.ticker.toUpperCase()) ?? {}
    const fromInput = hasEventExposure(result.event, row, proof.exposureQuote)
    const fromFiling = docExposure(row, proof, result.event)
    if (!fromInput && !fromFiling) issues.push(row.ticker + ' 缺少把本事件直接连到公司的敞口。请逐字引用题设对这家公司的具体敞口（exposureQuote），或用题设及已核公司敞口原句共有的特定地区/产品/客户等 exposureAnchor；否则净方向未定、移出两榜')
    if (review.netDirection === 'supported' && !fromFiling) issues.push(row.ticker + ' supported 需要本轮可核的直接敞口原文，仅有题设敞口可作 conditional')
  }
  // A proxy can change while the target does not. Look for explicit net conclusions inferred
  // directly from a market move, a competitor restriction, or an order without company-level conditions.
  const policyOrMarket = /(?:行业|全国|市场|区域|猪|金|铜|油|煤|商品)(?:均?价|价格).{0,12}(?:上涨|上行|走高|上升|下跌)|(?:价格|猪价).{0,10}(?:上涨|上行|走高|推升)|(?:推升|推高)(?:行业)?(?:均价|价格|猪价)|(?:外国|海外|进口|竞争[对手方]*).{0,12}(?:受限|限制|禁运)|(?:限制|禁止).{0,14}(?:外国|进口|竞争对手|本国.{0,6}出口|设备对外出口)/u
  const netAssertion = /净(?:影响|利[润]?|收益|效应).{0,14}(?:转正|转负|改善|上升|反转)|(?:改为|转为|构成|必然|变成|带来)[^，,；。]{0,30}(?:利好|偏多|正面)|(?:方向|结论).{0,8}反转/u
  const companyBridge = /(?:自身|本公司|公司|实际|已签|已实现|已确认|其|中标|验收).{0,14}(?:毛利|净利|损失|销量|销售量|成本|单位费用|验收|回款|交付|客户验证|替代能力)|(?:死亡损失|出栏损失|成交价|实现售价|单位成本|可用产能|客户认证|已验收|已实现利润|替代型号)/u
  const assertions = isDeep ? [
    review.upside, review.downside,
    ...(result.bullish || []).map(row => row.mechanism), ...(result.bearish || []).map(row => row.mechanism),
  ] : [result.summary?.overall, result.verificationPlan?.overturn, review.upside, review.downside, ...(result.falsifiers || []),
    ...(result.perspectives || []).flatMap(p => [p.narrative, p.reasoning?.mechanism, ...(p.mechanisms || []),
      ...(p.companyImpacts || []).flatMap(row => companyImpactPassages(row).filter(([field]) => field.endsWith('why')).map(([,value]) => value))]),
    ...(result.bullish || []).map(row => row.mechanism), ...(result.bearish || []).map(row => row.mechanism)]
  for (const text of assertions) for (const sentence of statements(text)) {
    const claim = sentence.split(/(?:需|尚待|仍待)(?:再|进一步)?(?:改评|核对|核实|核验|观察|检查|补查|验证)/u)[0]
    if (/(?:中标|签单|新增订单|订单(?:增加|增长|回升)|采购意向).{0,16}(?:即意味着|必然|必将|直接|即可|就能|将计入).{0,18}(?:当期|当季|本季|窗口内)?(?:收入|营收)/u.test(claim) &&
        !/(?:履约|交付并验收|确认条件|验收完成|完成验收|不能|并非|不等于|未必)/u.test(claim)) {
      issues.push('新订单或中标不能直接算作当期收入，请说明交付、履约或验收等确认条件和所属期间')
    }
    if (policyOrMarket.test(claim) && netAssertion.test(claim) && !companyBridge.test(claim) &&
        !/(?:不能|不意味|不等于|未必|无法确认|不足以|并非|尚不能)/u.test(sentence)) {
      issues.push('价格变动、竞争方受限等行业结果不能直接裁定公司的净方向；需要公司实际成交、销量或替代验证、履约验收、成本损失等对应经营事实。未取得时保留条件和未定方向')
    }
  }
  const changed = /(?:若|如果|一旦|除非)[^，,。；]{0,35}(?:征求意见稿.{0,6}(?:生效|转正)|正式规则(?:最终|已经|随后|开始|正式)?生效|(?:中断|停工|限制).{0,5}(?:延长至|持续超过)|(?:发生|暴发|爆发|伴发)(?:动物)?疫病)/u.test(review.samePremiseFalsifier)
  if (changed || !measured.test(review.samePremiseFalsifier)) issues.push('samePremiseFalsifier 需在原前提不变时给出可观测的经营反例；改变政策生效状态、中断期限或出现新灾情等应另写 changedPremise')
  const undisclosedRegion = /(?:未给|未提供|没有|无).{0,12}(?:省份|地区|受灾范围|名单)|(?:省份|地区|名单|受灾范围).{0,10}(?:未知|未定|未公布)/u.test(result.event)
  const undisclosedProducts = /(?:型号|物项|适用范围).{0,15}(?:未公布|未发布|不明|未知)|(?:未给|未提供|没有).{0,10}(?:型号|物项)/u.test(result.event)
  const disclosedScope = /(?:公布|披露|查明|补齐|确认).{0,16}(?:省份|地区|名单|型号|适用范围)|(?:省份|地区|名单|型号).{0,12}(?:显示|公布|披露|确认)/u
  const geographicOverlap = /(?:省份|产地|基地|名单|线路|地域).{0,18}(?:零重合|无重叠|不重合|不含|不包含|不在|重叠)/u
  const newPremise = /(?:属(?:于)?|视[作为]|构成|是)(?:新增前提|前提变化|改变(?:了)?(?:原有?)?前提)|(?:前提变化|改变原前提)[（(：:]|按(?:独立|新)情景(?:处理|评估)/gu
  for (const text of [...assertions, review.changedPremise, review.samePremiseFalsifier, result.verificationPlan?.question]) {
    for (const sentence of statements(text)) {
      if (((undisclosedRegion || undisclosedProducts) && disclosedScope.test(sentence)) || (undisclosedRegion && geographicOverlap.test(sentence))) {
        for (const marker of sentence.matchAll(newPremise)) {
          const before = sentence.slice(0, marker.index)
          if (/(?:不|并非|不能|不是).{0,3}$/u.test(before)) continue
          // A genuinely expanded scope or a new legal rule can be a new scenario.
          if (/(?:范围|名单)(?:实际|再次|进一步)?(?:扩大|缩小)|新增受灾|另行(?:扩大|延长)|规则(?:开始|正式)生效/u.test(sentence)) continue
          issues.push('事后公布原事件涉及的名单或型号，是补齐原情景的未知事实。只有实际受影响范围、时长或规则状态改变，才另列情景。')
          break
        }
      }

      // Stable group totals can hide offsetting contracts. Physical substitution
      // is identifiable from matched batches or orders and their actual route.
      const absorbed = /(?:被|由)(?:内部|自宰|省内)[^，,。；]{0,15}(?:吸收|消化|抵消)/u.exec(sentence)
      if (!absorbed) continue
      const before = sentence.slice(0, absorbed.index)
      const local = before.split(/[，,→]/u).at(-1)
      if (!/(?:总量|销量|均价|收购量价|屠宰量)/u.test(before) ||
          !/(?:平稳|持平|稳定|无显著偏离|未异常下降|保持.{0,8}水平)/u.test(before) ||
          /(?:可能|待核|不能|未能|不足以|是否|并非|尚难|无法).{0,15}$/u.test(local)) continue
      const matched = /逐(?:批|单|笔)|同(?:一批|批)订单|对应运单/u.test(before) &&
        /改道签收|省内(?:交付|签收)|实际去向|实际转入|屠宰入库/u.test(before)
      if (!matched) issues.push('总量平稳不能确认内部或省内渠道已吸收受阻订单。请用同批次原定去向和实际签收、入库记录核验，缺少匹配时只记录尚未辨认出净变化。')
    }
  }
  issues.push(...temporalProblems(result, review, { rankedOnly: isDeep }))
  issues.push(...operatingInferenceProblems(result, precedents, { rankedOnly: isDeep }))
  return [...new Set(issues)]
}

export function logicReviewSourceProblems(result, candidates) {
  const reqId = result?.request_id ?? result?.requestId
  if (!requiresLogicReview(reqId) && !requiresDeepDeduction(reqId)) return []
  const review = readLogicReview(result.logicReview)
  if (!review || review.recoveryBasis !== 'sourced') return []
  const quote = comparableText(review.recoveryQuote)
  const originals = candidates.filter(row => row.source?.kind === 'issuer-disclosure' &&
    sourceUrl(row.source.url) === sourceUrl(review.recoverySourceRef))
  const fromSource = originals.some(({ source }) => [source.locator, source.locatorPrefix].some(s => s && comparableText(s).includes(quote)))
  if (!fromSource || !recovery.test(quote) || !quote.match(duration)) return ['recoveryQuote 须连续引自本轮披露中明确描述恢复过程及实际时长的片段。经营规模、文件日期或事件持续时间不能支持恢复估计；缺材料应填 unknown']
  return []
}
