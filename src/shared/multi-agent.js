// 多智能体（1+4+1+1 靶向红蓝对抗 · ep-r4 因果推演）共享契约：工具名、视角结构校验、受控并发参数与各 Agent Prompt 生成器。
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, RESULT_TOOL, SCAN_TOOL, isStr } from './contract.js'
import { researchCutoff } from './cutoff.js'
import { explicitResearchHorizonDays } from './horizon.js'
import { requiresDeepDeduction } from './logic-review.js'
import { formatMacroRegimeDigest } from './regime-rules.js'
import { critiqueRoles, readPerspectiveCritique, requiresPerspectiveCritique, singlePerspectiveCritiqueProblems } from './perspective-critique.js'
import { readPerspectiveCompanyImpacts, readPerspectiveReasoning, requiresImpactHorizons, requiresPerspectiveCompanyImpacts, requiresPerspectiveReasoning, singlePerspectiveReasoningProblems } from './perspective-reasoning.js'

export const PERSPECTIVE_TOOL = 'event_predict_perspective'
export const PERSPECTIVE_META_KIND = 'event-predict/perspective@1'
export const MULTI_AGENT_PIPELINE_MODE = 'multi-agent-4+1'
export const MULTI_AGENT_MAX_CONCURRENCY = 3
export const MULTI_AGENT_LAUNCH_ORDER = ['industry', 'politics', 'history', 'conspiracy', 'adversarial']

export const AGENT_ROLE_CHARTERS = {
  politics: {
    roleTitle: '政治与监管博弈分析师',
    mission: critiqueRoles.politics + ' 避免只复述新闻，需交代底层决策与执行机制：区分政策草案、过渡窗口与正式生效条款，说明合规成本、豁免条件及后续升级与缓和两条分支路径。',
    companyFocus: '从扫描覆盖标的中选择受政策许可、合规门槛或采购规则影响的代表公司，拆解短期（1–90天）和中长期（91–365天）订单、收入与估值逻辑（定性）的影响机制；若缺乏公司级依据则如实保留待定或留空。',
  },
  industry: {
    roleTitle: '产业链传导与定价权分析师',
    mission: critiqueRoles.industry + ' 避免停留在笼统的行业泛称，按四层因果链条顺推：第1层【事件定调与路径分化】区分受损环节与潜在受益环节；第2层【瓶颈与壁垒识别】找出链条内可替代性低、认证周期长、议价能力强的节点；第3层【替代与挤压】指出易被替代或成本承压的节点；第4层【经营传导与核验】说明量价、成本与履约确认的传导条件。',
    companyFocus: '从扫描覆盖的产业链标的中选出代表公司（涵盖不同上下游位置），在 `companyImpacts` 中按短期与中长期说明：`1）环节壁垒与定价权；2）量价与毛利传导前提；3）关键观察指标与推翻条件`。不编造任何未经计算的百分比或股价涨跌数字。',
  },
  history: {
    roleTitle: '历史周期与样本对比分析师',
    mission: critiqueRoles.history + ' 对比历史上可核查的同类技术管制、人事变动或供应链冲击，梳理短期脉冲期（1–90天）与中长期兑现期（91–365天）的基本面分化与市场反应节奏（定性描述，不写涨跌幅），并在 `reasoning.difference` 说明本次在产能、库存或制度上的结构差异；若无可比先例可选 `insufficient`。',
    companyFocus: '选择在历史周期中有可比参照的代表公司，说明短中长期基本面分化条件与样本边界。',
  },
  conspiracy: {
    roleTitle: '非主流预期差与二阶博弈分析师',
    mission: critiqueRoles.conspiracy + ' 梳理市场主流叙事容易忽略的二阶机制（如渠道提前备货带来的跨期确认错觉、统计口径差异或上下游议价挤压），提出可公开检验的替代解释。',
    companyFocus: '固定 `confidence:"low"`、`affectedTickers:[]`、`mechanisms:[]`、`companyImpacts:[]`，并在 `lowConfidenceHypotheses` 提交 1–3 条可检验的非主流假说（若无异常线索可传空数组）。',
  },
  adversarial: {
    roleTitle: '红蓝对抗反方证伪分析师',
    mission: critiqueRoles.adversarial + ' 你已收到【产业链】和【政治】两位分析师提交的论点与公司判断。请在原题前提保持不变的条件下逐项核查其薄弱环节：指出哪一步传导缺乏证据、高估了替代壁垒或忽略了对冲缓冲，并给出反方情景下的修正判断。',
    companyFocus: '聚焦产业与政治视角提到的代表标的，说明若主流前提受阻（如整线配套受限、客户延后验收或降价竞争），哪些环节利润会受挤压，哪些观察指标可以验证反方判断。',
  },
}

const cleanStrings = (values, maxCount = 8, maxLen = 600) => Array.isArray(values)
  ? values.filter(v => isStr(v, 1, maxLen) && v.trim()).map(v => v.trim()).slice(0, maxCount)
  : null

export function readLowConfidenceHypotheses(values) {
  if (values === undefined) return []
  if (!Array.isArray(values) || values.length > 5) return null
  const out = []
  for (const item of values) {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        !isStr(item.assumption, 1, 600) || !isStr(item.why, 1, 500) || !isStr(item.watch, 1, 240) ||
        item.note !== '未证实，不进入公司排序') return null
    out.push({
      assumption: item.assumption.trim(),
      why: item.why.trim(),
      watch: item.watch.trim(),
      note: item.note,
    })
  }
  return out
}

export function readPerspectiveHighlights(value) {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (value.headline !== undefined && (!isStr(value.headline, 1, 140) || !value.headline.trim())) return null
  const headline = value.headline === undefined ? '' : value.headline.trim()
  const keyClaims = value.keyClaims === undefined ? [] : cleanStrings(value.keyClaims, 6, 300)
  const falsifiers = value.falsifiers === undefined ? [] : cleanStrings(value.falsifiers, 6, 300)
  const openQuestions = value.openQuestions === undefined ? [] : cleanStrings(value.openQuestions, 6, 300)
  if (!keyClaims || !falsifiers || !openQuestions) return null
  return { ...(headline ? { headline } : {}), keyClaims, falsifiers, openQuestions }
}

export function readPerspectiveReceiptMeta(meta, requestId, expectedId) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta) || meta.kind !== PERSPECTIVE_META_KIND) return null
  const id = meta.requestId ?? meta.request_id
  if (id !== requestId || (meta.requestId !== undefined && meta.requestId !== id) ||
      (meta.request_id !== undefined && meta.request_id !== id)) return null
  const raw = meta.perspective
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.id !== expectedId ||
      !PERSPECTIVE_IDS.includes(raw.id) || !isStr(raw.narrative, 1, 2000) ||
      !['high', 'medium', 'low'].includes(raw.confidence)) return null
  const mechanisms = cleanStrings(raw.mechanisms ?? [], 8, 600)
  if (!mechanisms) return null
  const reasoning = readPerspectiveReasoning(raw.reasoning)
  const critique = readPerspectiveCritique(raw.critique)
  const impacts = readPerspectiveCompanyImpacts(raw, requiresImpactHorizons(id))
  if (!impacts) return null
  if (raw.id === 'conspiracy' && (mechanisms.length || impacts.companyImpacts.length)) return null
  const lowConfidenceHypotheses = readLowConfidenceHypotheses(meta.lowConfidenceHypotheses)
  const highlights = readPerspectiveHighlights(meta.highlights)
  if (lowConfidenceHypotheses === null || highlights === null) return null
  return {
    kind: PERSPECTIVE_META_KIND,
    requestId: id,
    perspective: {
      id: raw.id,
      title: PERSPECTIVE_TITLES[raw.id],
      narrative: raw.narrative.trim(),
      confidence: raw.confidence,
      mechanisms,
      ...(reasoning && { reasoning }),
      ...(critique && { critique }),
      ...impacts,
    },
    ...(lowConfidenceHypotheses.length ? { lowConfidenceHypotheses } : {}),
    ...(highlights ? { highlights } : {}),
  }
}

export function validatePerspectiveSubmission(perspective, { requestId, event, lowConfidenceHypotheses } = {}) {
  const errors = []
  if (!perspective || typeof perspective !== 'object' || Array.isArray(perspective)) {
    return { ok: false, errors: ['perspective 必须是对象'] }
  }
  const id = perspective.id
  if (!PERSPECTIVE_IDS.includes(id)) return { ok: false, errors: ['perspective.id 必须是五个视角之一'] }
  if (!isStr(perspective.title, 1, 40)) errors.push('perspective.title 不合法')
  if (!isStr(perspective.narrative, 1, 2000)) errors.push('perspective.narrative 必须是 1..2000 字')
  if (!['high', 'medium', 'low'].includes(perspective.confidence)) errors.push('perspective.confidence 必须是 high/medium/low')
  if (!Array.isArray(perspective.mechanisms ?? []) || (perspective.mechanisms?.length ?? 0) > 8 ||
      (perspective.mechanisms ?? []).some(v => !isStr(v, 1, 600))) {
    errors.push('mechanisms 最多 8 条且每条 1..600 字')
  }
  if (perspective.affectedTickers !== undefined && (!Array.isArray(perspective.affectedTickers) || perspective.affectedTickers.length > 20 ||
      perspective.affectedTickers.some(t => !isStr(t, 1, 40) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(t)))) {
    errors.push('affectedTickers 格式不合法')
  }
  const horizons = requiresImpactHorizons(requestId)
  if ((requiresPerspectiveCompanyImpacts(requestId) || perspective.companyImpacts !== undefined || perspective.companyGap !== undefined) &&
      !readPerspectiveCompanyImpacts(perspective, horizons)) {
    const fields = horizons ? 'ticker、shortTerm、longTerm（各含 direction、why、watch、confidenceBasis、confidenceIndex、citations）' : 'ticker、direction、why、watch'
    errors.push(PERSPECTIVE_TITLES[id] + ' 请为 affectedTickers 的每个代码提供一条 companyImpacts（' + fields + '），无公司时留空并写 companyGap。')
  }
  if (requiresPerspectiveReasoning(requestId)) {
    const reasoningCheck = singlePerspectiveReasoningProblems(perspective, {
      horizons,
      deepMode: requiresDeepDeduction(requestId),
      lowConfidenceCount: lowConfidenceHypotheses?.length ?? 0,
      required: true,
    })
    errors.push(...reasoningCheck.errors)
  }
  if (requiresPerspectiveCritique(requestId)) {
    errors.push(...singlePerspectiveCritiqueProblems(perspective, event || '', [], true))
  }
  if (id !== 'conspiracy' && lowConfidenceHypotheses?.length) {
    errors.push('非主流假设 lowConfidenceHypotheses 仅由 conspiracy 视角提交')
  }
  return { ok: errors.length === 0, errors }
}

export function buildScanStagePrompt(event, requestId, userThesis = '') {
  const live = /^ep-r[34]-web-/u.test(requestId)
  return [
    '【多智能体工作流 · 阶段 1/3：统一扫描与证据冻结】',
    '你当前只负责获取并冻结本次研究使用的客观证据快照，不在此阶段展开观点推演，也不调用 ' + RESULT_TOOL + ' 或 ' + PERSPECTIVE_TOOL + '。',
    '请调用一次 ' + SCAN_TOOL + '({event: 原题, request_id: "' + requestId + '"' +
      (live ? ', public_query: "公开主体、动作与时期的简短关键词（纯假设填空字符串）"' : '') + ', scan_only: true})。',
    live ? '公开检索词需简短且不含私有资料或网址（若用户附加了研究前提，也可纳入公开实体词辅助检索）。' : '本轮仅使用本地材料。',
    ...(userThesis ? ['用户附加推演背景参考：' + userThesis] : []),
    '取得扫描回执后立即结束本轮，回复“扫描完成”，等待确认后进入五视角独立推演。',
    JSON.stringify({ event }),
  ].join('\n')
}

export function buildAdversarialRedTeamInput(industrySubmission, politicsSubmission) {
  const lines = []
  for (const [label, sub] of [['产业链视角（Industry Agent）', industrySubmission], ['政治与监管视角（Politics Agent）', politicsSubmission]]) {
    const p = sub?.perspective
    if (!p) continue
    lines.push('### ' + label + '（置信度：' + p.confidence + '）')
    lines.push('核心叙事：' + p.narrative)
    if (p.reasoning) {
      lines.push('推导模式：' + p.reasoning.supportMode + ' | 核心依据：' + p.reasoning.basis)
      if (p.reasoning.mechanism) lines.push('传导链条：' + p.reasoning.mechanism)
    }
    if (p.critique?.question) lines.push('关键争点：' + p.critique.question)
    if (p.companyImpacts?.length) {
      lines.push('重点公司研判：')
      for (const c of p.companyImpacts) {
        const s = c.shortTerm ? `短期=${c.shortTerm.direction}(${c.shortTerm.confidenceIndex ?? '待定'}): ${c.shortTerm.why}` : ''
        const l = c.longTerm ? `中长期=${c.longTerm.direction}(${c.longTerm.confidenceIndex ?? '待定'}): ${c.longTerm.why}` : ''
        lines.push('- ' + c.ticker + '：' + [s, l].filter(Boolean).join('；'))
      }
    }
  }
  return lines.join('\n')
}

export function buildPerspectiveWorkerPrompt({
  event,
  requestId,
  perspectiveId,
  scanDigest,
  macroRegime = undefined,
  industries = [],
  redTeamTargets,
  userThesis = '',
}) {
  const charter = AGENT_ROLE_CHARTERS[perspectiveId]
  const cutoff = researchCutoff(event)
  const title = PERSPECTIVE_TITLES[perspectiveId]
  const regimeBlock = macroRegime !== undefined && !(typeof scanDigest === 'string' && scanDigest.includes('【冻结宏观流动性水位'))
    ? formatMacroRegimeDigest(macroRegime, industries)
    : ''
  return [
    '【多智能体工作流 · 阶段 2/3：独立视角因果推演】',
    '你担任【' + charter.roleTitle + '】，本次负责从 `' + perspectiveId + '`（' + title + '）单一视角开展独立、有依据的分析，与其他分析师互不干扰。',
    '视角职责：' + charter.mission,
    '个股经营与估值逻辑分析要求（估值只做定性描述）：' + charter.companyFocus,
    '证据与置信度原则：',
    '- 有本轮扫描原文与URL直接佐证时使用 `supportMode:"documented"`；依赖题设或行业传导假设时使用 `supportMode:"conditional"` 并写明成立前提；材料不足以支持判断时如实选用 `supportMode:"insufficient"` 并说明缺口。',
    '- 不编造任何未见披露的数据、百分比涨跌幅或目标股价；不写股价或市值空间、估值倍数修复区间（例如“股价看高20%”“估值修复至15倍”），界面会把这类数字标为“模型推测·未核”。',
    ...(userThesis ? [
      '',
      '【用户指定推演前提 / 纠偏分支】：',
      userThesis,
      '要求：1）先在本视角内核查该前提的成立条件与风险边界；2）若前提具备讨论基础，围绕该前提分析产业链传导、环节定价权与相关公司的经营影响。',
    ] : []),
    ...(regimeBlock ? ['', regimeBlock] : []),
    '工具边界：请勿调用 ' + SCAN_TOOL + ' 或 ' + RESULT_TOOL + '。下方已附本次冻结的扫描材料，请直接调用 `' + PERSPECTIVE_TOOL + '` 提交单一视角结论；若校验返回修改意见，按提示修正后重交，收到 `ok:true` 后结束。',
    cutoff ? '历史回看截至日为 ' + cutoff + '：请勿使用晚于该日的资料或事后事实；缺乏截至日内公司实证时可使用 conditional 说明传导条件。' : '',
    '提交 JSON 结构（按字段名与枚举填写）：',
    '`' + PERSPECTIVE_TOOL + '({ perspective: { request_id: "' + requestId + '", event: 原题, id: "' + perspectiveId + '", title: "' + title + '", narrative, confidence, mechanisms, reasoning, critique, ' +
      (perspectiveId === 'conspiracy'
        ? 'companyImpacts: []'
        : 'companyImpacts: [{ ticker: "扫描内代码", shortTerm: { direction: "bull"|"bear"|"undetermined", why: "短期传导逻辑与前提", watch: "可核验指标", confidenceIndex: "<1..100整数，方向待定填null>", confidenceBasis: "证据强弱与调级条件", citations: [] }, longTerm: { direction: "bull"|"bear"|"undetermined", why: "中长期传导逻辑与前提", watch: "可核验指标", confidenceIndex: "<1..100整数，方向待定填null>", confidenceBasis: "证据强弱与调级条件", citations: [] } }]') +
      ' }' +
      (perspectiveId === 'conspiracy' ? ', lowConfidenceHypotheses: [{assumption, why, watch, note:"未证实，不进入公司排序"}]' : '') +
      ', highlights: { headline: "15–45字一句话核心观点（直接写结论，不加前缀括号）", keyClaims: [...], falsifiers: [...], openQuestions: [...] } })`',
    '行文与结构要求（短句、白话、不堆缩写，保持专业清晰）：',
    '- 语言简洁直白：每句话尽量简短，一句只讲一件事，少用嵌套长句与生僻英文缩写，避免空话与重复。',
    '- 字段分工：',
    '  1）`narrative`（建议 220–420 字，分四小节）：\n  【核心判断】1–2 句白话概括主要结论与常见误区。\n  【因果传导】`第1步：……`、`第2步：……`、`第3步：……`，逐步交代供需、订单与成本流向。\n  【定价权落点】说明哪个环节壁垒高、替代难，哪个环节面临竞争或挤压。\n  【何时看错】1 句可观察的反转信号。',
    perspectiveId === 'conspiracy'
      ? '  2）`conspiracy` 固定 `confidence:"low"`, `mechanisms:[]`, `companyImpacts:[]`，在 `lowConfidenceHypotheses` 提交可检验的二阶假说。'
      : '  2）`mechanisms`：列出 3–4 条简明传导要点；`affectedTickers` 留空由系统自动同步。',
    '  3）`reasoning`：`basis` / `mechanism` / `countercase` / `difference` 各用 1–2 句白话说清核心依据、传导链、样本差异与反例边界。`conditional` 或 `insufficient` 模式下省略 `sourceRef` 和 `quote`；`history` 非 `insufficient` 时须填 `difference`。',
    '  4）`critique`：`question` 用一句话点出正反分歧焦点；`ifConfirmed` 与 `ifRefuted` 各写 1–2 条可观察的验证或推翻条件（多条用分号 `；` 分隔），`quote` 逐字摘自原题或已读材料。',
    perspectiveId === 'conspiracy'
      ? '  5）`companyImpacts` 固定填 `[]`，`companyGap` 说明不进入公司排序的边界。'
      : '  5）`companyImpacts`：只选扫描覆盖范围内的代码，`direction` 填 `"bull"`/`"bear"`/`"undetermined"`；短/中长期 `why` 聚焦：`1）壁垒与敞口；2）量价与成本传导条件；3）宏观水位逆风下的成立条件或观察风险`。`confidenceIndex` 依据材料强弱如实评定（有本轮实证引文可给中高区间，纯条件推导给低区间，方向待定填 `null`）。',
    '',
    '【事件原文】',
    JSON.stringify({ event }),
    '',
    '【统一冻结的扫描证据（含宏观水位快照、产业链边、公司披露片段、先例、S#/G# 原文与扩展覆盖标的）】',
    scanDigest || '（无额外扫描文本）',
    ...(redTeamTargets ? [
      '',
      '【红蓝对抗靶向攻击目标（来自已完成的产业链视角与政治视角，请逐项核查其前提漏洞、反驳路径与替代情景）】',
      redTeamTargets,
    ] : []),
  ].filter(line => line !== '').join('\n')
}

function formatSpecialistDigest(id, p, h, lowConfidenceHypotheses) {
  if (!p) return '## 视角：' + PERSPECTIVE_TITLES[id] + '（缺失）'
  const lines = [
    '### ' + PERSPECTIVE_TITLES[id] + '（id: `' + id + '` | 置信: ' + p.confidence + ' | 模式: ' + (p.reasoning?.supportMode || '—') + '）',
    ...(h?.headline ? ['**一句话结论**：' + h.headline] : []),
    '**核心推演**：' + p.narrative,
  ]
  if (p.reasoning?.basis) lines.push('**依据/前提**：' + p.reasoning.basis)
  if (p.reasoning?.countercase) lines.push('**反证边界**：' + p.reasoning.countercase)
  if (p.critique?.question) lines.push('**核心争点**：' + p.critique.question)
  if (id === 'conspiracy' && lowConfidenceHypotheses?.length) {
    lines.push('**待验预期差假说**：' + lowConfidenceHypotheses.map(x => x.assumption).join('；'))
  }
  if (p.companyImpacts?.length) {
    lines.push('**阶段2关注标的**：' + p.companyImpacts.map(c => {
      const s = c.shortTerm ? `短=${c.shortTerm.direction}(${c.shortTerm.confidenceIndex ?? '—'})` : ''
      const l = c.longTerm ? `长=${c.longTerm.direction}(${c.longTerm.confidenceIndex ?? '—'})` : ''
      return c.ticker + '[' + [s, l].filter(Boolean).join('/') + ']: ' + (c.shortTerm?.why || c.why || '').slice(0, 120)
    }).join(' | '))
  }
  return lines.join('\n')
}

export function buildSynthesisStagePrompt({
  event,
  requestId,
  perspectivesById = {},
  lowConfidenceHypotheses = [],
  highlightsById = {},
  macroRegime = undefined,
  industries = [],
  userThesis = '',
  retryHint = '',
  reviewTicket = null,
}) {
  const cutoff = researchCutoff(event)
  const horizon = explicitResearchHorizonDays(event)
  const specialistPayloads = PERSPECTIVE_IDS.map(id =>
    formatSpecialistDigest(id, perspectivesById[id], highlightsById[id], id === 'conspiracy' ? lowConfidenceHypotheses : [])
  ).join('\n\n')
  const regimeSummary = formatMacroRegimeDigest(macroRegime ?? null, industries)

  if (reviewTicket) {
    return [
      '【多智能体工作流 · 阶段 3 续接：提交上榜公司复核】',
      '草稿已收到并签发复核票据 `reviewTicket="' + reviewTicket + '"`。' + (retryHint ? '上次尝试反馈：' + retryHint : '请针对正式榜单上榜公司完成敞口与逻辑复核。'),
      '复核要求：',
      '- 每家正式榜单（bullish / bearish）公司须在 `logicReview.companyExposures`（单家也可用 `exposureQuote` / `exposureAnchor`）提供题设明确敞口原句，或题设与本轮已核披露（scope=exposure）共有的具体地区/产品/客户锚点。',
      '- 若某家公司缺乏直接敞口依据，可通过 `logicReview.changes` 将其从 `bullish`/`bearish` 移入 `scenarioCandidates`（若移出后正式榜单均为空，则 `netDirection` 填 `"undetermined"`）。',
      '- 如需修订视角，在 `logicReview.changes.perspectives` 中按 id 只写要改的字段，未写字段宿主沿用原稿；无需修订时不要提交 `perspectives`。',
      '请调用 `' + RESULT_TOOL + '` 提交复核对象：',
      JSON.stringify({
        result: {
          request_id: requestId,
          event,
          logicReview: {
            ticket: reviewTicket,
            netDirection: 'undetermined | conditional | supported 选其一',
            upside: '上行驱动与成立前提',
            downside: '下行阻力与对冲路径',
            netTest: '用哪项可核经营量与基准/未受影响对照检验净方向',
            recoveryBasis: 'unknown（无披露恢复时长原文时填 unknown）',
            recoveryTest: '拟于何时核查何种公开数据评估恢复进度',
            carryover: '区分窗口当期脉冲与累计净结果',
            samePremiseFalsifier: '在原题前提不变时足以推翻主判断的观测事实',
            companyExposures: [
              {
                ticker: '<上榜证券代码>',
                exposureQuote: '<题设中肯定该公司具体敞口的逐字原句，或改填 exposureAnchor>',
              },
            ],
          },
        },
      }),
      '收到 `ok:true` 后结束本轮。',
    ].join('\n')
  }

  return [
    '【多智能体工作流 · 阶段 3/3：首席策略官前提审查、榜单分级与结构化合成】',
    '本会话已在阶段 1 完成 `' + SCAN_TOOL + '`（无需重复扫描，请直接依据本会话冻结的扫描材料、宏观水位快照及下方 5 位分析师的结论进行综合裁决）。',
    ...(userThesis ? [
      '',
      '【用户指定的前提/纠偏分支（需在 premiseAudit 中正面评价）】：',
      userThesis,
      '请在 `premiseAudit` 中增加 `target:"user"` 条目，说明该前提成立的条件与风险边界，并在报告结论与候选分级中体现对应推演。',
    ] : []),
    '',
    regimeSummary,
    '',
    '首席策略官核心职责（保持短句、白话、不堆缩写，表达中性专业）：',
    '1. 前提审查（`premiseAudit`）：',
    '   逐一审查各视角核心前提：',
    '   - 若某视角推理缺环或与证据矛盾，将 `verdict` 设为 `"corrected"`，指出原因并给出修正后的传导方向；如需改写某个视角，在 `perspectives` 数组中只放该视角的修订对象 `{id, 要改的字段}`（如只改 `narrative`/`reasoning`/`critique`），未写的字段（`title`、`confidence`、`mechanisms`、`affectedTickers`、`companyImpacts`）由宿主从冻结稿保留；未改动的视角不要抄进来。',
    '   - 若某视角前提扎实，将 `verdict` 设为 `"adopted"` 或 `"partially_adopted"`，补充上下游壁垒、可替代性与验证指标。',
    '2. 正式榜单与情景推演区分级（允许空榜，空榜本身就是有效结论）：',
    '   - **正式榜单（`bullish` / `bearish`）**：仅限本轮 24 个展示候选内、且具备对应敞口依据或合规条件观察基础的证券。中/高置信必须附本轮可定位的公司敞口披露（`evidence` 中 `scope:"exposure"`）；若仅为条件推论须标 `confidence:"low"` 并写清 `dataGaps` 与 `falsifiers`。没有符合护栏要求的标的时，`bullish` 和 `bearish` 直接填 `[]`。',
    '   - **情景推演区（`scenarioCandidates`）**：证据不足但产业链逻辑清晰的标的，以及来自全链扩展覆盖（不在本轮 24 个展示候选内）的标的，一律放入 `scenarioCandidates`（不含 `score`）。',
    '   - **宏观逆风约束**：若某标的所在链条被水位规则判为逆风（`headwind`）或流动性压制（`liquidity_suppressed`），必须在 `regimeNote` 与 `mechanism` 中解释为何逆风下个体逻辑仍然成立，或者将该标的降入 `scenarioCandidates`。',
    '   - **禁止直接编造最终数字**：不要填写股价涨跌幅预测；所有顺逆风（`regimeAlignment`）、估值扩张上限（`multipleCap`）、拥挤提示（`crowdedBeforeEvent`）、盈利桥区间（`deltaRevenuePct` / `deltaGrossProfitPct`）与结构化影响分均由宿主代码计算。模型只需填写 `impactTier`（`"strong"` | `"medium"` | `"weak"`）、`shockType`（`"S"` | `"P"` | `"L"`）、`regimeNote` 以及有出处的 `earningsBridge` 结构化假设。',
    '工具调用格式说明：',
    '   - 调用 `' + RESULT_TOOL + '` 时顶层仅传唯一的 `{ "result": { ... } }` 对象，勿在顶层平铺其他字段。',
    '   - 未改写的视角请省略 `perspectives` 字段，由宿主自动保留阶段 2 已冻结的 5 份视角。默认做法是不提交 `perspectives`，前提修正写进 `premiseAudit` 即可。',
    '   - 确需修订视角时，所写字段须符合格式：`narrative` 为 1..2000 字字符串；`confidence` 只能是 "high" | "medium" | "low"；`mechanisms` 为最多 8 条、每条不超过 600 字的字符串数组（不是对象数组）；`affectedTickers` 为证券代码字符串数组。不要用 null 或空字符串占位。',
    ...(retryHint ? ['', '上一次提交草稿失败原因（请逐项修正后重交）：' + retryHint, ''] : []),
    ...(retryHint && retryHint.includes('视角格式错误') ? [
      '视角格式错误的修正办法：本次直接删去 `perspectives` 字段，沿用阶段 2 冻结稿；如果确实要改，只对该视角提交 `{id, 要改的字段}`，并按上面的字段格式填写。',
      '',
    ] : []),
    '',
    '请调用 `' + RESULT_TOOL + '` 提交报告草稿（若正式榜单非空，宿主返回 `stage="review"` 与 `reviewTicket` 后请继续完成上榜公司复核；若两个正式榜单均为空，通过校验后直接完成）：',
    '```json',
    JSON.stringify({
      result: {
        request_id: requestId,
        event,
        ...(userThesis ? { userThesis } : {}),
        summary: {
          overall: '一句话核心结论在前，随后简述传导路径、关键前提与宏观水位约束（建议 80..600 字）',
          horizonDays: horizon ?? 90,
          confidence: 'low',
          confidenceRationale: '写明现有证据支持到哪一步、关键缺口及调级条件（40..300 字）',
        },
        premiseAudit: [
          ...(userThesis ? [{
            target: 'user',
            verdict: 'adopted | corrected | partially_adopted',
            agentClaim: '用户前提摘要',
            ruling: '成立条件与边界评价',
            continuation: '对应产业链与标的分级结论',
          }] : []),
          {
            target: 'politics',
            verdict: 'adopted | corrected | partially_adopted',
            agentClaim: '政治视角核心前提',
            ruling: '证据核查与修正依据',
            continuation: '修正或采信后的传导结论',
          },
          {
            target: 'industry',
            verdict: 'adopted | corrected | partially_adopted',
            agentClaim: '产业链视角核心前提',
            ruling: '壁垒、替代性与定价权审查',
            continuation: '上下游标的分级结论',
          },
          {
            target: 'adversarial',
            verdict: 'adopted | corrected | partially_adopted',
            agentClaim: '反方视角主要质疑',
            ruling: '反例成立条件与边界',
            continuation: '风险校准后的核验重点',
          },
        ],
        bullish: [{
          ticker: '<仅限本轮24个展示候选代码；无符合护栏标的时传空数组 []>',
          name: '<与扫描完全一致的公司名称>',
          market: 'CN',
          direction: 'bull',
          impactTier: 'strong | medium | weak（宿主据此与证据等级自动计算影响分）',
          score: '<占位说明：可省略，由宿主按结构化输入计算相对影响分>',
          confidence: 'low | medium | high（中高置信须附 scope=exposure 可定位披露）',
          mechanism: '具体传导机制与成立条件（60..140字）',
          moat: '替代难度、认证壁垒或议价能力依据（可选，60..140字）',
          shockType: 'S | P | L（供给基本面 / 风格偏好 / 总流动性）',
          regimeNote: '结合当前宏观流动性水位的一句解释（逆风下须解释为何仍成立）',
          earningsBridge: {
            exposureShare: { value: '<0..1 受影响业务收入占比数值或区间>', citation: '<必须附具体披露出处，缺出处将标记为 incomplete>' },
            volumeChangePct: { value: '<销量变动百分比数值或区间>', citation: '<题设或披露依据>' },
            priceChangePct: { value: '<价格变动百分比数值或区间>', citation: '<题设或披露依据>' },
            passThrough: { value: '<0..1 价格传导系数数值或区间>', citation: '<合同或行业传导依据>' },
            segmentMargin: { value: '<可选：0..1 分部毛利率>', citation: '<可选：财报分部出处>' },
          },
          watch: '可公开核验的订单、产量或毛利指标',
          perspectives: ['industry'],
        }],
        bearish: [],
        scenarioCandidates: [{
          ticker: '<证据不足的展示候选，或全链扩展覆盖代码；不含 score>',
          name: '<与扫描或全链列表一致的公司名称>',
          market: 'CN',
          direction: 'bull | bear',
          mechanism: '情景传导逻辑与尚缺的公司级证据（60..140字）',
          shockType: 'S | P | L',
          regimeNote: '宏观水位顺逆风下的一句情景说明',
          watch: '转入正式跟踪前需核实的披露指标',
          perspectives: ['industry'],
        }],
        lowConfidence: lowConfidenceHypotheses,
        factChecks: [{
          claim: '客观事实或题设假设陈述',
          status: 'reported | hypothetical | unverified | supported | disputed',
          citations: [{ sourceId: 'S1', quote: '逐字原文短引（hypothetical 时传 []）' }],
        }],
        verificationPlan: {
          question: '最能改变主判断的首要待核问题',
          source: '拟查发布机构、公告或统计口径',
          timing: '核查时点或触发条件',
          overturn: '原题前提不变时足以推翻主判断的观测事实',
        },
        falsifiers: ['关键证伪观测条件（1..6条）'],
        openQuestions: ['尚待核实的经营细节'],
        dataGaps: ['本次材料未提供的关键数据范围'],
        disclaimers: ['本报告基于特定前提与公开材料推演，仅供参考，不构成投资建议。'],
      },
    }, null, 2),
    '```',
    '',
    '校验边界提示：',
    '1. `bullish` 与 `bearish` 仅允许使用本轮展示候选，同一代码不在正式榜单与 `scenarioCandidates` 之间重复出现；`perspectives` 不引用 `conspiracy`。',
    '2. 所填 `ticker`、`name`、`market` 须与扫描回执或全链列表一致。',
    '3. `summary.horizonDays` 填 `' + (horizon ?? '90') + '`（整数）；`factChecks` 若未查到外部新闻，仅写 `status:"hypothetical", citations:[]` 的简洁白话前提，不写入系统内部检索状态术语。',
    '4. 若正式榜单非空，收到 `stage="review"` 与 `reviewTicket` 后继续提交 `logicReview`，直至 `ok:true`。',
    '5. 摘要、机制、壁垒与公司理由中不写股价涨跌幅、目标价、市值空间或估值倍数区间（例如“股价看高20%”“估值修复至15倍”）；谈估值只做定性描述。界面会把这类数字标为“模型推测·未核”。',
    cutoff ? '6. 历史回看截至日：' + cutoff + '，不使用晚于该日的资料。' : '',
    '',
    '【原始事件原文（原样保留在 result.event）】',
    JSON.stringify({ event }),
    '',
    '【五位独立分析师研判纪要（阶段 2 已冻结，未改写视角请省略 perspectives）】',
    specialistPayloads,
  ].filter(Boolean).join('\n')
}
