import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'
import { loadMacroRegime } from '../src/core/macro-regime.js'
import {
  CHAIN_STYLE_MAP,
  checkCrowdedBeforeEvent,
  multipleExpansionCap,
  regimeAlignment,
} from '../src/shared/regime-rules.js'
import { computeEarningsBridge } from '../src/shared/earnings-bridge.js'
import {
  PERSPECTIVE_IDS,
  PERSPECTIVE_TITLES,
  RESULT_TOOL,
  SCAN_TOOL,
  buildPredictionPrompt,
  companyStrengthTier,
  evaluateEvidenceBanner,
} from '../src/shared/contract.js'
import {
  PERSPECTIVE_TOOL,
  buildPerspectiveWorkerPrompt,
  buildScanStagePrompt,
  buildSynthesisStagePrompt,
} from '../src/shared/multi-agent.js'
import { createHistoryStore } from '../src/client/panel/history.js'
import { createPredictionSession } from '../src/client/panel/session-controller.js'
import { createResultView, renderCompanyTag } from '../src/client/panel/result-view.js'
import { createPanel } from '../src/client/panel/index.js'

const createElement = (type, props, ...children) => ({
  type,
  props: { ...props, children: children.length <= 1 ? children[0] : children },
})

function textContent(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textContent).join('')
  if (typeof node === 'object') return textContent(node.props?.children)
  return ''
}

function findNodes(node, match, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) findNodes(item, match, out)
    return out
  }
  if (!node || typeof node !== 'object') return out
  if (match(node)) out.push(node)
  findNodes(node.props?.children, match, out)
  return out
}

function memoryStorage() {
  const store = new Map()
  return {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => { store.set(key, String(val)) },
    removeItem: key => { store.delete(key) },
  }
}

function createHarnessReact() {
  const stateValues = []
  const effects = []
  const refs = []
  let stateIdx = 0
  let refIdx = 0
  return {
    React: {
      createElement,
      useState(initial) {
        const i = stateIdx++
        if (!(i in stateValues)) stateValues[i] = typeof initial === 'function' ? initial() : initial
        return [
          stateValues[i],
          next => { stateValues[i] = typeof next === 'function' ? next(stateValues[i]) : next },
        ]
      },
      useRef(initial) {
        const i = refIdx++
        if (!(i in refs)) refs[i] = { current: initial }
        return refs[i]
      },
      useEffect(fn, deps) {
        effects.push({ fn, deps })
      },
    },
    render(Component, props) {
      stateIdx = 0
      refIdx = 0
      effects.length = 0
      const tree = Component(props)
      for (const eff of [...effects]) eff.fn()
      return tree
    },
  }
}

const DISTINCT_LENS_COPY = {
  politics: {
    narrative: '从政策与监管执行边界评估，外部贸易与环保税务规则通过审批许可和合规稽查节奏改变跨境与国内流通成本。',
    basis: '依据监管规则适用范围、过渡窗口与地方执行尺度拆解合规影响。',
    mechanism: '监管审批与税务稽查收紧提高非标原料流通摩擦，合规龙头在配额与通关上具备相对缓冲。',
    countercase: '若主管部门出台豁免细则或延缓执行，政策约束强度将低于市场预期。',
    question: '监管核心分歧在于审批与稽查细则在过渡期后是从严落地还是给予行业普遍豁免？',
    ifConfirmed: '若主管部门公布严格执法清单并驳回豁免申请，则支持合规收紧判断。',
    ifRefuted: '若官方发布延期执行或大范围通用许可通知，则监管约束论点失效。',
    shortWhy: '如果过渡期内企业围绕合规资质调整采购申报，短期报关与合规原料订单占比将上升。',
    longWhy: '若监管标准常态化执行，中长期具备完备资质的头部企业客户粘性有望增强。',
  },
  industry: {
    narrative: '从产业链上下游供需与议价权拆解，原料紧缺与中游检修将引发上游资源端与中游冶炼加工端之间的毛利再分配。',
    basis: '依托产业链供应拓扑、加工费与产能利用率关系推演各环节盈利弹性。',
    mechanism: '上游瓶颈环节供给收缩压低中游加工费并支撑产品价格，自有资源高自给率企业更具成本优势。',
    countercase: '若下游终端需求同步萎缩导致成品累库，上游提价向中下游传导将受阻。',
    question: '产业链关键争点在于中游减产能否真正带动成品去库并维持上游高议价权？',
    ifConfirmed: '若交易所库存持续下降且上游分部毛利率环比扩张，则产业传导成立。',
    ifRefuted: '若社会库存反季节累库且现货升水转负，则供需紧缺传导中断。',
    shortWhy: '如果上游原料紧缺在90天窗口延续，高自给率龙头短期销售结算价差与排产负荷有望保持高位。',
    longWhy: '取决于新增产能投放与长协重签条款，中长期拥有低成本资源储备的企业毛利率更具韧性。',
  },
  history: {
    narrative: '对比往轮周期样本，供给冲击初期常伴随补库脉冲，但后续持续性取决于宏观流动性水位与终端真实开工消化能力。',
    basis: '参照历史同类供需收紧阶段的库存去化速度、长单谈判与跨季度业绩兑现规律。',
    mechanism: '早期备货先推升当季发运量，进入次季后则由真实终端消费增速决定景气能否延续。',
    difference: '与早期宽松周期样本不同，本轮面临美元综合流动性收紧与风险偏好回落的结构差异。',
    countercase: '若本轮行业库存起点显著低于历史均值且无新增替代供给，景气持续期将长于旧样本。',
    question: '历史对照焦点在于本轮会重演冲高回落的短期脉冲，还是因低库存形成跨季度持续景气？',
    ifConfirmed: '若首季发运冲高后次季新增订单回落，则符合历史短期脉冲规律。',
    ifRefuted: '若连续两个季度库存去化与终端开工率同步走高，则突破早期脉冲规律。',
    shortWhy: '若参照往轮供给收缩前90天的下游备货行为，公司短期出货与合同负债可能出现阶段性增长。',
    longWhy: '若历史跨季消化阵痛重现，第91至365天期间客户补库放缓可能令销量增速回归常态。',
  },
  conspiracy: {
    narrative: '非主流预期差视角检验渠道囤货与跨期确认偏差：表观紧缺可能混杂贸易商锁库搬移，需防范把库存挪移误判为终端消费扩张。',
    basis: '从隐性社会库存、保税区仓单流向与季度末收入确认激励切入排查统计口径幻觉。',
    mechanism: '贸易商在涨价预期下集中锁定现货仓单，短期放大表观显性去库幅度但并未真正进入终端制造。',
    countercase: '若下游工业用电、成品出货与显性去库同步印证，则排除单纯贸易囤货假说。',
    question: '预期差追问：显性仓单下降究竟反映终端真实消耗加速，还是货权向隐性贸易库存转移？',
    ifConfirmed: '若显性库存下降但下游加工开工率低迷且隐性库存回流，则支持囤货搬移解释。',
    ifRefuted: '若下游终端交付量与显性去库连续同步改善，则推翻跨期囤货假设。',
  },
  adversarial: {
    narrative: '反方证伪视角在原题供给收紧前提下提出最强对冲路径：综合流动性收紧与下游高价负反馈可能压制价格并吞噬中下游销量。',
    basis: '在供给收缩前提不变时，从宏观流动性约束、下游替代减量与套保损益三条反例检验主论点。',
    mechanism: '全球流动性偏紧抑制金融属性溢价，同时原料高企迫使下游推迟采购或改用替代材料，抵消涨价收益。',
    countercase: '若刚性电网与算力基建需求对价格不敏感且流动性压力缓解，则反方负反馈路径受限。',
    question: '红蓝对抗焦点在于宏观流动性压制与下游负反馈是否会抵消实物端紧缺带来的盈利改善？',
    ifConfirmed: '若现货贴水扩大、下游开工率下滑且公司套保或加工亏损扩大，则反方证伪成立。',
    ifRefuted: '若现货维持高升水且公司季度实现均价与销量双升，则反方压制假设不成立。',
    shortWhy: '如果全球流动性偏紧压制大宗价格且下游畏高缓采，短期公司产品实现均价与出货节奏仍可能承压。',
    longWhy: '若高价持续诱导下游材料替代并引发竞争对手扩产，中长期分部毛利率扩张空间将受挤压。',
  },
}

function makeStage2Lens(requestId, event, quote, id, ticker) {
  const copy = DISTINCT_LENS_COPY[id]
  return {
    request_id: requestId,
    event,
    id,
    title: PERSPECTIVE_TITLES[id],
    confidence: 'low',
    mechanisms: id === 'conspiracy' ? [] : [copy.mechanism, copy.countercase],
    narrative: copy.narrative,
    reasoning: {
      supportMode: 'conditional',
      basis: copy.basis,
      mechanism: copy.mechanism,
      ...(copy.difference ? { difference: copy.difference } : {}),
      countercase: copy.countercase,
    },
    critique: {
      quote,
      question: copy.question,
      ifConfirmed: copy.ifConfirmed,
      ifRefuted: copy.ifRefuted,
    },
    ...(id === 'conspiracy'
      ? { companyImpacts: [], companyGap: '非主流视角检验市场预期差，不直接绑定单一公司净方向。' }
      : {
          companyImpacts: [{
            ticker,
            shortTerm: {
              direction: id === 'adversarial' ? 'bear' : 'bull',
              why: copy.shortWhy,
              watch: id + ' 短期跟踪：季度订单、库存与结算价差',
              confidenceIndex: 28,
              confidenceBasis: '条件推演，尚待公司专项披露验证。',
              citations: [],
            },
            longTerm: {
              direction: id === 'adversarial' ? 'bear' : 'bull',
              why: copy.longWhy,
              watch: id + ' 中长期跟踪：半年报分部收入与毛利率',
              confidenceIndex: 25,
              confidenceBasis: '取决于后续产能投放与下游需求。',
              citations: [],
            },
          }],
        }),
  }
}

function registerHostWithMockWeb(articleHtml = '<p>行业供需紧缺引发产业链上下游订单与排产调整。</p>', title = '产业链供需动态报道') {
  const registered = new Map()
  const newsUrl = 'https://www.reuters.com/technology/chain-update-2026/'
  const web = {
    async search() { return { sources: [{ url: newsUrl, title }] } },
    async fetch({ url }) {
      return {
        url,
        statusCode: 200,
        truncated: false,
        body: {
          kind: 'html',
          content: '<html><head><meta property="article:published_time" content="2026-11-18"><meta property="og:title" content="' + title + '"></head><body><article>' + articleHtml + '</article></body></html>',
        },
      }
    },
  }
  apply({
    get: name => (name === 'web' ? web : undefined),
    tools: { register: tool => registered.set(tool.name, tool) },
  })
  return {
    scanTool: registered.get(SCAN_TOOL),
    perspectiveTool: registered.get(PERSPECTIVE_TOOL),
    resultTool: registered.get(RESULT_TOOL),
  }
}

function baseEpR4Draft(requestId, event, docId, docQuote, overrides = {}) {
  return {
    request_id: requestId,
    event,
    summary: {
      overall: '行业供给收缩与库存低位对上游资源端形成支撑，但综合流动性收紧限制估值扩张。',
      horizonDays: 90,
      confidence: 'low',
      confidenceRationale: '传导路径清楚，但单家公司实际成交均价与套保敞口仍需定期报告核验。',
    },
    bullish: [],
    bearish: [],
    scenarioCandidates: [],
    lowConfidence: [],
    falsifiers: ['若主要矿山复产超预期且下游开工率大幅回落，则供给紧缺推演失效。'],
    openQuestions: ['相关公司下一季度自产矿销量与冶炼加工费结算口径如何变化？'],
    dataGaps: ['本次材料未提供单家公司当季套期保值头寸与长协锁价明细。'],
    disclaimers: ['本报告仅作条件情景研究，不构成投资建议。'],
    verificationPlan: {
      question: '冶炼检修减产是否实质传导为精炼铜库存继续去化与上游矿企销售均价抬升？',
      source: '上期所周度注册仓单数据及上市公司季度主要经营数据公告。',
      timing: '未来4周仓单周报及下一份季度经营公告披露日。',
      overturn: '若注册仓单连续累库且公司披露实现售价环比下跌，则撤回偏多判断。',
    },
    factChecks: [{
      claim: docQuote,
      status: 'reported',
      citations: [{ sourceId: docId, quote: docQuote }],
    }],
    ...overrides,
  }
}

// 1. ep-r4 中，全链扩展公司进入 bullish → 拒收；同一公司放进 scenarioCandidates → 接受
test('F1: ep-r4 全链扩展公司进入 bullish 拒收，放进 scenarioCandidates 接受', async () => {
  const quote = '受外部先进算力芯片出口管制收紧影响，国内智算中心加快评估华为昇腾算力配套方案'
  const { scanTool, perspectiveTool, resultTool } = registerHostWithMockWeb('<p>' + quote + '。</p>', '海外AI算力供应收紧催化昇腾产业链本土替代')
  const event = '2026年11月，海外AI算力芯片供应收紧，请分析未来三个月对国产华为昇腾AI算力产业链及配套环节的影响。'
  const requestId = 'ep-r4-web-horizons-critical-v060-f1'
  const coordId = 'session-event-predict-' + requestId

  const scanOut = await scanTool.execute({
    event, request_id: requestId, public_query: 'AI算力 昇腾 自主可控', scan_only: true,
  }, { agent: { id: coordId } })

  const candidateSet = new Set(scanOut.candidates.map(c => c.ticker))
  const expandedCompany = scanOut.companies.find(c => !candidateSet.has(c.ticker))
  assert.ok(expandedCompany, '测试需命中至少一家不在 24 个展示候选内的全链扩展公司')

  for (const id of PERSPECTIVE_IDS) {
    await perspectiveTool.execute({
      perspective: makeStage2Lens(requestId, event, '海外AI算力芯片供应收紧', id, scanOut.candidates[0].ticker),
    }, { agent: { id: coordId + '-lens-' + id } })
  }

  const doc = scanOut.publicResearch.documents[0]

  // 放进正式榜单 bullish → 拒收 (EP_UNIVERSE)
  const badDraft = baseEpR4Draft(requestId, event, doc.id, quote, {
    bullish: [{
      ticker: expandedCompany.ticker,
      name: expandedCompany.name,
      market: expandedCompany.market,
      direction: 'bull',
      score: 35,
      confidence: 'low',
      mechanism: '若算力配套扩容，该扩展公司可能间接受益。',
      watch: '下一期订单披露',
      perspectives: ['industry'],
    }],
  })
  await assert.rejects(
    () => resultTool.execute({ result: badDraft }, { agent: { id: coordId }, callId: 'f1-bad' }),
    err => err.code === 'EP_UNIVERSE' && /scenarioCandidates/.test(err.message)
  )

  // 同一扩展公司放进 scenarioCandidates（不含 score）→ 接受
  const okDraft = baseEpR4Draft(requestId, event, doc.id, quote, {
    scenarioCandidates: [{
      ticker: expandedCompany.ticker,
      name: expandedCompany.name,
      market: expandedCompany.market,
      direction: 'bull',
      mechanism: '若算力配套需求外溢，该全链扩展标的具备潜在订单弹性，待敞口披露核实。',
      shockType: 'S',
      regimeNote: '成长链处于综合流动性逆风，仅列情景推演区观察。',
      watch: '下一期定期报告算力配套收入占比',
      perspectives: ['industry'],
    }],
  })
  const receipt = await resultTool.execute({ result: okDraft }, { agent: { id: coordId }, callId: 'f1-ok' })
  assert.equal(receipt.ok, true)
  assert.equal(receipt.stage, 'final')
  const meta = resultTool.output.presentationMeta({ result: okDraft }, receipt)
  assert.equal(meta.scenarioCandidates.length, 1)
  assert.equal(meta.scenarioCandidates[0].ticker, expandedCompany.ticker)
  assert.equal(meta.scenarioCandidates[0].score, undefined)
})

// 2. ep-r4 中，中置信且没有可定位敞口披露的上榜公司 → 拒收（验证 !deep 豁免已经移除）
test('F2: ep-r4 中置信且无可定位敞口披露的上榜公司被拒收（!deep 豁免已移除）', async () => {
  const quote = '新规对海外晶圆制造设备出口实施许可管理并给出90天豁免过渡窗口期'
  const { scanTool, perspectiveTool, resultTool } = registerHostWithMockWeb('<p>' + quote + '。</p>', '晶圆设备出口许可新规设90天过渡期')
  const event = '2026年11月，海外晶圆制造设备出口许可收紧并设90天过渡期，评估未来三个月对半导体设备产业链的影响。'
  const requestId = 'ep-r4-web-horizons-critical-v060-f2'
  const coordId = 'session-event-predict-' + requestId

  const scanOut = await scanTool.execute({
    event, request_id: requestId, public_query: '晶圆设备 出口许可', scan_only: true,
  }, { agent: { id: coordId } })
  const cand = scanOut.candidates[0]

  for (const id of PERSPECTIVE_IDS) {
    await perspectiveTool.execute({
      perspective: makeStage2Lens(requestId, event, '海外晶圆制造设备出口许可收紧', id, cand.ticker),
    }, { agent: { id: coordId + '-lens-' + id } })
  }

  const doc = scanOut.publicResearch.documents[0]
  const draft = baseEpR4Draft(requestId, event, doc.id, quote, {
    bullish: [{
      ticker: cand.ticker,
      name: cand.name,
      market: cand.market,
      direction: 'bull',
      score: 55,
      confidence: 'medium',
      mechanism: '若国产替代加快，公司设备订单可能增长。',
      watch: '季度新签订单',
      perspectives: ['industry'],
    }],
  })

  await assert.rejects(
    () => resultTool.execute({ result: draft }, { agent: { id: coordId }, callId: 'f2-no-exposure' }),
    err => err.code === 'EP_VALIDATION' && /公司敞口需有可定位的披露/.test(err.message)
  )
})

// 3. ep-r4 中，正式榜单非空 → 返回 review 阶段而不是直接 final；两个榜单都为空 → 直接 final
test('F3: ep-r4 正式榜单非空时返回 review 阶段并复核上榜公司；两榜皆空时直接 final', async () => {
  const quote = '受全球铜精矿加工费走低与原料供应偏紧影响，多家国内铜冶炼厂安排四季度检修减产'
  const { scanTool, perspectiveTool, resultTool } = registerHostWithMockWeb('<p>' + quote + '。</p>', '铜精矿紧缺带动多家国内铜冶炼厂检修减产')
  const event = '2026年下半年全球铜精矿紧缺、多家国内铜冶炼厂安排检修减产，请分析未来三个月对铜产业链的影响。'

  // Case A: 正式榜单非空 -> review -> logicReview -> final
  const reqNonEmpty = 'ep-r4-web-horizons-critical-v060-f3a'
  const coordA = 'session-event-predict-' + reqNonEmpty
  const scanA = await scanTool.execute({
    event, request_id: reqNonEmpty, public_query: '铜精矿 铜冶炼 检修减产', scan_only: true,
  }, { agent: { id: coordA } })
  const copperCand = scanA.candidates.find(c => c.source?.locator?.includes('铜精矿')) || scanA.candidates[0]

  for (const id of PERSPECTIVE_IDS) {
    await perspectiveTool.execute({
      perspective: makeStage2Lens(reqNonEmpty, event, '全球铜精矿紧缺', id, copperCand.ticker),
    }, { agent: { id: coordA + '-lens-' + id } })
  }

  const docA = scanA.publicResearch.documents[0]
  const nonEmptyDraft = baseEpR4Draft(reqNonEmpty, event, docA.id, quote, {
    bullish: [{
      ticker: copperCand.ticker,
      name: copperCand.name,
      market: copperCand.market,
      direction: 'bull',
      impactTier: 'medium',
      confidence: 'low',
      mechanism: '如果铜精矿紧缺延续且公司自产铜矿保持稳定产出，矿端业务毛利有望受益。',
      shockType: 'S',
      regimeNote: '实物库存偏紧但受全球综合流动性收紧压制。',
      watch: '季度矿产铜销量与铜精矿TC现货报价',
      perspectives: ['industry'],
      evidence: [{
        source: copperCand.source.document,
        date: copperCand.source.publishedAt,
        url: copperCand.source.url,
        locator: copperCand.source.page ? '第 ' + copperCand.source.page + ' 页' : '正文',
        scope: 'exposure',
        detail: copperCand.source.locator,
      }],
    }],
  })
  const reviewReceipt = await resultTool.execute({ result: nonEmptyDraft }, { agent: { id: coordA }, callId: 'f3a-draft' })
  assert.equal(reviewReceipt.ok, false)
  assert.equal(reviewReceipt.stage, 'review')
  assert.equal(reviewReceipt.reasoningProtocol, 'ep-r4')
  assert.ok(reviewReceipt.reviewTicket)

  const finalReceipt = await resultTool.execute({
    result: {
      request_id: reqNonEmpty,
      event,
      logicReview: {
        ticket: reviewReceipt.reviewTicket,
        netDirection: 'conditional',
        exposureAnchor: '铜精矿',
        upside: '若铜精矿供应持续偏紧且自产矿产量按计划兑现，矿端毛利有望改善。',
        downside: '若全球流动性收紧引发铜价回落或冶炼板块亏损扩大，将抵消矿端收益。',
        netTest: '对比公司季度矿产铜实现均价、冶炼加工费与上年同期及LME/沪铜基准均价。',
        recoveryBasis: 'unknown',
        recoveryTest: '跟踪下一份定期报告矿山产销量及行业TC长单谈判结果。',
        carryover: '检修期内的减产影响当季冶炼产量，后续是否补产需看原料采购恢复情况。',
        samePremiseFalsifier: '在铜精矿紧缺前提不变时，若宏观流动性冲击导致铜价持续下跌且公司矿端毛利率环比下滑，则正向推断不成立。',
      },
    },
  }, { agent: { id: coordA }, callId: 'f3a-final' })
  assert.equal(finalReceipt.ok, true)
  assert.equal(finalReceipt.stage, 'final')

  // Case B: 两个正式榜单都为空 -> 直接 final
  const reqEmpty = 'ep-r4-web-horizons-critical-v060-f3b'
  const coordB = 'session-event-predict-' + reqEmpty
  const scanB = await scanTool.execute({
    event, request_id: reqEmpty, public_query: '铜冶炼 检修减产', scan_only: true,
  }, { agent: { id: coordB } })
  for (const id of PERSPECTIVE_IDS) {
    await perspectiveTool.execute({
      perspective: makeStage2Lens(reqEmpty, event, '全球铜精矿紧缺', id, scanB.candidates[0].ticker),
    }, { agent: { id: coordB + '-lens-' + id } })
  }
  const emptyDraft = baseEpR4Draft(reqEmpty, event, scanB.publicResearch.documents[0].id, quote, {
    bullish: [],
    bearish: [],
    scenarioCandidates: [{
      ticker: scanB.candidates[0].ticker,
      name: scanB.candidates[0].name,
      market: scanB.candidates[0].market,
      direction: 'bull',
      mechanism: '若矿端紧缺延续但缺乏当期套保披露，暂放情景推演区跟踪。',
      shockType: 'S',
      regimeNote: '受综合流动性压制，先观察现货升贴水。',
      watch: '季度矿产铜销售均价',
      perspectives: ['industry'],
    }],
  })
  const directFinal = await resultTool.execute({ result: emptyDraft }, { agent: { id: coordB }, callId: 'f3b-final' })
  assert.equal(directFinal.ok, true)
  assert.equal(directFinal.stage, 'final')
})

// 4. 合成 prompt 快照测试：不包含 +20%、严禁、45..69、🔥、房价
test('F4: Prompt 清理快照测试：不含示例涨幅区间、示例分数、高压措辞、emoji 与笔误', async () => {
  const regime = await loadMacroRegime({ cutoff: '2026-11-27' })
  const sampleEvent = '2026年11月铜精矿加工费走低，请评估未来90天对铜产业链的影响。'
  const reqR4 = 'ep-r4-web-horizons-critical-v060-prompt'
  const reqR3 = 'ep-r3-web-horizons-critical-v060-prompt'

  const prompts = [
    buildScanStagePrompt(sampleEvent, reqR4, '用户补充判断'),
    ...PERSPECTIVE_IDS.map(id => buildPerspectiveWorkerPrompt({
      perspectiveId: id,
      event: sampleEvent,
      requestId: reqR4,
      scanDigest: '扫描摘要',
      macroRegime: regime,
      industries: [{ id: 'copper', name: '铜产业链' }],
      redTeamTargets: id === 'adversarial' ? '红蓝靶向目标' : undefined,
      userThesis: '用户补充判断',
    })),
    buildSynthesisStagePrompt({
      event: sampleEvent,
      requestId: reqR4,
      macroRegime: regime,
      industries: [{ id: 'copper', name: '铜产业链' }],
      perspectivesById: Object.fromEntries(PERSPECTIVE_IDS.map(id => [id, { title: PERSPECTIVE_TITLES[id], confidence: 'low', narrative: '摘要' }])),
      userThesis: '用户补充判断',
    }),
    buildPredictionPrompt(sampleEvent, reqR3),
    buildPredictionPrompt(sampleEvent, 'ep-r3-local-v060'),
  ].join('\n\n')

  for (const forbidden of [
    '+20%', '-15%', '+35%', '-25%', '-30%', '+40%',
    '82', '-72',
    '严禁', '45..69', '🔥', '⚖️', '房价', '重装从',
    '偷懒', '有血有肉', '一竿子推深', 'priceRange',
  ]) {
    assert.equal(prompts.includes(forbidden), false, 'Prompt 不得包含被清理词项: ' + forbidden)
  }
  assert.ok(prompts.includes('scenarioCandidates'))
  assert.ok(prompts.includes('earningsBridge'))
  assert.ok(prompts.includes('2026-W48'))
})

// 5. 水位加载：无截至日时取 W48；截至日为 2026-11-20 时返回 null；W48 相对 2026-12-20 判为 stale
test('F5: 宏观流动性水位时点加载：无截至日取 W48、早于快照返回 null、超 10 天标记 stale', async () => {
  const latest = await loadMacroRegime({ cutoff: null, today: '2026-12-05' })
  assert.equal(latest?.snapshotId, '2026-W48')
  assert.equal(latest?.asOf, '2026-11-27')
  assert.equal(latest?.stale, false)

  const beforeW48 = await loadMacroRegime({ cutoff: '2026-11-20' })
  assert.equal(beforeW48, null)

  const staleByCutoff = await loadMacroRegime({ cutoff: '2026-12-20' })
  assert.equal(staleByCutoff?.snapshotId, '2026-W48')
  assert.equal(staleByCutoff?.stale, true)

  const staleByToday = await loadMacroRegime({ cutoff: null, today: '2026-12-20' })
  assert.equal(staleByToday?.stale, true)

  // 验证历史回看扫描在 2026-11-20 时返回 null 并在 missing 中写明缺口
  const { scanTool } = registerHostWithMockWeb()
  const scanHistorical = await scanTool.execute({
    event: '资料截至日：2026-11-20\n假设铜冶炼厂安排检修减产。',
    request_id: 'ep-r3-local-v060-hist-null',
  }, { agent: { id: 'session-event-predict-ep-r3-local-v060-hist-null' } })
  assert.equal(scanHistorical.macroRegime, null)
  assert.ok(scanHistorical.missing.some(msg => msg.includes('2026-11-20') && msg.includes('宏观流动性水位')))
})

// 6. 规则：铜链 bull + W48 → liquidity_suppressed；ai-compute bull + W48 → headwind，multipleCap = 0；通信对应的链 → crowdedBeforeEvent: true
test('F6: 宏观水位确定性规则覆盖 28 条链：铜链压制、AI 算力逆风与倍数上限 0、通信映射拥挤', async () => {
  assert.equal(Object.keys(CHAIN_STYLE_MAP).length, 28, '链条风格映射必须覆盖全部 28 条产业链')
  const w48 = await loadMacroRegime({ cutoff: '2026-11-27' })
  assert.ok(w48)

  const copperBull = regimeAlignment('copper', 'bull', w48)
  assert.equal(copperBull.alignment, 'liquidity_suppressed')
  assert.match(copperBull.reason, /供给逻辑成立但价格受流动性压制/)

  const aiBull = regimeAlignment('ai-compute', 'bull', w48)
  assert.equal(aiBull.alignment, 'headwind')
  assert.equal(multipleExpansionCap('ai-compute', w48), 0)

  // 通信（1W +17.52% >= 8%）映射链拥挤判定
  assert.equal(checkCrowdedBeforeEvent('ai-compute', w48), true)
  assert.equal(checkCrowdedBeforeEvent('commercial-aerospace', w48), true)
  // 食品饮料（1W -0.46%，分位 10）未拥挤
  assert.equal(checkCrowdedBeforeEvent('prepared-food', w48), false)

  // simulated 字段必须跳过，回退为 neutral 并说明原因
  const simulatedRegime = structuredClone(w48)
  simulatedRegime.scores.compositeLiquidityScore.provenance = 'simulated'
  const skipped = regimeAlignment('ai-compute', 'bull', simulatedRegime)
  assert.equal(skipped.alignment, 'neutral')
})

// 7. host 会覆盖模型自填的 regimeAlignment
test('F7: Host 强制重算并覆盖模型自填的 regimeAlignment、multipleCap 与 crowdedBeforeEvent', async () => {
  const { scanTool, resultTool } = registerHostWithMockWeb()
  const event = '假设半导体先进封装设备交付延期。'
  const requestId = 'v060-f7-overwrite'
  const scan = await scanTool.execute({ event, request_id: requestId })
  const cand = scan.candidates[0]

  const forgedSubmission = {
    request_id: requestId,
    event,
    summary: { overall: '短期设备交付需跟踪排产。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id,
      title: PERSPECTIVE_TITLES[id],
      narrative: id + ' 条件推演。',
      mechanisms: id === 'conspiracy' ? [] : ['排产传导'],
      confidence: 'low',
      affectedTickers: id === 'industry' ? [cand.ticker] : [],
    })),
    bullish: [{
      ticker: cand.ticker,
      name: cand.name,
      market: cand.market,
      direction: 'bull',
      score: 30,
      confidence: 'low',
      mechanism: '若本地替代订单增加则受益。',
      shockType: 'P',
      regimeNote: '模型解释句保留，但顺逆风枚举必须由宿主覆盖。',
      regimeAlignment: 'tailwind',
      multipleCap: 'p80',
      crowdedBeforeEvent: false,
      perspectives: ['industry'],
    }],
    bearish: [],
    lowConfidence: [],
    falsifiers: ['下游削减资本开支'],
    openQuestions: ['新签订单增速'],
    dataGaps: ['本次材料未提供单季排产明细'],
    disclaimers: ['测试样例'],
  }

  const receipt = await resultTool.execute({ result: forgedSubmission })
  const meta = resultTool.output.presentationMeta({ result: forgedSubmission }, receipt)
  assert.equal(meta.bullish[0].regimeAlignment, 'headwind')
  assert.equal(meta.bullish[0].multipleCap, 0)
  assert.equal(meta.bullish[0].crowdedBeforeEvent, true)
  assert.equal(meta.bullish[0].shockType, 'P')
})

// 8. 旧版 ep-r3 / ep-r4 报告 fixture 在新 UI 下渲染不报错
test('F8: 旧版 ep-r2 / ep-r3 / ep-r4 历史报告缺失新字段时正常回看，显示本报告无水位快照与本报告无此项', () => {
  const ResultView = createResultView({ createElement })
  const legacyPerspectives = PERSPECTIVE_IDS.map(id => ({
    id,
    title: PERSPECTIVE_TITLES[id],
    narrative: '旧版报告视角正文。',
    mechanisms: id === 'conspiracy' ? [] : ['旧版传导链'],
    confidence: 'low',
    affectedTickers: id === 'industry' ? ['002156.SZ'] : [],
  }))

  const legacyR3 = {
    requestId: 'ep-r3-legacy-saved',
    reasoningProtocol: 'ep-r3',
    event: '旧版存储事件记录',
    summary: { overall: '旧版摘要第一句结论。后续补充背景说明与跟踪条件。', horizonDays: 90, confidence: 'low' },
    perspectives: legacyPerspectives,
    bullish: [{
      ticker: '002156.SZ',
      name: '通富微电',
      market: 'CN',
      direction: 'bull',
      score: 25,
      mechanism: '旧版利好逻辑',
      perspectives: ['industry'],
    }],
    bearish: [],
    lowConfidence: [],
    falsifiers: ['旧版反证'],
    openQuestions: ['旧版待查问题'],
    dataGaps: ['旧版数据缺口'],
    disclaimers: ['旧版免责声明'],
  }

  const legacyR4 = {
    ...structuredClone(legacyR3),
    requestId: 'ep-r4-web-horizons-critical-legacy',
    reasoningProtocol: 'ep-r4',
    pipelineMode: 'multi-agent-4+1',
    bullish: [{
      ...legacyR3.bullish[0],
      priceRange: '旧版情景区间 +10%~+20%',
    }],
  }

  for (const fixture of [legacyR3, legacyR4]) {
    const tree = ResultView({ result: fixture })
    const txt = textContent(tree)
    assert.ok(txt.includes('本报告无水位快照'))
    assert.ok(txt.includes('本报告无此项'))
  }
  assert.ok(textContent(ResultView({ result: legacyR4 })).includes('旧版情景区间 +10%~+20%'))
})

// 9. earningsBridge 的三类用例
test('F9: earningsBridge 覆盖缺出处返回 incomplete、完整输入精确计算区间、非法范围抛出错误', () => {
  // 1) 缺出处 -> incomplete（exposureShare 无 citation 视为 unknown）
  const noCitation = computeEarningsBridge({
    exposureShare: 0.5,
    volumeChangePct: { value: 10, citation: '2025年报第15页产量指引' },
    priceChangePct: { value: 10, citation: '上期所铜均价变动' },
    passThrough: { value: 1, citation: '矿产铜按现货基准计价' },
  })
  assert.equal(noCitation.status, 'incomplete')
  assert.ok(noCitation.missing.some(item => item.includes('exposureShare')))
  assert.equal(noCitation.deltaRevenuePct, undefined)

  // 2) 完整输入 -> 确定性计算营收与毛利变动区间
  // s=0.5, v=+10% (0.1), p=+20% (0.2), k=0.5 => effPrice=+10% (0.1)
  // deltaRev = 0.5 * ((1.1 * 1.1) - 1) * 100 = 0.5 * 21% = +10.5%
  // m=0.25 => deltaGp = 0.5 * (0.1 + (1.1 * 0.1)/0.25) * 100 = 0.5 * (0.1 + 0.44) * 100 = +27%
  const complete = computeEarningsBridge({
    exposureShare: { min: 0.5, max: 0.5, citation: '2025年报分部表：矿产铜收入占比50%' },
    volumeChangePct: { min: 10, max: 10, citation: '题设销量增长10%' },
    priceChangePct: { min: 20, max: 20, citation: '题设基准铜价变动20%' },
    passThrough: { min: 0.5, max: 0.5, citation: '长协与现货各半折算传导系数0.5' },
    segmentMargin: { min: 0.25, max: 0.25, citation: '2025年报分部毛利率25%' },
  })
  assert.equal(complete.status, 'complete')
  assert.deepEqual(complete.deltaRevenuePct, { min: 10.5, max: 10.5 })
  assert.deepEqual(complete.deltaGrossProfitPct, { min: 27, max: 27 })

  // 3) 非法范围 -> 拒绝
  for (const illegal of [
    { exposureShare: { value: 1.2, citation: 'x' }, volumeChangePct: 0, priceChangePct: 0, passThrough: 0.5 },
    { exposureShare: { value: 0.4, citation: 'x' }, volumeChangePct: [20, 5], priceChangePct: 0, passThrough: 0.5 },
    { exposureShare: { value: 0.4, citation: 'x' }, volumeChangePct: 5, priceChangePct: 5, passThrough: -0.2 },
    { exposureShare: { value: 0.4, citation: 'x' }, volumeChangePct: 5, priceChangePct: 5, passThrough: 0.5, segmentMargin: 0 },
  ]) {
    assert.throws(() => computeEarningsBridge(illegal), err => err instanceof RangeError && err.code === 'EP_EARNINGS_BRIDGE_RANGE')
  }
})

// 10. 题意确认：扫描回执到达后，阶段 2 不会自动启动；点击确认后才启动；开启「跳过确认」后会直接启动
test('F10: 题意确认步骤：默认扫描后暂停等待确认，点击确认启动阶段 2，开启跳过确认后自动启动', async t => {
  const { scanTool } = registerHostWithMockWeb('<p>受全球铜精矿加工费持续走低影响，多家国内铜冶炼厂安排四季度检修减产。</p>', '铜精矿加工费走低带动铜冶炼检修减产')
  const event = '2026年下半年铜精矿紧缺减产，请分析未来三个月对铜产业链的影响。'
  const timerOpts = { setTimer: () => 0, clearTimer: () => {} }

  function createMockMultiAgentSessions() {
    const created = []
    const listListeners = new Set()
    const listeners = new Map()
    const entries = new Map()
    const emit = (sid, type, data) => {
      const prev = entries.get(sid) || { entries: [], change: { kind: 'replace', entries: [] } }
      const entry = { type: 'event', event: { seq: prev.entries.length + 1, time: Date.now(), type, data } }
      entries.set(sid, { entries: [...prev.entries, entry], change: { kind: 'append', entries: [entry] } })
      for (const fn of listeners.get(sid) || []) fn()
    }
    const sessions = {
      created,
      list: {
        getSnapshot: () => ({ phase: 'ready', ids: [...created] }),
        subscribe(fn) { listListeners.add(fn); return () => listListeners.delete(fn) },
      },
      async create({ sessionId }) {
        created.push(sessionId)
        entries.set(sessionId, { entries: [], change: { kind: 'replace', entries: [] } })
        listeners.set(sessionId, new Set())
        for (const fn of listListeners) fn()
        return sessionId
      },
      retain(sessionId) {
        if (!entries.has(sessionId)) {
          entries.set(sessionId, { entries: [], change: { kind: 'replace', entries: [] } })
          listeners.set(sessionId, new Set())
        }
        const session = {
          getSnapshot: () => ({ removed: false }),
          subscribe: () => () => {},
          beginSubmission: () => ({ requestId: 'rpc-' + Math.random().toString(16).slice(2), abandon() {} }),
          async prompt(parts, _mode, _sig, rpcId) {
            const promptText = parts[0]?.text || ''
            queueMicrotask(async () => {
              if (!/-lens-/.test(sessionId) && promptText.includes('阶段 1/3')) {
                const reqId = sessionId.replace(/^session-event-predict-/, '')
                emit(sessionId, 'turn/start', { turn: 1 })
                emit(sessionId, 'user/message', { turn: 1, source: { rpcId } })
                const scanArgs = { event, request_id: reqId, public_query: '铜精矿 检修', scan_only: true }
                emit(sessionId, 'tool/call', { callId: 'c-scan', name: SCAN_TOOL, arguments: JSON.stringify(scanArgs), turn: 1 })
                const out = await scanTool.execute(scanArgs, { agent: { id: sessionId } })
                emit(sessionId, 'tool/result', {
                  message: { source: { callId: 'c-scan' }, isError: false, content: scanTool.output.render(scanArgs, out) },
                  meta: scanTool.output.presentationMeta(scanArgs, out),
                })
                emit(sessionId, 'turn/end', { turn: 1 })
              }
            })
            return { ok: true, value: { accepted: true } }
          },
        }
        const eventSource = {
          getSnapshot: () => entries.get(sessionId) || { entries: [], change: { kind: 'replace', entries: [] } },
          subscribe(fn) { listeners.get(sessionId).add(fn); return () => listeners.get(sessionId).delete(fn) },
        }
        return { ready: Promise.resolve({ sessionId, session, eventSource }), release() {} }
      },
    }
    return sessions
  }

  // 默认 skipConfirmation=false：扫描到达后停在 confirming，不创建任何 -lens- 会话
  const env1 = createMockMultiAgentSessions()
  const session1 = createPredictionSession(env1, timerOpts)
  t.after(() => session1.dispose())
  await session1.send(event, { verifyPublic: true, multiAgent: true })
  for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0))
  assert.equal(session1.getSnapshot().phase, 'confirming')
  assert.ok(session1.getSnapshot().scanConfirmation)
  assert.equal(env1.created.filter(id => /-lens-/.test(id)).length, 0, '确认前不得启动阶段 2 视角会话')

  // 点击确认后立即启动阶段 2
  assert.equal(session1.confirmScan(), true)
  for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0))
  assert.ok(env1.created.filter(id => /-lens-/.test(id)).length >= 2, '确认后应立即启动阶段 2 视角会话')
  session1.dispose()

  // 开启 skipConfirmation=true：扫描完成后自动进入阶段 2
  const env2 = createMockMultiAgentSessions()
  const session2 = createPredictionSession(env2, timerOpts)
  t.after(() => session2.dispose())
  await session2.send(event, { verifyPublic: true, multiAgent: true, skipConfirmation: true })
  for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0))
  assert.notEqual(session2.getSnapshot().phase, 'confirming')
  assert.ok(env2.created.filter(id => /-lens-/.test(id)).length >= 2, '跳过确认开启时扫描后应自动启动阶段 2')
  session2.dispose()
})

// 11. 证据状态横幅：三种触发条件各有一个用例，另有一个不触发的用例
test('F11: 证据状态横幅「假设情景推演」覆盖三种独立触发条件与不触发的对照用例', () => {
  const ResultView = createResultView({ createElement })
  const documentedLens = {
    id: 'industry',
    title: PERSPECTIVE_TITLES.industry,
    narrative: '已披露视角。',
    mechanisms: ['传导'],
    confidence: 'medium',
    reasoning: { supportMode: 'documented', basis: '年报原文', mechanism: '传导', countercase: '反证', sourceRef: 'https://example.com/a', quote: '年报披露原句' },
  }
  const conditionalLenses = PERSPECTIVE_IDS.map(id => ({
    id,
    title: PERSPECTIVE_TITLES[id],
    narrative: '条件视角。',
    mechanisms: id === 'conspiracy' ? [] : ['传导'],
    confidence: 'low',
    reasoning: { supportMode: 'conditional', basis: '假设前提', mechanism: '传导', countercase: '反证' },
  }))
  const mixedLenses = conditionalLenses.map(p => (p.id === 'industry' ? documentedLens : p))
  const formalRow = [{ ticker: '601899.SH', name: '紫金矿业', direction: 'bull', score: 65, mechanism: '矿端受益', perspectives: ['industry'] }]

  // 对照：公开检索读到原文 + 正式榜单非空 + 至少一路 documented -> 不触发
  const cleanReport = {
    event: '现实已核事件',
    summary: { overall: '证据充分的判断。', horizonDays: 90, confidence: 'medium' },
    publicResearch: { status: 'ok', documents: [{ id: 'S1', title: '原文', url: 'https://example.com/s1' }] },
    perspectives: mixedLenses,
    bullish: formalRow,
    bearish: [],
    scenarioCandidates: [],
    lowConfidence: [],
  }
  assert.equal(evaluateEvidenceBanner(cleanReport).triggered, false)
  assert.equal(findNodes(ResultView({ result: cleanReport }), n => n.props?.['data-evidence-banner'] === 'hypothesis').length, 0)

  // 触发 1：公开检索没有读到原文（documents 为空）
  const zeroDocsReport = { ...structuredClone(cleanReport), publicResearch: { status: 'no_matches', documents: [] } }
  assert.equal(evaluateEvidenceBanner(zeroDocsReport).triggered, true)
  const banner1 = findNodes(ResultView({ result: zeroDocsReport }), n => n.props?.['data-evidence-banner'] === 'hypothesis')
  assert.equal(banner1.length, 1)
  assert.ok(textContent(banner1[0]).includes('假设情景推演'))

  // 触发 2：正式榜单为空且只有情景区
  const scenarioOnlyReport = {
    ...structuredClone(cleanReport),
    bullish: [],
    bearish: [],
    scenarioCandidates: [{ ticker: '601899.SH', name: '紫金矿业', direction: 'bull', mechanism: '情景推演' }],
  }
  assert.equal(evaluateEvidenceBanner(scenarioOnlyReport).triggered, true)
  assert.equal(findNodes(ResultView({ result: scenarioOnlyReport }), n => n.props?.['data-evidence-banner'] === 'hypothesis').length, 1)

  // 触发 3：所有视角的 supportMode 都不是 documented
  const noDocumentedLensReport = { ...structuredClone(cleanReport), perspectives: conditionalLenses }
  assert.equal(evaluateEvidenceBanner(noDocumentedLensReport).triggered, true)
  assert.equal(findNodes(ResultView({ result: noDocumentedLensReport }), n => n.props?.['data-evidence-banner'] === 'hypothesis').length, 1)
})

// 12. 公司标签：强度档的边界值（39 / 40 / 69 / 70）；情景区的标签不显示强度
test('F12: 公司标签强度档精确匹配 39/40/69/70 边界值，数字分不在标签显示，情景区标签不显示强度', () => {
  assert.equal(companyStrengthTier(39), '弱')
  assert.equal(companyStrengthTier(-39), '弱')
  assert.equal(companyStrengthTier(40), '中')
  assert.equal(companyStrengthTier(-40), '中')
  assert.equal(companyStrengthTier(69), '中')
  assert.equal(companyStrengthTier(-69), '中')
  assert.equal(companyStrengthTier(70), '强')
  assert.equal(companyStrengthTier(-70), '强')
  assert.equal(companyStrengthTier(85, { isScenario: true }), null)

  for (const [score, expectedTier] of [[39, '弱'], [40, '中'], [69, '中'], [70, '强']]) {
    const tag = renderCompanyTag(createElement, {
      ticker: '601899.SH',
      name: '紫金矿业',
      direction: 'bull',
      score,
      regimeAlignment: 'liquidity_suppressed',
      crowdedBeforeEvent: true,
      evidence: [{ source: '2025年报', date: '2026-03-25', url: 'https://static.cninfo.com.cn/zjin.pdf', locator: '第12页', scope: 'exposure', detail: '矿产铜产量107万吨' }],
    })
    const tierNodes = findNodes(tag, n => n.props?.['data-strength-tier'] !== undefined)
    assert.equal(tierNodes.length, 1)
    assert.equal(tierNodes[0].props['data-strength-tier'], expectedTier)
    assert.equal(textContent(tag).includes(String(score)), false, '标签上不得直接显示数字分')
    assert.ok(textContent(tag).includes('▲') && textContent(tag).includes('紫金矿业') && textContent(tag).includes('已披露'))
  }

  const scenarioTag = renderCompanyTag(createElement, {
    ticker: '000878.SZ',
    name: '云南铜业',
    direction: 'bear',
    mechanism: '冶炼加工费走低',
    regimeAlignment: 'neutral',
  }, { isScenario: true })
  assert.equal(findNodes(scenarioTag, n => n.props?.['data-strength-tier'] !== undefined).length, 0)
  assert.ok(textContent(scenarioTag).includes('▼') && textContent(scenarioTag).includes('云南铜业'))
})

// 13. 矩阵视图：视角方向不一致时出现「视角分歧」标记；旧报告缺少 companyImpacts 时矩阵退回卡片视图，不报错
test('F13: 公司 × 视角矩阵在同期限多空不一致时标注「视角分歧」；旧报告缺 companyImpacts 时自动退回卡片视图', () => {
  const ResultView = createResultView({ createElement })
  const divergentReport = {
    event: '铜精矿紧缺减产测试',
    summary: { overall: '上游矿端偏多但冶炼与宏观流动性存在分歧。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id,
      title: PERSPECTIVE_TITLES[id],
      narrative: id + ' 分析。',
      mechanisms: id === 'conspiracy' ? [] : ['传导'],
      confidence: 'low',
      ...(id === 'industry' || id === 'adversarial'
        ? {
            affectedTickers: ['601899.SH'],
            companyImpacts: [{
              ticker: '601899.SH',
              shortTerm: {
                direction: id === 'industry' ? 'bull' : 'bear',
                confidenceIndex: id === 'industry' ? 66 : 52,
                why: id === 'industry' ? '自产铜矿受益于供给收缩。' : '综合流动性收紧压制铜价表现。',
                confidenceBasis: '分视角依据',
                watch: '沪铜价格与矿产铜销量',
                citations: [{ sourceRef: 'https://static.cninfo.com.cn/zjin.pdf', quote: '矿产铜业务毛利占比居首' }],
              },
              longTerm: {
                direction: 'bull',
                confidenceIndex: 60,
                why: '铜矿资本开支周期长支撑中长期供需。',
                confidenceBasis: '长周期供给约束',
                watch: '新增矿山投产进度',
                citations: [],
              },
            }],
          }
        : {}),
    })),
    bullish: [{ ticker: '601899.SH', name: '紫金矿业', market: 'CN', direction: 'bull', score: 68, mechanism: '矿端受益', perspectives: ['industry'] }],
    bearish: [],
    lowConfidence: [],
  }

  const matrixTree = ResultView({ result: divergentReport })
  const companiesSec = findNodes(matrixTree, n => n.props?.className === 'ep-companies')[0]
  assert.equal(companiesSec.props['data-active-company-view'], 'matrix')
  const matrixNode = findNodes(matrixTree, n => n.props?.['data-company-matrix'] !== undefined)[0]
  assert.ok(matrixNode)
  const rowNode = findNodes(matrixNode, n => n.props?.['data-matrix-row'] === '601899.SH')[0]
  assert.equal(rowNode.props['data-divergent'], 'true')
  assert.ok(textContent(rowNode).includes('视角分歧'))

  // 旧报告缺少 companyImpacts -> 自动退回卡片视图，不报错
  const legacyNoImpacts = {
    ...divergentReport,
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id,
      title: PERSPECTIVE_TITLES[id],
      narrative: '旧版无 companyImpacts。',
      mechanisms: [],
      confidence: 'low',
    })),
  }
  const fallbackTree = ResultView({ result: legacyNoImpacts })
  const fallbackSec = findNodes(fallbackTree, n => n.props?.className === 'ep-companies')[0]
  assert.equal(fallbackSec.props['data-active-company-view'], 'cards')
  assert.equal(findNodes(fallbackTree, n => n.props?.['data-company-matrix'] !== undefined).length, 0)
  assert.equal(findNodes(fallbackTree, n => n.props?.['data-matrix-fallback'] === 'cards').length, 1)
})

// 14. 配色切换后，利好和利空的 class 互换，▲▼ 符号不变
test('F14: 红绿配色切换后利好与利空样式类互换，▲ 与 ▼ 方向符号保持不变', () => {
  const storage = memoryStorage()
  const prevStorage = globalThis.localStorage
  globalThis.localStorage = storage
  try {
    const { React, render } = createHarnessReact()
    const { EventPredictPanel } = createPanel(React, () => ({
      list: async () => [],
      add: async x => x,
      remove: async () => {},
      close() {},
    }))
    const sampleResult = {
      requestId: 'ep-r4-color-test',
      reasoningProtocol: 'ep-r4',
      pipelineMode: 'multi-agent-4+1',
      event: '配色切换测试事件',
      summary: { overall: '测试红绿配色互换。', horizonDays: 90, confidence: 'low' },
      perspectives: PERSPECTIVE_IDS.map(id => ({ id, title: PERSPECTIVE_TITLES[id], narrative: '正文', mechanisms: [], confidence: 'low' })),
      bullish: [{ ticker: '601899.SH', name: '紫金矿业', market: 'CN', direction: 'bull', score: 72, mechanism: '利好', perspectives: ['industry'] }],
      bearish: [{ ticker: '000878.SZ', name: '云南铜业', market: 'CN', direction: 'bear', score: -45, mechanism: '利空', perspectives: ['industry'] }],
      lowConfidence: [],
    }
    const session = {
      getSnapshot: () => ({ available: true, phase: 'success', result: sampleResult }),
      subscribe: () => () => {},
      send: async () => true,
      cancel() {},
      reset: () => true,
    }

    // 默认红涨绿跌
    const treeRedUp = render(EventPredictPanel, { session })
    const bullRedUp = findNodes(treeRedUp, n => n.props?.['data-company-tag'] === '601899.SH')[0]
    const bearRedUp = findNodes(treeRedUp, n => n.props?.['data-company-tag'] === '000878.SZ')[0]
    assert.ok(bullRedUp.props.className.includes('ep-tone-red'))
    assert.ok(bearRedUp.props.className.includes('ep-tone-green'))
    assert.ok(textContent(bullRedUp).includes('▲'))
    assert.ok(textContent(bearRedUp).includes('▼'))

    // 点击切换到绿涨红跌
    const toggleBtn = findNodes(treeRedUp, n => n.props?.['data-action'] === 'toggle-color-scheme')[0]
    toggleBtn.props.onClick()
    const treeGreenUp = render(EventPredictPanel, { session })
    const bullGreenUp = findNodes(treeGreenUp, n => n.props?.['data-company-tag'] === '601899.SH')[0]
    const bearGreenUp = findNodes(treeGreenUp, n => n.props?.['data-company-tag'] === '000878.SZ')[0]
    assert.ok(bullGreenUp.props.className.includes('ep-tone-green'))
    assert.ok(bearGreenUp.props.className.includes('ep-tone-red'))
    assert.ok(textContent(bullGreenUp).includes('▲'), '切换配色后利好仍须保持 ▲ 符号')
    assert.ok(textContent(bearGreenUp).includes('▼'), '切换配色后利空仍须保持 ▼ 符号')
  } finally {
    globalThis.localStorage = prevStorage
  }
})

// 15. 复核未通过的结果不能存入历史；情景结果存入时 tier 为 'scenario'
test('F15: 复核未通过的降级结果不可存入历史且展示可补充材料；情景结果手动存入时 tier 为 scenario', () => {
  const storage = memoryStorage()
  const store = createHistoryStore(storage)

  // 1) 复核未通过结果禁止存入历史
  const unresolvedDegraded = {
    degraded: true,
    unsaveable: true,
    stage: 'unresolved',
    kind: 'event-predict/unresolved@1',
    request_id: 'ep-r4-unresolved-1',
    event: '未能通过复核的事件',
    perspectives: PERSPECTIVE_IDS.map(id => ({ id, title: PERSPECTIVE_TITLES[id], narrative: id + ' 已完成视角内容', confidence: 'low' })),
    scenarioCandidates: [{ ticker: '601899.SH', name: '紫金矿业', direction: 'bull', mechanism: '初稿推演' }],
    unresolvedProblems: ['601899.SH 缺少可定位的公司敞口披露（scope=exposure）'],
  }
  assert.throws(() => store.add({ fullResult: unresolvedDegraded }), /未通过终稿复核/)
  assert.equal(store.list().length, 0)

  // 验证 UI 降级展示且不渲染存入历史按钮
  const { React, render } = createHarnessReact()
  const { EventPredictPanel } = createPanel(React, () => ({
    list: async () => store.list(),
    add: async entry => store.add(entry),
    remove: async id => store.remove(id),
    close() {},
  }))
  const degradedTree = render(EventPredictPanel, {
    session: {
      getSnapshot: () => ({
        available: true,
        phase: 'error',
        errorKind: 'EP_REVIEW_UNRESOLVED',
        error: '本轮复核结束',
        event: unresolvedDegraded.event,
        result: null,
        degradedResult: unresolvedDegraded,
      }),
      subscribe: () => () => {},
      send: async () => true,
      cancel() {},
      reset: () => true,
    },
  })
  assert.equal(findNodes(degradedTree, n => n.props?.['data-unresolved-degraded'] !== undefined).length, 1)
  assert.ok(textContent(degradedTree).includes('未通过终稿复核'))
  assert.ok(textContent(degradedTree).includes('可补充的材料'))
  assert.equal(findNodes(degradedTree, n => n.props?.['data-action'] === 'bring-back-to-input').length, 1)
  assert.equal(findNodes(degradedTree, n => n.props?.['data-action'] === 'save-history').length, 0)

  // 2) 正式榜单为空的情景推演结果存入时 tier 为 'scenario'；正式榜单非空存入时 tier 为 'evidence'
  const validScenarioResult = {
    request_id: 'ep-r4-scenario-tier-1',
    event: '纯情景推演事件',
    summary: { overall: '正式榜单为空，仅保留情景推演候选。', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({
      id,
      title: PERSPECTIVE_TITLES[id],
      narrative: id + ' 条件分析。',
      mechanisms: id === 'conspiracy' ? [] : ['条件传导'],
      confidence: 'low',
    })),
    bullish: [],
    bearish: [],
    scenarioCandidates: [{
      ticker: '601899.SH',
      name: '紫金矿业',
      market: 'CN',
      direction: 'bull',
      mechanism: '若铜精矿紧缺加剧则受益。',
      shockType: 'S',
      regimeNote: '受流动性压制',
      watch: '季度产量',
      perspectives: ['industry'],
    }],
    lowConfidence: [],
    falsifiers: ['供应恢复'],
    openQuestions: ['长单TC水平'],
    dataGaps: ['缺当季套保明细'],
    disclaimers: ['情景研究'],
  }
  const savedScenario = store.add({ fullResult: validScenarioResult })
  assert.equal(savedScenario.tier, 'scenario')

  const savedEvidence = store.add({
    fullResult: {
      ...validScenarioResult,
      request_id: 'ep-r4-evidence-tier-2',
      event: '有正式榜单证据的事件',
      bullish: [{
        ticker: '601899.SH',
        name: '紫金矿业',
        market: 'CN',
        direction: 'bull',
        score: 48,
        confidence: 'low',
        mechanism: '条件观察入榜',
        perspectives: ['industry'],
      }],
    },
  })
  assert.equal(savedEvidence.tier, 'evidence')
})
