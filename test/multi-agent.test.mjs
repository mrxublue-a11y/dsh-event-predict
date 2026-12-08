import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'

const createElement = (type, props, ...children) => ({
  type,
  props: { ...props, children: children.length <= 1 ? children[0] : children },
})
import { createPanel } from '../src/client/panel/index.js'
import { createResultView } from '../src/client/panel/result-view.js'
import { createPredictionSession } from '../src/client/panel/session-controller.js'
import {
  PERSPECTIVE_IDS,
  PERSPECTIVE_TITLES,
  RESULT_META_KIND,
  RESULT_TOOL,
  SCAN_META_KIND,
  SCAN_TOOL,
} from '../src/shared/contract.js'
import {
  PERSPECTIVE_META_KIND,
  PERSPECTIVE_TOOL,
} from '../src/shared/multi-agent.js'

const EVENT = '2026年11月，海外晶圆制造先进设备出口许可范围收紧并设90天豁免窗口，评估对半导体设备及封测产业链未来三个月的影响。'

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

const LENS_COPY = {
  politics: {
    narrative: '从政治与监管执行博弈看，商务部将海外先进晶圆设备纳入受控清单并设置90天豁免窗口，意在为盟友厂商清关和企业申请个案许可预留政商游说与缓冲空间，核心矛盾在于90天后最终许可审批通过率是否系统性收紧。',
    basis: '基于规则文本中的90天行政过渡窗设置及行业监管协调框架，推导政府部门审批权限与盟友协调摩擦对设备交付合规边界的影响。',
    mechanism: '监管清单范围决定企业必须逐笔申领许可；90天窗口内企业围绕关税与技术参数标准博弈，窗口关闭后的实际批复率直接决定海外供应是否实质停滞。',
    countercase: '若双边贸易磋商达成技术豁免延展或多数成熟节点机型获批常规通用许可，合规阻断强度将低于清单字面预期。',
    question: '监管核心矛盾在于：90天豁免窗口到期后，主管部门究竟对成熟工艺设备发放批量许可，还是连同运维备件一并否决？',
    ifConfirmed: '如果主管部门在过渡期内公布从严细则并驳回多家海外龙头对华增量设备出货申请，则支持合规长期收紧的判断。',
    ifRefuted: '如果公开联邦公报批出大范围通用豁免或延展豁免期超过半年，则监管硬约束论点不再成立。',
    shortWhy: '如果企业在90天过渡期内集中抢办尚未收紧的通关许可手续，短期合规订单报关可能脉冲放量，但需盯紧单笔批文有效性。',
    longWhy: '若90天窗期满后监管部门提高终审门槛，中长期涉外合规认证壁垒将迫使跨国制造客户重构本土供应商准入名单。',
  },
  industry: {
    narrative: '从产业链供需瓶颈与议价权拆解，刻蚀与薄膜沉积环节若出现海外供应受限，下游晶圆厂扩产节奏将在前90天呈现零部件提前囤货、中长期则围绕关键机台国产认证份额与单台毛利再分配展开。',
    basis: '依托半导体产业链图谱的设备—晶圆制造供应结构及扩产资本开支特征，推演瓶颈环节的替代弹性与定价权变动节奏。',
    mechanism: '上游核心模组供需吃紧抬高交期溢价，中游设备厂订单确认高度依赖客户端工艺线贯通验证与实际终验收签收，进而拉动收入与规模毛利弹性。',
    countercase: '若海外竞争设备存在充足海外组装替补渠道，或国内关键核心模组产能不足以支撑整机交付，国产设备厂商难以兑现增量订单与毛利改善。',
    question: '产业链关键争点在于：下游晶圆产线是否会因少数进口卡脖子机台停摆而削减整条扩产线资本开支，还是加速国产替代设备并机验证？',
    ifConfirmed: '如果后续季度设备板块在手订单及发出商品科目同步攀升且客户端良率验证达标，则证实产业链正向传导有效。',
    ifRefuted: '如果主要晶圆制造厂下修年度资本开支计划且设备发运与客户验收周期拉长，则证实整线卡脖子拖累上游配套。',
    shortWhy: '如果下游客户为防后续断供而在本季度优先释放本土已认证机台备货订单，公司短期排产负荷与预收款项有望上行。',
    longWhy: '取决于本土厂商能否在高阶工艺节点完成整机批量终验收，中长期（91–365天）替代份额提升将优化高附加值机台收入占比与毛利率。',
  },
  history: {
    narrative: '复盘2022年至2024年历次海外设备出口管控调整节奏：规则宣布后头90天普遍引发抢运拉货波峰，而真正考验企业业绩成色的是第180天之后客户实际投产节奏与存量耗材补库周期的分化。',
    basis: '对比历史多轮半导体设备管制周期的渠道库存反应、客户认证耗时与跨年订单消化规律，结合本次90天过渡窗推演阶段特征。',
    mechanism: '早期抢装先推升当期发运额与渠道备件库容，随后市场往往经历一段库存去化与工艺重新验证空窗期，导致同比订单增速在前高后低之间显著摆动。',
    countercase: '若本次本土设备厂商已有成熟替代机台在产线稳定量产，不再需要漫长的从零验证周期，历史周期的空窗震荡将大幅缩短。',
    difference: '相比2022年早期管制阶段本土认证覆盖尚浅，2026年本土重点产线已在多个关键制程完成多机台并机验证，供应链抗断供冗余明显更厚。',
    question: '历史对比核心问题在于：本轮是重演早期“先抢装脉冲、后六个月空窗退潮”的旧曲线，还是已经跨过替代临界点形成持续放量？',
    ifConfirmed: '如果未来两个季度行业出现首季发运高企而次季新增排产回落的走势，则证明历史抢装透支规律仍在重演。',
    ifRefuted: '如果连续三季度新增在手订单与客户端机台稼动率同步走高且无去库空窗，则说明本轮已突破早期历史范式约束。',
    shortWhy: '若参照往轮规则过渡期前90天下游普遍抢运关键配件，公司短期售后服务与备件销售可能显现脉冲回暖。',
    longWhy: '若历史切换阵痛期在本轮重新显现，中长期第91–365天期间客户端新老机台切线调优可能拖累设备验收回款周期。',
  },
  conspiracy: {
    narrative: '非主流预期差视角关注财务确认与渠道统计口径陷阱：90天豁免窗口天然诱使部分厂商提前确认为“抢装订单”或通过海外保税仓做渠道库龄搬移，短期景气热度可能掩盖真实终端晶圆需求并没有同比增长的事实。',
    basis: '从企业会计确认激励、合同负债结转规则与渠道经销商跨期囤货动机的二阶博弈切入，检验表观景气背后的统计幻觉。',
    mechanism: '面对即将落地的限制条款，下游与中间贸易商集中将次季原定采购提前锁定并在保税物流中心备货，短期把后续需求挪进当季财务报表。',
    countercase: '若客户终验收确认与下游晶圆实际投片产能扩张同步提速，说明需求增量源于真实扩产而非跨期挪动与渠道囤货。',
    question: '预期差追问：报表端合同负债与发货量的突然跳升，究竟代表真实的长期替代空间打开，还是仅仅把未来半年的采购额挤压到90天内提前入账？',
    ifConfirmed: '如果后续出现合同负债高增但主要晶圆客户实际晶圆出货量及CAPEX预算未见上修，则支持需求跨期透支的假说。',
    ifRefuted: '如果下游终端晶圆代工产能利用率与新开产线投片数实质同步扩张且持续超过三季，则推翻单纯跨期搬移假设。',
    shortWhy: '',
    longWhy: '',
  },
  adversarial: {
    narrative: '针对产业链与政治视角看重国产替代加速的主论点，反方红蓝靶向反驳认为：晶圆扩产遵循木桶短板法则，最稀缺的海外关键机台一旦卡在90天窗口后无法到厂，下游新线根本无法通线投产，反过来将迫使客户端整体延后本土配套设备的招标和终验收。',
    basis: '坚持原题90天许可收紧前提不变，从产线木桶瓶颈、验收前置条件与设备商研发成本刚性三条硬约束直击产业与政治论点的盲区。',
    mechanism: '下游产线若缺失少数海外核心单机即无法组成完整生产节拍，晶圆厂必然放缓其余配套本土机台的签收进度，叠加以低价抢标换验证会吞噬设备商净利率。',
    countercase: '若下游宣布在不依赖受限单机的成熟扩容产线上独立扩产，或者已用国产整线方案彻底替代该核心卡点机台，整线停摆反例将被消解。',
    question: '红蓝对抗焦点：本土设备厂商拿到“替代意向”后，能否绕开海外卡脖子关键单机在产线上真正跑通并完成财务终验收？',
    ifConfirmed: '如果主要制造客户因核心海外机台缺席而推迟新厂洁净室验收并延长设备厂商应收账款与发出商品周转天数，则反方爆破成功。',
    ifRefuted: '如果客户披露已实现纯国产化整线贯通并按原合约90天至一年周期如期签署终验收单，则反方压制假设被证伪。',
    shortWhy: '如果客户因核心海外瓶颈设备迟迟未获批而暂缓新线配套招标，即便有国产替代呼声，短期内该公司的设备出货与验收收入仍面临延后承压。',
    longWhy: '若替代机型为抢占客户产线验证入口被迫大幅让利且高企研发费用难以摊薄，中长期第91–365天盈利质量与毛利率弹性可能反而不及主视角乐观预期。',
  },
}

function validLensPayload(requestId, event, id, ticker) {
  const copy = LENS_COPY[id]
  return {
    request_id: requestId,
    event,
    id,
    title: PERSPECTIVE_TITLES[id],
    confidence: id === 'conspiracy' || id === 'history' ? 'low' : 'medium',
    mechanisms: id === 'conspiracy' ? [] : [
      copy.mechanism,
      copy.countercase,
    ],
    narrative: copy.narrative,
    reasoning: {
      supportMode: 'conditional',
      basis: copy.basis,
      mechanism: copy.mechanism,
      countercase: copy.countercase,
      ...(copy.difference ? { difference: copy.difference } : {}),
    },
    critique: {
      quote: '海外晶圆制造先进设备出口许可范围收紧并设90天豁免窗口',
      question: copy.question,
      ifConfirmed: copy.ifConfirmed,
      ifRefuted: copy.ifRefuted,
    },
    ...(id === 'conspiracy' ? {
      companyImpacts: [],
      companyGap: '非主流视角关注市场对抢装与跨期收入确认的预期差幻觉，不单独指向某家上市公司的固定净方向。',
    } : {
      companyImpacts: [{
        ticker,
        shortTerm: {
          direction: id === 'adversarial' ? 'bear' : 'bull',
          why: copy.shortWhy,
          watch: id + ' 视角短期跟踪：季度新签合同与客户预收款变化',
          confidenceIndex: 28,
          confidenceBasis: '条件行业链推演，缺乏本公司在豁免名单内的逐笔型号披露，信心指数控制在 28。',
          citations: [],
        },
        longTerm: {
          direction: id === 'adversarial' ? 'bear' : 'bull',
          why: copy.longWhy,
          watch: id + ' 视角中长期跟踪：替代设备客户端终验收数量与分部毛利率',
          confidenceIndex: 24,
          confidenceBasis: '中长期取决于客户端工艺验证和二次政策尺度，尚未取得覆盖一年的实证合同。',
          citations: [],
        },
      }],
    }),
  }
}

test('宿主 event_predict_perspective 严格隔离视角会话权限，复用统一冻结扫描并校验公司与假说契约', async () => {
  const registered = new Map()
  const newsUrl = 'https://www.reuters.com/technology/chip-tools-window-2026-11-15/'
  const web = {
    async search() {
      return { sources: [{ url: newsUrl, title: '出口新规设90天过渡窗' }] }
    },
    async fetch({ url }) {
      return {
        url,
        statusCode: 200,
        truncated: false,
        body: {
          kind: 'html',
          content: '<html><head><meta property="article:published_time" content="2026-11-15"><meta property="og:title" content="出口新规设90天过渡窗"></head><body><article><p>官员称海外先进晶圆设备出口许可新规设立90天豁免过渡窗口。</p></article></body></html>',
        },
      }
    },
  }
  apply({
    get: name => (name === 'web' ? web : undefined),
    tools: { register: tool => registered.set(tool.name, tool) },
  })
  const scanTool = registered.get(SCAN_TOOL)
  const perspectiveTool = registered.get(PERSPECTIVE_TOOL)
  const requestId = 'ep-r3-web-horizons-critical-host-ma-1'
  let coordinatorConcluded = 0
  const scanOut = await scanTool.execute({
    event: EVENT,
    request_id: requestId,
    public_query: '芯片设备 出口许可 90天',
    scan_only: true,
  }, {
    agent: { id: 'session-event-predict-' + requestId },
    concludeTurn: () => { coordinatorConcluded++ },
  })
  assert.equal(scanOut.scanOnly, true)
  assert.equal(coordinatorConcluded, 1)
  const scanMeta = scanTool.output.presentationMeta({ event: EVENT, request_id: requestId, scan_only: true }, scanOut)
  assert.equal(scanMeta.scanOnly, true)
  assert.ok(scanMeta.scanBrief.includes('产业链') || scanMeta.scanBrief.length > 50)
  const sampleTicker = scanOut.candidates[0].ticker

  // Wrong perspective session cannot spoof another lens
  await assert.rejects(() => perspectiveTool.execute({
    perspective: validLensPayload(requestId, EVENT, 'industry', sampleTicker),
  }, {
    agent: { id: 'session-event-predict-' + requestId + '-lens-politics' },
  }), /绑定对应视角与请求号/)

  // Matching worker reuses Coordinator frozenScan, auto-syncs affectedTickers and concludes cleanly
  // Also strip harmless null/empty optional reasoning fields in conditional mode
  let workerConcluded = 0
  const industryPayload = validLensPayload(requestId, EVENT, 'industry', sampleTicker)
  industryPayload.reasoning.sourceRef = null
  industryPayload.reasoning.quote = ''
  const okReceipt = await perspectiveTool.execute({
    perspective: industryPayload,
    highlights: { keyClaims: ['国产替代需求传导至关键环节'], falsifiers: ['全线扩产推迟'], openQuestions: ['具体受控机台清单'] },
  }, {
    agent: { id: 'session-event-predict-' + requestId + '-lens-industry' },
    concludeTurn: () => { workerConcluded++ },
  })
  assert.equal(okReceipt.ok, true)
  assert.equal(workerConcluded, 1)
  assert.deepEqual(okReceipt.perspective.affectedTickers, [sampleTicker.toUpperCase()])
  const pMeta = perspectiveTool.output.presentationMeta({}, okReceipt)
  assert.equal(pMeta.kind, PERSPECTIVE_META_KIND)
  assert.equal(pMeta.perspective.id, 'industry')

  // Outside-universe ticker is sanitized out and recorded in companyGap; forged sourceRef is rejected
  const outsideSanitized = await perspectiveTool.execute({
    perspective: validLensPayload(requestId, EVENT, 'politics', '999999.INVALID'),
  }, {
    agent: { id: 'session-event-predict-' + requestId + '-lens-politics' },
  })
  assert.deepEqual(outsideSanitized.perspective.affectedTickers, [])
  assert.match(outsideSanitized.perspective.companyGap, /999999\.INVALID 不在本轮公司候选中/)

  const badDoc = validLensPayload(requestId, EVENT, 'politics', sampleTicker)
  badDoc.reasoning.supportMode = 'documented'
  badDoc.reasoning.sourceRef = 'https://example.org/forged-filing.html'
  badDoc.reasoning.quote = '未经扫描确认的伪造引用句'
  await assert.rejects(() => perspectiveTool.execute({ perspective: badDoc }, {
    agent: { id: 'session-event-predict-' + requestId + '-lens-politics' },
  }), /sourceRef 需要精确对应本轮扫描/)

  // Conspiracy submits lowConfidenceHypotheses and keeps affectedTickers empty
  const conspiracyReceipt = await perspectiveTool.execute({
    perspective: validLensPayload(requestId, EVENT, 'conspiracy', sampleTicker),
    lowConfidenceHypotheses: [{
      assumption: '部分厂商已在过渡期内集中提前下单，短期收入确认可能被误读为长期景气反转。',
      why: '90天豁免窗口促使下游集中备货，财报单季增速无法自动外推至中长期持续性。',
      watch: '过渡期结束后的次季新增订单同比环比变化',
      note: '未证实，不进入公司排序',
    }],
  }, {
    agent: { id: 'session-event-predict-' + requestId + '-lens-conspiracy-try2' },
  })
  assert.equal(conspiracyReceipt.ok, true)
  assert.equal(conspiracyReceipt.lowConfidenceHypotheses.length, 1)
  assert.deepEqual(conspiracyReceipt.perspective.affectedTickers, [])
})

test('多智能体 4+1 靶向红蓝对抗：严格并发 <= 3、先产业政治后反方、支持局部重试、主裁决交叉复核并产出正式报告', async t => {
  const registered = new Map()
  const newsUrl = 'https://www.reuters.com/technology/wafer-rules-2026/'
  const web = {
    async search() {
      return { sources: [{ url: newsUrl, title: '晶圆设备出口新规设90天窗口' }] }
    },
    async fetch({ url }) {
      return {
        url,
        statusCode: 200,
        truncated: false,
        body: {
          kind: 'html',
          content: '<html><head><meta property="article:published_time" content="2026-11-18"><meta property="og:title" content="晶圆设备出口新规设90天窗口"></head><body><article><p>新规对海外晶圆设备出口实施许可管理并给出90天窗口期。</p></article></body></html>',
        },
      }
    },
  }
  apply({
    get: name => (name === 'web' ? web : undefined),
    tools: { register: tool => registered.set(tool.name, tool) },
  })
  const scanTool = registered.get(SCAN_TOOL)
  const perspectiveTool = registered.get(PERSPECTIVE_TOOL)
  const resultTool = registered.get(RESULT_TOOL)

  const listeners = new Set()
  let catalog = { phase: 'ready', ids: [] }
  const sessionDrivers = new Map()
  let maxConcurrentWorkers = 0
  let currentConcurrentWorkers = 0
  const launchSequence = []
  const capturedPrompts = new Map()
  const multiAgentSnapshots = []
  const progressMessages = []

  const sessions = {
    list: {
      getSnapshot: () => catalog,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    },
    async create({ sessionId, agentPreset }) {
      assert.equal(agentPreset, 'event-predict-research')
      const entry = {
        removed: false,
        listeners: new Set(),
        events: { entries: [], change: { kind: 'replace', entries: [] } },
        eventListeners: new Set(),
        seq: 0,
        rpcSeq: 0,
      }
      sessionDrivers.set(sessionId, entry)
      catalog = { phase: 'ready', ids: [...catalog.ids, sessionId] }
      for (const fn of listeners) fn()
      return sessionId
    },
    retain(sessionId) {
      const driver = sessionDrivers.get(sessionId)
      const session = {
        getSnapshot: () => ({ removed: driver.removed }),
        subscribe(fn) { driver.listeners.add(fn); return () => driver.listeners.delete(fn) },
        beginSubmission(input) {
          return { requestId: 'rpc-' + (++driver.rpcSeq), text: input.text, abandon() {} }
        },
        async prompt(content, mode, signal, rpcId) {
          assert.equal(mode, 'queue')
          const promptText = content[0].text
          const m = /-lens-([a-z]+)(?:-try(\d+))?$/.exec(sessionId)
          if (m) {
            const lensId = m[1]
            const attempt = Number(m[2] || 1)
            launchSequence.push(lensId + (attempt > 1 ? '-try' + attempt : ''))
            capturedPrompts.set(lensId + '-try' + attempt, promptText)
            currentConcurrentWorkers++
            maxConcurrentWorkers = Math.max(maxConcurrentWorkers, currentConcurrentWorkers)
          } else {
            capturedPrompts.set(promptText.includes('阶段 1/3') ? 'scan' : 'synthesis', promptText)
          }
          queueMicrotask(() => handleSessionTurn(sessionId, promptText, rpcId))
          return { ok: true, value: { accepted: true } }
        },
      }
      const eventSource = {
        getSnapshot: () => driver.events,
        subscribe(fn) { driver.eventListeners.add(fn); return () => driver.eventListeners.delete(fn) },
      }
      return {
        ready: Promise.resolve({ sessionId, session, eventSource }),
        release() {
          if (/-lens-/.test(sessionId)) currentConcurrentWorkers = Math.max(0, currentConcurrentWorkers - 1)
        },
      }
    },
  }

  function emit(sessionId, type, data) {
    const driver = sessionDrivers.get(sessionId)
    const entry = { type: 'event', event: { seq: ++driver.seq, time: Date.now(), type, data } }
    driver.events = { entries: [...driver.events.entries, entry], change: { kind: 'append', entries: [entry] } }
    for (const fn of driver.eventListeners) fn()
  }

  let savedScanOut = null
  const pendingWorkers = new Map()
  const settledWorkers = new Set()

  async function settleWorker(sessionId, lensId, promptText) {
    const reqId = controller.getSnapshot().requestId
    const ticker = savedScanOut.candidates[0].ticker
    const payload = validLensPayload(reqId, EVENT, lensId, ticker)
    const args = {
      perspective: payload,
      ...(lensId === 'conspiracy' ? {
        lowConfidenceHypotheses: [{
          assumption: '过渡期集中提前锁单造成短期盈利失真。',
          why: '提前采购只是将原定季度需求前移，并不等于年度总需求扩大。',
          watch: '过渡期结束次月新增订单环比变动',
          note: '未证实，不进入公司排序',
        }],
      } : {}),
      highlights: {
        ...(lensId === 'industry' ? { headline: '产业链正分化为海外受阻链与本土高壁垒替代赢家' } : {}),
        keyClaims: [lensId + ' 的核心推演判断'],
        falsifiers: [lensId + ' 的推翻条件'],
        openQuestions: [lensId + ' 的待查披露'],
      },
    }
    const callId = 'call-' + lensId
    if (lensId === 'adversarial') {
      emit(sessionId, 'tool/call', { callId: 'call-adv-bad', name: PERSPECTIVE_TOOL, arguments: JSON.stringify(args), turn: 1 })
      emit(sessionId, 'tool/result', {
        message: {
          source: { callId: 'call-adv-bad' },
          isError: true,
          content: [{ type: 'text', text: '独立视角校验失败：反方证伪视角（adversarial） 请填写 reasoning 的 supportMode、具体依据 basis 和 countercase；documented 还须有 sourceRef 与 quote；除弃判外均须有 mechanism' }],
        },
      })
    }
    emit(sessionId, 'tool/call', { callId, name: PERSPECTIVE_TOOL, arguments: JSON.stringify(args), turn: 1 })
    const receipt = await perspectiveTool.execute(args, { agent: { id: sessionId } })
    const meta = perspectiveTool.output.presentationMeta(args, receipt)
    emit(sessionId, 'tool/result', { message: { source: { callId }, isError: false, content: [] }, meta })
    settledWorkers.add(lensId)
  }

  async function handleSessionTurn(sessionId, promptText, rpcId) {
    const reqId = controller.getSnapshot().requestId
    if (!/-lens-/.test(sessionId)) {
      if (promptText.includes('阶段 1/3')) {
        emit(sessionId, 'turn/start', { turn: 1 })
        emit(sessionId, 'user/message', { turn: 1, source: { rpcId } })
        const scanArgs = { event: EVENT, request_id: reqId, public_query: '芯片设备 出口许可', scan_only: true }
        emit(sessionId, 'tool/call', { callId: 'c-scan', name: SCAN_TOOL, arguments: JSON.stringify(scanArgs), turn: 1 })
        savedScanOut = await scanTool.execute(scanArgs, { agent: { id: sessionId } })
        const meta = scanTool.output.presentationMeta(scanArgs, savedScanOut)
        const rendered = scanTool.output.render(scanArgs, savedScanOut)
        emit(sessionId, 'tool/result', { message: { source: { callId: 'c-scan' }, isError: false, content: rendered }, meta })
        emit(sessionId, 'turn/end', { turn: 1 })
      } else if (!promptText.includes('上一次提交草稿失败原因')) {
        // Synthesis stage attempt 1: simulate invalid draft + turn/end triggering automatic Stage 3 retry
        emit(sessionId, 'turn/start', { turn: 2 })
        emit(sessionId, 'user/message', { turn: 2, source: { rpcId } })
        emit(sessionId, 'tool/call', { callId: 'c-draft-bad', name: RESULT_TOOL, arguments: JSON.stringify({ result: { request_id: reqId, event: EVENT } }), turn: 2 })
        emit(sessionId, 'tool/result', {
          message: { source: { callId: 'c-draft-bad' }, isError: true, content: [{ type: 'text', text: '结果校验失败：summary 不合法' }] },
        })
        emit(sessionId, 'turn/end', { turn: 2 })
      } else {
        // Synthesis stage attempt 2 (Turn 3 on coordinator): ep-r4 draft -> reviewTicket -> logicReview -> final
        // Still omit perspectives & lowConfidence so Host auto-merges frozen Stage 2 deliverables!
        assert.ok(promptText.includes('上一次提交草稿失败原因'))
        emit(sessionId, 'turn/start', { turn: 3 })
        emit(sessionId, 'user/message', { turn: 3, source: { rpcId } })
        const doc = savedScanOut.publicResearch.documents[0]
        const leadStock = savedScanOut.candidates.find(c => c.source?.locator?.includes('晶圆')) || savedScanOut.candidates[0]
        const finalReport = {
          request_id: reqId,
          event: EVENT,
          summary: {
            overall: '海外晶圆设备出口许可收紧短期形成90天抢装窗口，中长期加速成熟与核心制程自主可控；具备不可替代蚀刻/薄膜壁垒与强定价权的龙头公司有望在替代验证中受益。',
            horizonDays: 90,
            confidence: 'low',
            confidenceRationale: '公开报道S1确认90天许可过渡期方向，但单家公司受控机型与客户合同敞口仍属条件观察，评定为低置信。',
          },
          premiseAudit: [{
            target: 'adversarial',
            verdict: 'corrected',
            agentClaim: '海外少数核心单机受限必然锁死下游全线扩产验收。',
            ruling: '反方将关键瓶颈极端化：成熟节点扩产已具备多环节国产并机方案，局部卡点更多分化出高端国产机台的加速替代溢价。',
            continuation: '顺着自主可控主线继续下钻：重点筛选高壁垒、低可替代性且具定价权的核心工艺设备龙头，而非泛概念配套商。',
          }],
          bullish: [{
            ticker: leadStock.ticker,
            name: leadStock.name || '样本设备龙头',
            market: leadStock.market || 'CN',
            direction: 'bull',
            score: 76,
            confidence: 'low',
            mechanism: '如果下游在90天豁免窗口加快国产验证，公司高壁垒工艺与晶圆产线协同有望提升认证份额。',
            moat: '核心腔体与高选择比工艺壁垒高、客户端切换验证周期长，具备稀缺可替代性与议价能力。',
            priceRange: '情景测算（不构成目标价）：若国产替代订单带来 +15%~+25% 盈利上修，叠加自主可控估值中枢抬升，对应未来3–6个月潜在波动区间约 +15%~+30%。',
            watch: '新增在手订单环比、发出商品周转及客户端终验收机台数量',
            perspectives: ['industry', 'politics', 'history'],
            evidence: [{
              source: leadStock.source.document,
              date: leadStock.source.publishedAt,
              url: leadStock.source.url,
              locator: '第 ' + leadStock.source.page + ' 页',
              scope: 'exposure',
              detail: leadStock.source.locator,
            }],
          }],
          bearish: [],
          falsifiers: ['主要晶圆厂公布完整资本开支计划未受出口许可限制影响且维持原定验收期。'],
          openQuestions: ['90天豁免窗口是否覆盖公司主力机型及已签约在手订单？'],
          dataGaps: ['尚未取得单家公司对受控设备型号及受阻客户合同的专项披露。'],
          disclaimers: ['本报告仅作多视角推演，不构成投资建议。'],
          verificationPlan: {
            question: '公司主力在手设备机型是否落入本次许可收紧清单，90天窗口后能否如期验收确认收入？',
            source: '主管部门正式规则附录与公司临时公告或定期报告订单分部明细。',
            timing: '正式规则附录发布日及90天窗口届满后的下一份定期报告披露日。',
            overturn: '若公司公告主力机台已获长期豁免且客户整线扩产按期验收，应撤回需求延后担忧。',
          },
          factChecks: [{
            claim: '新规对海外晶圆设备出口实施许可管理并给出90天窗口期。',
            status: 'reported',
            citations: [{ sourceId: doc.id, quote: '新规对海外晶圆设备出口实施许可管理并给出90天窗口期' }],
          }],
        }
        emit(sessionId, 'tool/call', { callId: 'c-draft', name: RESULT_TOOL, arguments: JSON.stringify({ result: finalReport }), turn: 3 })
        const reviewReceipt = await resultTool.execute({ result: finalReport }, { agent: { id: sessionId }, callId: 'c-draft' })
        assert.equal(reviewReceipt.stage, 'review')
        const reviewMeta = resultTool.output.presentationMeta({ result: finalReport }, reviewReceipt)
        emit(sessionId, 'tool/result', { message: { source: { callId: 'c-draft' }, isError: false, content: [] }, meta: reviewMeta })

        const reviewedSubmission = {
          request_id: reqId,
          event: EVENT,
          logicReview: {
            ticket: reviewReceipt.reviewTicket,
            netDirection: 'conditional',
            exposureAnchor: '晶圆',
            upside: '若下游晶圆厂在90天过渡期内加快本土机台并机验证并签署批量订单，公司订单与验收量有望增长。',
            downside: '若下游整线关键进口机台受阻导致产线整体推迟验收，公司短期收入确认也将同步延后。',
            netTest: '对比90天过渡期前后公司新签合同负债、发出商品周转及同业晶圆厂招标验收节奏。',
            recoveryBasis: 'unknown',
            recoveryTest: '跟踪规则附录生效后下一份季报的发出商品结转与客户端终验收进度。',
            carryover: '过渡期内的备货发运需待客户终验收后方确认收入，期满后仍取决于产线整线通线进度。',
            samePremiseFalsifier: '在90天许可收紧前提不变时，若主要晶圆厂下修扩产预算且公司新增订单环比下滑，则替代利好推断不成立。',
          },
        }
        emit(sessionId, 'tool/call', { callId: 'c-final', name: RESULT_TOOL, arguments: JSON.stringify({ result: reviewedSubmission }), turn: 3 })
        const finalReceipt = await resultTool.execute({ result: reviewedSubmission }, { agent: { id: sessionId }, callId: 'c-final' })
        const finalMeta = resultTool.output.presentationMeta({ result: reviewedSubmission }, finalReceipt)
        emit(sessionId, 'tool/result', { message: { source: { callId: 'c-final' }, isError: false, content: [] }, meta: finalMeta })
        emit(sessionId, 'turn/end', { turn: 3 })
      }
      return
    }

    const match = /-lens-([a-z]+)(?:-try(\d+))?$/.exec(sessionId)
    const lensId = match[1]
    const attempt = Number(match[2] || 1)
    emit(sessionId, 'turn/start', { turn: 1 })
    emit(sessionId, 'user/message', { turn: 1, source: { rpcId } })

    // Test auto-retry: history attempt 1 ends turn prematurely without submitting perspective
    if (lensId === 'history' && attempt === 1) {
      emit(sessionId, 'turn/end', { turn: 1 })
      return
    }
    pendingWorkers.set(lensId, async () => {
      await settleWorker(sessionId, lensId, promptText)
      emit(sessionId, 'turn/end', { turn: 1 })
    })
  }

  const controller = createPredictionSession(sessions)
  t.after(() => controller.dispose())
  controller.subscribe(() => {
    const snap = controller.getSnapshot()
    if (snap.progress) progressMessages.push(snap.progress)
    if (snap.multiAgent) multiAgentSnapshots.push(structuredClone(snap.multiAgent))
  })

  const accepted = await controller.send(EVENT, { verifyPublic: true, multiAgent: true })
  assert.equal(accepted, true)

  // Flush microtasks so Stage 1 scan completes and pauses at intent confirmation (F0.1), then confirm to launch Stage 2
  for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r, 0))
  assert.equal(controller.getSnapshot().phase, 'confirming')
  assert.equal(controller.confirmScan(), true)
  for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0))
  // First wave launches at most 3 concurrent agents (industry, politics, history); adversarial MUST stay blocked
  assert.ok(maxConcurrentWorkers <= 3, '并发超限：' + maxConcurrentWorkers)
  assert.deepEqual(launchSequence.slice(0, 3), ['industry', 'politics', 'history'])
  assert.ok(!capturedPrompts.has('conspiracy-try1'))
  assert.ok(!capturedPrompts.has('adversarial-try1'))

  // history-try1 failed turn/end -> triggers history-try2 automatically
  for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r, 0))
  assert.ok(launchSequence.includes('history-try2'))

  // Settle politics + history-try2; industry is STILL pending so conspiracy starts while adversarial stays blocked!
  await pendingWorkers.get('politics')()
  await pendingWorkers.get('history')()
  for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0))
  assert.ok(capturedPrompts.has('conspiracy-try1'))
  assert.ok(!capturedPrompts.has('adversarial-try1'), 'industry 尚未完成前不得解锁反方 Agent')
  assert.ok(maxConcurrentWorkers <= 3)

  // Now complete industry -> adversarial unlocks IMMEDIATELY with industry & politics arguments injected!
  await pendingWorkers.get('industry')()
  await pendingWorkers.get('conspiracy')()
  for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0))
  assert.ok(capturedPrompts.has('adversarial-try1'), 'industry 与 politics 完成后应解锁反方 Agent')
  const advPrompt = capturedPrompts.get('adversarial-try1')
  assert.ok(advPrompt.includes('红蓝对抗靶向攻击目标'))
  assert.ok(advPrompt.includes('产业链视角（Industry Agent）'))
  assert.ok(advPrompt.includes('政治与监管视角（Politics Agent）'))
  assert.ok(advPrompt.includes(savedScanOut.candidates[0].ticker))

  await pendingWorkers.get('adversarial')()
  for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0))

  const snap = controller.getSnapshot()
  assert.equal(snap.phase, 'success', snap.error || '')
  assert.equal(snap.result.pipelineMode, 'multi-agent-4+1')
  assert.equal(snap.result.reasoningProtocol, 'ep-r4')
  assert.equal(snap.result.perspectives.length, 5)
  assert.equal(snap.result.premiseAudit?.length, 1)
  assert.equal(snap.result.premiseAudit[0].verdict, 'corrected')
  assert.ok(snap.result.bullish[0].moat.includes('议价能力'))
  assert.ok(snap.result.bullish[0].priceRange.includes('+15%~+30%'))
  assert.equal(snap.multiAgent.agents.synthesizer.status, 'done')
  assert.ok(maxConcurrentWorkers <= 3 && maxConcurrentWorkers >= 2)
  assert.ok(multiAgentSnapshots.some(state => state.agents.adversarial.status === 'blocked'))
  assert.ok(multiAgentSnapshots.some(state => state.stage === 'adversarial'))

  // Verify live panel renders the 4+1 matrix and ResultView renders the badge, premiseAudit, moat & priceRange
  const { EventPredictPanel } = createPanel({
    createElement,
    useState: v => [typeof v === 'function' ? v() : v, () => {}],
    useEffect() {},
    useRef: v => ({ current: v }),
  })
  const runningHtml = EventPredictPanel({
    session: {
      getSnapshot: () => ({ available: true, phase: 'running', progress: '进度', multiAgent: multiAgentSnapshots.find(s => s.stage === 'adversarial') }),
      subscribe: () => () => {},
      send() {}, cancel() {}, reset() {},
    },
  })
  const board = findNodes(runningHtml, n => n.props?.['data-multi-agent'] !== undefined)
  assert.equal(board.length, 1)
  assert.ok(textContent(board[0]).includes('4+1 靶向红蓝对抗'))
  assert.ok(textContent(board[0]).includes('最多 3 个并发队列'))
  assert.equal(findNodes(board[0], n => n.props?.['data-agent-id']).length, 7)

  // Verify live progress messages NEVER expose internal field names during self-correction,
  // and completed perspectives render human-readable early conclusions in live takeaways
  assert.ok(progressMessages.length > 0)
  for (const msg of progressMessages) {
    assert.doesNotMatch(msg, /supportMode|sourceRef|countercase|\bmechanism\b|未通过校验/)
  }
  assert.ok(multiAgentSnapshots.some(state => state.agents.adversarial.status === 'polishing'))
  const takeawaysSection = findNodes(runningHtml, n => n.props?.['data-live-takeaways'] !== undefined)
  assert.equal(takeawaysSection.length, 1)
  assert.ok(textContent(takeawaysSection[0]).includes('阶段性初步发现'))
  assert.ok(textContent(takeawaysSection[0]).includes('产业链与盈利分析'))
  assert.ok(textContent(takeawaysSection[0]).includes('产业链正分化为海外受阻链与本土高壁垒替代赢家'))
  assert.ok(textContent(takeawaysSection[0]).includes(
    savedScanOut.candidates[0].name + ' ' + savedScanOut.candidates[0].ticker.replace(/\.(?:SH|SZ|BJ)$/i, '')
  ))

  let forwardedThesis = null
  const ResultView = createResultView({ createElement })
  const finalTree = ResultView({
    result: { ...snap.result, userThesis: '顺延推演国产替代上游稀缺材料龙头估值弹性。' },
    premiseDraft: '认为本土自主可控加速且高纯靶材最难被替代',
    onContinueWithThesis: text => { forwardedThesis = text },
  })
  const badge = findNodes(finalTree, n => n.props?.['data-pipeline-mode'] === 'multi-agent-4+1')
  assert.equal(badge.length, 1)
  assert.ok(textContent(finalTree).includes('深度因果推演与前提纠偏'))
  assert.equal(findNodes(finalTree, n => n.props?.['data-user-thesis'] !== undefined).length, 1)
  assert.equal(findNodes(finalTree, n => n.props?.['data-premise-audit'] !== undefined).length, 1)
  assert.ok(textContent(finalTree).includes('壁垒与定价权'))
  assert.ok(textContent(finalTree).includes('股价情景空间'))
  assert.ok(textContent(finalTree).includes('+15%~+30%'))
  const continueBtn = findNodes(finalTree, n => n.props?.['data-action'] === 'continue-with-thesis')[0]
  assert.ok(continueBtn)
  continueBtn.props.onClick()
  assert.equal(forwardedThesis, '认为本土自主可控加速且高纯靶材最难被替代')
})

test('多智能体并发途中取消会终止未启动队列并释放所有会话订阅与定时器', async () => {
  const created = []
  let activeRetains = 0
  const timers = new Set()
  const sessions = {
    list: { getSnapshot: () => ({ phase: 'ready', ids: created }), subscribe: () => () => {} },
    async create({ sessionId }) { created.push(sessionId); return sessionId },
    retain(sessionId) {
      activeRetains++
      const driver = { listeners: new Set() }
      const session = {
        getSnapshot: () => ({ removed: false }),
        subscribe(fn) { driver.listeners.add(fn); return () => driver.listeners.delete(fn) },
        beginSubmission: () => ({ requestId: 'r-1', abandon() {} }),
        async prompt() { return { ok: true, value: { accepted: true } } },
      }
      const eventSource = { getSnapshot: () => ({ entries: [] }), subscribe: () => () => {} }
      return {
        ready: Promise.resolve({ sessionId, session, eventSource }),
        release() { activeRetains-- },
      }
    },
  }
  const controller = createPredictionSession(sessions, {
    setTimer(fn) { timers.add(fn); return fn },
    clearTimer(fn) { timers.delete(fn) },
  })
  void controller.send('假设晶圆厂扩产提前。', { verifyPublic: true, multiAgent: true })
  await new Promise(r => setTimeout(r, 0))
  assert.equal(controller.cancel(), true)
  await new Promise(r => setTimeout(r, 0))
  assert.equal(controller.getSnapshot().phase, 'canceled')
  assert.equal(activeRetains, 0, '取消后必须释放全部 retain')
  assert.equal(timers.size, 0, '取消后必须清除定时器')
})

test('ep-r4 深度推演支持扩展产业链标的、主策略师纠正视角结论，以及交互式用户判断分支回传', async () => {
  const registered = new Map()
  const deepEvent = '2026年11月，美国加大对华AI算力芯片限制并限制关键人物相关海外供货弹性，分析对国产华为昇腾AI算力产业链及可替代性较低的细分配套环节未来三个月的影响。'
  const newsUrl = 'https://www.reuters.com/technology/ascend-chain-2026/'
  const web = {
    async search() { return { sources: [{ url: newsUrl, title: '海外AI算力供应收紧催化昇腾产业链本土替代' }] } },
    async fetch({ url }) {
      return {
        url, statusCode: 200, truncated: false,
        body: {
          kind: 'html',
          content: '<html><head><meta property="article:published_time" content="2026-11-20"><meta property="og:title" content="海外AI算力供应收紧"></head><body><article><p>受外部先进算力芯片出口管制收紧影响，国内智算中心加快评估华为昇腾算力方案。</p></article></body></html>',
        },
      }
    },
  }
  apply({
    get: name => (name === 'web' ? web : undefined),
    tools: { register: tool => registered.set(tool.name, tool) },
  })
  const scanTool = registered.get(SCAN_TOOL)
  const perspectiveTool = registered.get(PERSPECTIVE_TOOL)
  const resultTool = registered.get(RESULT_TOOL)

  const requestId = 'ep-r4-web-horizons-critical-host-deep-1'
  const coordId = 'session-event-predict-' + requestId
  const scanOut = await scanTool.execute({
    event: deepEvent, request_id: requestId, public_query: 'AI算力 昇腾 自主可控', scan_only: true,
  }, { agent: { id: coordId } })
  assert.equal(scanOut.scanOnly, true)
  const renderedScan = scanTool.output.render({ event: deepEvent, request_id: requestId, scan_only: true }, scanOut)
  assert.ok(renderedScan[0].text.includes('扩展产业链覆盖标的'))

  // Pick companies from full chain universe that Stage 2 specialists did NOT analyze (proving Stage 3 deep drilldown works without '不得借用')
  const leadCandidate = scanOut.candidates[0]
  const candidateTickers = new Set(scanOut.candidates.map(c => c.ticker))
  const extraCompany = scanOut.companies.find(c => !candidateTickers.has(c.ticker)) || scanOut.candidates[1] || leadCandidate
  const bearCompany = scanOut.companies.find(c => c.ticker !== extraCompany.ticker && c.ticker !== leadCandidate.ticker) || leadCandidate

  const deepQuote = '美国加大对华AI算力芯片限制并限制关键人物相关海外供货弹性'
  // Verify ep-r4 normalizes direction synonyms ('bullish'/'bearish') & keeps confidenceIndex 55 without citations,
  // and fails cleanly instead of silently wiping malformed companyImpacts
  const malformedPayload = validLensPayload(requestId, deepEvent, 'industry', leadCandidate.ticker)
  malformedPayload.critique.quote = deepQuote
  malformedPayload.companyImpacts = [{ ticker: leadCandidate.ticker, shortTerm: { direction: 'invalid-dir', why: 'x' }, longTerm: { direction: 'invalid-dir', why: 'y' } }]
  await assert.rejects(() => perspectiveTool.execute({ perspective: malformedPayload }, {
    agent: { id: coordId + '-lens-industry' },
  }), /companyImpacts 格式未能解析/)

  for (const id of PERSPECTIVE_IDS) {
    // Deliberately make Stage 2 ONLY cover leadCandidate.ticker so Stage 3's extraCompany tests cross-stage mining!
    const payload = validLensPayload(requestId, deepEvent, id, leadCandidate.ticker)
    payload.critique.quote = deepQuote
    if (id === 'industry') {
      payload.narrative = '【独特结论】本土算力瓶颈环节将直接受益于客户转单。\n【传导·四步】第1步：海外算力卡受限倒逼客户切换国产方案。第2步：总需求向昇腾核心链条集中。第3步：认证壁垒高且可替代性低的龙头具备强定价权。第4步：订单放量带来盈利与估值重估。\n【反向观察与分界】若海外放开管制或客户放缓招标则判断失效。'
      payload.companyImpacts[0].shortTerm.direction = 'bullish'
      payload.companyImpacts[0].shortTerm.confidenceIndex = 55
      payload.companyImpacts[0].shortTerm.why = '1）壁垒高：核心封装材料认证周期长、难被替代；2）弹性大：若出货翻倍将明显抬升分部毛利率；3）空间测算：情景对应未来一季估值上修+15%~+25%。'
      payload.companyImpacts[0].longTerm.direction = 'bullish'
      payload.companyImpacts[0].longTerm.confidenceIndex = 62
    }
    const receipt = await perspectiveTool.execute({
      perspective: payload,
      ...(id === 'conspiracy' ? {
        lowConfidenceHypotheses: [{
          assumption: '部分二线机柜配套或被过度贴标炒作但实际毛利率受集采压价压缩。',
          why: '缺乏核心壁垒的低替代门槛环节在集采中难享估值溢价。',
          watch: '单一客户季度毛利率及中标单价披露',
          note: '未证实，不进入公司排序',
        }],
      } : {}),
      highlights: {
        headline: id + ' 一句话核心结论：高壁垒核心环节具备持续溢价能力',
        keyClaims: [id + ' 核心推演要点'],
      },
    }, { agent: { id: coordId + '-lens-' + id } })
    assert.equal(receipt.ok, true)
    assert.ok(receipt.highlights?.headline?.includes('一句话核心结论'))
    if (id === 'industry') {
      assert.equal(receipt.perspective.companyImpacts.length, 1)
      assert.equal(receipt.perspective.companyImpacts[0].shortTerm.direction, 'bull')
      assert.equal(receipt.perspective.companyImpacts[0].shortTerm.confidenceIndex, 55)
      assert.equal(receipt.perspective.companyImpacts[0].longTerm.confidenceIndex, 62)
    }
  }

  // Stage 3 overrides an oversimplified industry premise + mines extraCompany & bearCompany NOT in Stage 2!
  const overriddenIndustry = validLensPayload(requestId, deepEvent, 'industry', leadCandidate.ticker)
  overriddenIndustry.critique.quote = deepQuote
  overriddenIndustry.narrative = '总策略师修正后的产业链推演：顺着国产昇腾替代加速向下游穿透，真正受益并具备盈利上修弹性的并非低门槛同质化组装，而是光通信高速互联/特种散热/高密度载板等可替代性最低、具提价权的卡位环节。'
  const ascendCandidates = scanOut.candidates.filter(c => c.source?.locator?.includes('昇腾'))
  const bullCandidate = ascendCandidates[0] || leadCandidate
  const bearCandidate = ascendCandidates[1] || scanOut.candidates.find(c => c.ticker !== bullCandidate.ticker) || leadCandidate
  const makeCandidateEvidence = cand => cand.source ? [{
    source: cand.source.document,
    date: cand.source.publishedAt,
    url: cand.source.url,
    locator: cand.source.page ? '第 ' + cand.source.page + ' 页' : cand.source.section || '正文',
    scope: 'exposure',
    detail: cand.source.locator,
  }] : []
  const deepSubmission = {
    request_id: requestId,
    event: deepEvent,
    userThesis: '外部芯片限制升级后容易被替代的供应链承压，而昇腾链里低可替代性与强定价权环节盈利及估值弹性最大。',
    premiseAudit: [{
      target: 'user',
      verdict: 'adopted',
      agentClaim: '易被替代的供应链长期承压，昇腾链中低可替代性与强定价权公司将受益并带来估值重估。',
      ruling: '该前提与半导体自主可控二阶传导一致，予以采信；进一步剔除低壁垒纯题材跟涨标的，防止伪替代逻辑混淆。',
      continuation: '沿昇腾链向下游液冷、高速光互联、核心基板与测试接口下钻，将不在24家展示候选内的扩展标的放入情景推演区跟踪。',
    }],
    perspectiveOverrides: [overriddenIndustry],
    summary: {
      overall: '海外算力管制倒逼国内AI基础设施向昇腾生态迁移；顺着产业链向下传导，易被替代的纯外协加工环节承压，而昇腾链内可替代性低、议价权强的核心组件与封装配套企业具备订单与盈利改善空间。',
      horizonDays: 90,
      confidence: 'low',
      confidenceRationale: '多步因果链条与昇腾配套壁垒格局清晰，但单家公司客户排他份额仍属条件推演，评定为低置信。',
    },
    bullish: [{
      ticker: bullCandidate.ticker,
      name: bullCandidate.name,
      market: bullCandidate.market,
      direction: 'bull',
      score: 74,
      confidence: 'low',
      mechanism: '如果昇腾算力招标加快放量，公司核心高壁垒配套环节有望提升认证份额与高毛利产品占比。',
      moat: '具备核心认证壁垒与低可替代性，国内仅极少数供应商达标，具备较强单价与毛利率防守能力。',
      watch: '昇腾整机厂招标份额、相关产品分部毛利率及季度发出商品变化',
      perspectives: ['industry', 'politics'],
      evidence: makeCandidateEvidence(bullCandidate),
    }],
    bearish: bearCandidate.ticker !== bullCandidate.ticker ? [{
      ticker: bearCandidate.ticker,
      name: bearCandidate.name,
      market: bearCandidate.market,
      direction: 'bear',
      score: -48,
      confidence: 'low',
      mechanism: '若海外配套路径收紧且下游集采压价，通用整机组装与低壁垒配套环节毛利率面临承压风险。',
      moat: '技术壁垒与切换成本偏低、缺乏统一定价掌控力，面临下游集采压价与份额流失。',
      watch: '下游国产主线替代后的季度排产份额变化',
      evidence: makeCandidateEvidence(bearCandidate),
    }] : [],
    scenarioCandidates: [{
      ticker: extraCompany.ticker,
      name: extraCompany.name,
      market: extraCompany.market,
      direction: 'bull',
      mechanism: '全链扩展推演：若下游液冷与高速互联同步扩容，该扩展环节可能间接受益，待后续披露核实敞口。',
      shockType: 'S',
      regimeNote: '久期成长链面临综合流动性逆风，暂列情景推演区跟踪订单兑现。',
      watch: '下一期定期报告AI算力相关业务收入占比披露',
      perspectives: ['industry'],
    }],
    falsifiers: ['海外放开高端AI训练与推理芯片对华供货许可，或昇腾新一代产能良率低于预期导致整机交付停滞。'],
    openQuestions: ['核心卡位环节下一季度在昇腾供应链的实际单机价值量与独供份额是否上调？'],
    dataGaps: ['公开财报尚未拆分单个大客户的季度排他供货份额与毛利率明细。'],
    disclaimers: ['本推演包含条件观察与情景推演初稿，仅供参考，不构成投资建议。'],
    verificationPlan: {
      question: '昇腾新一代节点扩产是否按期放量且核心卡位供应商保持高毛利独供份额？',
      source: '供应链招标中标公告及公司定期报告分部毛利率数据。',
      timing: '下一季度招标落地及半年报/季报披露期。',
      overturn: '若竞争对手快速通过认证压低单价导致毛利率显著下滑，则推翻强定价权盈利弹性判断。',
    },
    factChecks: [{
      claim: '受外部先进算力芯片出口管制收紧影响，国内智算中心加快评估华为昇腾算力方案。',
      status: 'reported',
      citations: [{ sourceId: scanOut.publicResearch.documents[0].id, quote: '受外部先进算力芯片出口管制收紧影响，国内智算中心加快评估华为昇腾算力方案' }],
    }],
  }
  const reviewOut = await resultTool.execute({ result: deepSubmission }, { agent: { id: coordId }, callId: 'c-deep-draft' })
  assert.equal(reviewOut.stage, 'review')
  assert.equal(reviewOut.reasoningProtocol, 'ep-r4')
  assert.ok(reviewOut.reviewTicket)

  const deepReviewed = {
    request_id: requestId,
    event: deepEvent,
    logicReview: {
      ticket: reviewOut.reviewTicket,
      netDirection: 'conditional',
      companyExposures: [
        { ticker: bullCandidate.ticker, exposureAnchor: '昇腾' },
        ...(bearCandidate.ticker !== bullCandidate.ticker ? [{ ticker: bearCandidate.ticker, exposureAnchor: '昇腾' }] : []),
      ],
      upside: '若国内智算中心加快昇腾整机招标且核心高壁垒配套率先通过批量验收，核心配套订单与毛利有望提升。',
      downside: '若下游整机交付延迟或通用配套环节遭遇集采压价，短期收入确认与毛利率可能不及预期。',
      netTest: '对比下一季度智算中心昇腾招标规模、公司合同负债及分部毛利率环比变动。',
      recoveryBasis: 'unknown',
      recoveryTest: '跟踪下一份定期报告算力相关订单结转与发出商品周转情况。',
      carryover: '季度内新签订单需经交付与终验收后确认收入，未验收部分延续至后续季度观察。',
      samePremiseFalsifier: '在海外芯片限制前提不变时，若昇腾招标放缓且公司相关分部订单环比下降，则正向条件推论失效。',
    },
  }
  const finalOut = await resultTool.execute({ result: deepReviewed }, { agent: { id: coordId }, callId: 'c-deep-final' })

  assert.equal(finalOut.ok, true)
  assert.equal(finalOut.stage, 'final')
  assert.equal(finalOut.reasoningProtocol, 'ep-r4')
  const finalMeta = resultTool.output.presentationMeta({ result: deepReviewed }, finalOut)
  assert.equal(finalMeta.bullish[0].ticker, bullCandidate.ticker)
  assert.equal(finalMeta.scenarioCandidates[0].ticker, extraCompany.ticker)
  if (finalMeta.bearish.length) {
    assert.equal(finalMeta.bearish[0].ticker, bearCandidate.ticker)
    assert.deepEqual(finalMeta.bearish[0].perspectives, ['industry'])
  }
  assert.ok(finalMeta.perspectives.find(p => p.id === 'industry').narrative.includes('总策略师修正'))
  assert.equal(finalMeta.premiseAudit[0].verdict, 'adopted')

  // Verify panel submit forwarding userThesis into session.send
  let sentCall = null
  const stateValues = []
  let hookIdx = 0
  const renderPanel = () => {
    hookIdx = 0
    const { EventPredictPanel } = createPanel({
      createElement,
      useState(init) {
        const idx = hookIdx++
        if (!(idx in stateValues)) stateValues[idx] = typeof init === 'function' ? init() : init
        return [stateValues[idx], next => { stateValues[idx] = typeof next === 'function' ? next(stateValues[idx]) : next }]
      },
      useEffect() {},
      useRef: v => ({ current: v }),
    })
    return EventPredictPanel({
      session: {
        getSnapshot: () => ({ available: true, phase: 'success', result: finalMeta }),
        subscribe: () => () => {},
        send(eventText, options) { sentCall = { eventText, options }; return Promise.resolve(true) },
        cancel() {}, reset() {},
      },
    })
  }
  const expandResultView = tree => {
    const rvNode = findNodes(tree, n => typeof n.type === 'function' && n.props?.onContinueWithThesis)[0]
    assert.ok(rvNode)
    return rvNode.type(rvNode.props)
  }
  // Step A: On home view after ep-r4 completes, show ONE compact card & keep main input open (NO inline full ResultView wall!)
  const homeTree = renderPanel()
  assert.equal(findNodes(homeTree, n => n.props?.['data-live-result-card'] !== undefined).length, 1)
  assert.equal(findNodes(homeTree, n => typeof n.type === 'function' && n.props?.onContinueWithThesis).length, 0)
  assert.ok(findNodes(homeTree, n => n.props?.id === 'event-predict-input').length === 1)
  const openDetailBtn = findNodes(homeTree, n => n.props?.['data-action'] === 'open-live-detail')[0]
  assert.ok(openDetailBtn)
  openDetailBtn.props.onClick()

  // Step B: Inside detail page, full ResultView is rendered with close-live-detail back button & override works!
  const detailTree = renderPanel()
  const closeDetailBtn = findNodes(detailTree, n => n.props?.['data-action'] === 'close-live-detail')[0]
  assert.ok(closeDetailBtn)
  assert.equal(findNodes(detailTree, n => n.props?.['data-history'] !== undefined).length, 0)
  const rv1 = expandResultView(detailTree)
  // Verify structured narrative blocks, step bullets, and bulleted company why render cleanly
  const structuredNarratives = findNodes(rv1, n => n.props?.['data-structured-narrative'] !== undefined)
  assert.equal(structuredNarratives.length, 0) // overriddenIndustry replaced narrative in this test, verify direct ResultView on raw structured text
  const structuredPreview = createResultView({ createElement })({
    result: {
      ...finalMeta,
      perspectives: finalMeta.perspectives.map(p => p.id === 'adversarial' ? {
        ...p,
        narrative: '【独特结论】核心结论在此。\n【传导·四步】第1步：上游收缩。第2步：定价权集中到高壁垒环节。\n【反向观察与分界】若招标停滞则证伪。',
        critique: {
          ...p.critique,
          ifConfirmed: '1）验证：核心厂商公告排产上调；2）订单：新签大单同比加速',
          ifRefuted: '如果下游削减资本开支；且海外许可突然全面放开',
        },
      } : p),
    },
  })
  assert.equal(findNodes(structuredPreview, n => n.props?.['data-structured-narrative'] !== undefined).length, 1)
  assert.ok(findNodes(structuredPreview, n => n.props?.className === 'ep-narrative-steps').length >= 1)
  assert.ok(findNodes(structuredPreview, n => n.props?.['data-reasoning-drawer'] !== undefined).length === 5)
  assert.ok(findNodes(structuredPreview, n => n.props?.className === 'ep-clause-list').length >= 2)
  // Verify 图一 nav + 图二 red/blue company summary bar + 图三 collapsible direction-coded stock cards & clean bullets!
  assert.equal(findNodes(structuredPreview, n => n.props?.['data-perspectives-nav'] !== undefined).length, 1)
  assert.equal(findNodes(structuredPreview, n => n.props?.['data-perspective-tab'] !== undefined).length, 5)
  const summaryCompanies = findNodes(structuredPreview, n => n.props?.['data-summary-companies'] !== undefined)[0]
  assert.ok(summaryCompanies)
  assert.ok(textContent(summaryCompanies).includes('▲') && textContent(summaryCompanies).includes('▼'))
  assert.equal(findNodes(structuredPreview, n => n.props?.['data-synthesis-toolbar'] !== undefined).length, 1)
  const stockCards = findNodes(structuredPreview, n => n.props?.['data-synthesis-company'] !== undefined)
  assert.ok(stockCards.length >= 1 && stockCards[0].type === 'details')
  assert.ok(!textContent(structuredPreview).includes('；2）') && !textContent(structuredPreview).includes('; 2）'))
  assert.ok(textContent(structuredPreview).includes('核心判断'))
  assert.ok(textContent(structuredPreview).includes('因果传导拆解'))
  assert.ok(textContent(structuredPreview).includes('关键分歧与验真清单'))
  const overrideInput = findNodes(rv1, n => n.type === 'textarea' && n.props?.className === 'ep-premise-input')[0]
  assert.ok(overrideInput)
  overrideInput.props.onChange({ target: { value: '  我认为国产替代将围绕高壁垒核心零部件与封装接口加快放量  ' } })
  const rv2 = expandResultView(renderPanel())
  const submitOverrideBtn = findNodes(rv2, n => n.props?.['data-action'] === 'continue-with-thesis')[0]
  assert.ok(submitOverrideBtn && !submitOverrideBtn.props.disabled)
  await submitOverrideBtn.props.onClick()
  assert.equal(sentCall?.eventText, deepEvent)
  assert.equal(sentCall?.options?.verifyPublic, true)
  assert.equal(sentCall?.options?.multiAgent, true)
  assert.equal(sentCall?.options?.userThesis, '我认为国产替代将围绕高壁垒核心零部件与封装接口加快放量')
})
