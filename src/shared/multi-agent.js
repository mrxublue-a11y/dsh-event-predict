// 多智能体（1+4+1+1 靶向红蓝对抗 · ep-r4 深度因果推演）共享契约：工具名、视角结构校验、受控并发参数与各 Agent Prompt 生成器。
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, RESULT_TOOL, SCAN_TOOL, isStr } from './contract.js'
import { researchCutoff } from './cutoff.js'
import { explicitResearchHorizonDays } from './horizon.js'
import { requiresDeepDeduction } from './logic-review.js'
import { critiqueRoles, readPerspectiveCritique, requiresPerspectiveCritique, singlePerspectiveCritiqueProblems } from './perspective-critique.js'
import { readPerspectiveCompanyImpacts, readPerspectiveReasoning, requiresImpactHorizons, requiresPerspectiveCompanyImpacts, requiresPerspectiveReasoning, singlePerspectiveReasoningProblems } from './perspective-reasoning.js'

export const PERSPECTIVE_TOOL = 'event_predict_perspective'
export const PERSPECTIVE_META_KIND = 'event-predict/perspective@1'
export const MULTI_AGENT_PIPELINE_MODE = 'multi-agent-4+1'
export const MULTI_AGENT_MAX_CONCURRENCY = 3
export const MULTI_AGENT_LAUNCH_ORDER = ['industry', 'politics', 'history', 'conspiracy', 'adversarial']

export const AGENT_ROLE_CHARTERS = {
  politics: {
    roleTitle: '政治与地缘博弈首席分析师',
    mission: critiqueRoles.politics + ' 禁止只复述新闻！必须给出鲜明的底层博弈判断：判断高管背景/政策执行尺度/监管倾向上究竟利好海外协同还是倒逼长期自主可控，明确指出哪条路线将失去政策红利、哪条国产主线将拿到刚性订单替代机会。',
    companyFocus: '挑出 2–4 家最直接受政策许可、合规门槛或国产化强补贴驱动的代表公司，拆解其短期（1–90天）和中长期（91–365天）订单与估值影响。',
  },
  industry: {
    roleTitle: '产业链深度顺推与定价权挖掘专家',
    mission: critiqueRoles.industry + ' 严禁停留在“某行业受益”的大词！必须严格按四层因果链条顺推：第1层【事件定调与两条路分化】指出最易被替代而持续失血的环节 vs 崛起的主线替代链（如国产算力/昇腾链或紧缺上游）；第2层【沿着受益链条再往下挖一层】筛出产业链里「可替代性极低 + 利润率高 + 定价权强可控」的卡脖子核心节点；第3层【淘汰与错杀】指出最容易被低成本替代的受损节点；第4层【业绩与股价空间测算】结合营收弹性与估值中枢迁移估算盈利与股价影响区间！',
    companyFocus: '重装从扫描覆盖的产业链标的中挑出 **4–8 家**代表公司（既要包含高壁垒、强定价权的龙头赢家，也要点出易被替代的受损输家），在 `companyImpacts` 中按短期与中长期写透：`1）卡位稀缺性与定价权；2）营收与毛利弹性；3）假设前提下的潜在盈利增厚与估值/股价空间变化区间（例如 +20%~+40% 或 -15%~-30%）`。',
  },
  history: {
    roleTitle: '历史周期与估值演变分析师',
    mission: critiqueRoles.history + ' 不仅对比事件本身，更要复盘历史上同类技术封锁、巨头人事转向或供应链危机发生后，主替代链与被替代链在 1–90 天脉冲期与 91–365 天业绩兑现期的盈利增速与估值（PE/PB）切换节奏，并交代本次在产能与国产成熟度上的关键差异（`reasoning.difference`）。',
    companyFocus: '挑选 2–4 家在历史周期中有可比参照的代表公司，写出短中长期估值与基本面分化节奏。',
  },
  conspiracy: {
    roleTitle: '非主流预期差与二阶博弈分析师',
    mission: critiqueRoles.conspiracy + ' 深挖市场表面叙事下容易被忽视的二阶真相（例如巨头示好下的暗度陈仓、渠道提前锁单导致的业绩幻觉、高壁垒零部件实际把上游/下游利润全部吃干抹净等），找出能带来巨大预期差的线索。',
    companyFocus: '固定 `confidence:"low"`、`affectedTickers:[]`、`mechanisms:[]`、`companyImpacts:[]`，并在 `lowConfidenceHypotheses` 提交 1–3 条尖锐可检验的二阶博弈假说。',
  },
  adversarial: {
    roleTitle: '红蓝对抗首席检察官（审错与逆向反推）',
    mission: critiqueRoles.adversarial + ' 你已经读到【产业链】和【政治】两位专家刚输出的判断与选股。你不能和稀泥！先审讯他们的前提：指出他们哪一步推导站不住脚、高估或低估了谁的替代壁垒/议价权；然后假设反方情景成立，重新往下推导一套相反或修正版的产业链赢家/输家与股价弹性空间！',
    companyFocus: '直面产业与政治挑选的 2–5 只热门标的，拆解如果主流前提算错（或替代链发生拥堵/降价竞争），哪家利润会被压缩、哪只冷门环节反而掌握了真正卡脖子定价权。',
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
    '你当前只负责获取并冻结本次研究使用的客观证据快照，不要展开观点推演，也绝对不要调用 ' + RESULT_TOOL + ' 或 ' + PERSPECTIVE_TOOL + '。',
    '请立即调用一次 ' + SCAN_TOOL + '({event: 原题, request_id: "' + requestId + '"' +
      (live ? ', public_query: "公开主体、动作与时期的简短关键词（纯假设填空字符串）"' : '') + ', scan_only: true})。',
    live ? '公开检索词务必简短且不含私有资料或网址（若用户附加了关键前提也可纳入实体词帮助定位）。' : '本轮仅使用本地材料。',
    ...(userThesis ? ['用户附加推演背景参考：' + userThesis] : []),
    '取得扫描回执后立刻停止，仅回复一句“扫描完成”等待后续五位独立视角分析师开展推演。',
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

export function buildPerspectiveWorkerPrompt({ event, requestId, perspectiveId, scanDigest, redTeamTargets, userThesis = '' }) {
  const charter = AGENT_ROLE_CHARTERS[perspectiveId]
  const cutoff = researchCutoff(event)
  const title = PERSPECTIVE_TITLES[perspectiveId]
  const deepMode = requiresDeepDeduction(requestId)
  return [
    '【多智能体工作流 · 阶段 2/3：独立视角深度顺推】',
    '你担任【' + charter.roleTitle + '】，本次只负责从 `' + perspectiveId + '`（' + title + '）这单一视角进行深入、尖锐、有血有肉的独立演绎，与其他分析师互不干扰。',
    '你的使命：' + charter.mission,
    '个股与房价/估值空间推演要求：' + charter.companyFocus,
    ...(deepMode ? [
      '🔥 **深度推演硬标准（严禁写官话、禁止动辄“证据不足/方向待定”）**：',
      '- 必须顺着事件逻辑**连推三到四步**，讲清：谁最易被替代并长期承压、哪条链会崛起、再往下一层找链条内**可替代性低 + 利润率高 + 定价权强可控**的稀缺标的，并结合收入与PE弹性估算**未来可能盈利与股价变动区间（基于情景假设）**！',
      '- 允许基于扎实产业链因果推演给出鲜明判断（`supportMode:"conditional"`、`confidence:"medium"` 或 `"high"`，公司 `confidenceIndex` 可在 `45..69` 充分体现条件确定性；仅无实质逻辑才填低分）。',
    ] : []),
    ...(userThesis ? [
      '',
      '⚖️ **【用户指定推演前提 / 纠偏指令（务必正面检验并顺推到底）】**：',
      userThesis,
      '要求：1）在本视角分析中先审视该判断（若有逻辑漏洞或需修正之处可直截了当指出并纠偏）；2）**必须重点围绕并顺着该判断往下推演整个产业链未来演化、可替代性低且定价权高的受益/受损公司，以及未来可能的盈利与股价空间区间！**',
    ] : []),
    '⚠️ 工具边界：严禁调用 ' + SCAN_TOOL + ' 或 ' + RESULT_TOOL + '！下方已附本次冻结的唯一权威扫描材料，请直接消化后调用一次 `' + PERSPECTIVE_TOOL + '` 提交你的单一视角结论；若校验返回修改意见，按提示改好重交，收到 `ok:true` 后结束。',
    cutoff ? '⚠️ 历史回看截至日为 ' + cutoff + '：严禁使用晚于该日的资料或事后股价/事实；无截至日内公司实证时优先使用 conditional 推演公司与行业机理。' : '',
    '提交 JSON 结构（严格按字段名与枚举，不要自创 direction 写法）：',
    '`' + PERSPECTIVE_TOOL + '({ perspective: { request_id: "' + requestId + '", event: 原题, id: "' + perspectiveId + '", title: "' + title + '", narrative, confidence, mechanisms, reasoning, critique, ' +
      (perspectiveId === 'conspiracy'
        ? 'companyImpacts: []'
        : 'companyImpacts: [{ ticker: "扫描内代码", shortTerm: { direction: "bull"|"bear"|"undetermined", why: "...", watch: "...", confidenceIndex: 55, confidenceBasis: "...", citations: [] }, longTerm: { direction: "bull"|"bear"|"undetermined", why: "...", watch: "...", confidenceIndex: 60, confidenceBasis: "...", citations: [] } }]') +
      ' }' +
      (perspectiveId === 'conspiracy' ? ', lowConfidenceHypotheses: [{assumption, why, watch, note:"未证实，不进入公司排序"}]' : '') +
      ', highlights: { headline: "15–45字一句话核心观点（直接给结论，不要带【】或‘一、底层判断’等前缀）", keyClaims: [...], falsifiers: [...], openQuestions: [...] } })`',
    '排版与文风硬要求（极简大白话 + 专业投研深度，坚决反对啰嗦车轱辘话）：',
    '- **短句人话铁律**：每句话控制在 25 字内、一句只说一件事！严禁分号连串堆叠、严禁嵌套括号解释、严禁干甩生僻英文缩写（遇到 PE/毛利率/卡位词直接说“估值倍数从几倍降到几倍”“受全行业涨价带动而非本次事件”）。',
    '- **严禁各字段车轱辘重复**！严格按分工精炼填写（宁缺毋滥，不要凑字数写小作文）：',
    '  1）`narrative`（总共 **220–420 字**，必须分行分四小节）：\n  【核心判断】1–2 句大白话直接定调（到底影响在哪、市场常见误判是什么）。\n  【因果传导】`第1步：……`、`第2步：……`、`第3步：……`，每步 1 句 <= 30 字，直说订单和利润流向。\n  【定价权落点】谁最难被替代、利润最厚，谁容易掉单压价。\n  【何时看错】1 句普通人看得懂的反转观察信号。',
    perspectiveId === 'conspiracy'
      ? '  2）`conspiracy` 固定 `confidence:"low"`, `mechanisms:[]`, `companyImpacts:[]`，在 `lowConfidenceHypotheses` 提交 1–3 条尖锐可验的预期差假说（每项一句话讲透）。'
      : '  2）`mechanisms`：只列 **3–4 条超短要点（每条 15–35 字）**，不重复整段话；`affectedTickers` 留空由系统自动同步。',
    '  3）`reasoning`（**极简提要！`basis` / `mechanism` / `countercase` / `difference` 每项仅写 1–2 句白话、35–90 字**）：别写长篇大论，一语道破核心前提、主传导链、历史/样本关键差异与反例底线即可。用 `conditional` 时直接省略 `sourceRef` 和 `quote`（别传 null/空串）；`history` 非 `insufficient` 时必须填 `difference`。',
    '  4）`critique`：`question` 一句话（<= 35 字）点出正反焦点；`ifConfirmed` 与 `ifRefuted` **各写 1–2 条超短可验条件（每条 20–40 字，多条用分号 `；` 隔开）**，`quote` 逐字摘自原题或所读材料。',
    perspectiveId === 'conspiracy'
      ? '  5）`companyImpacts` 固定填 `[]`，`companyGap` 一句话说明不进榜单边界。'
      : '  5）`companyImpacts`（必须严格按上文格式填写，只选扫描/全链覆盖代码！）：每只股 `direction` 严格写 `"bull"`/`"bear"`/`"undetermined"`，短/中长期 `why` 各控制在 **70–130 字**，固定三短句：`1）壁垒与定价权：…；2）业绩影响：…；3）股价空间：…`。无外部网址时 `citations:[]`、`confidenceIndex` 填 `45..69` 整数。',
    '',
    '【事件原文】',
    JSON.stringify({ event }),
    '',
    '【统一冻结的权威扫描证据（含产业链边、公司披露片段、先例、S#/G# 原文与全链扩展标的）】',
    scanDigest || '（无额外扫描文本）',
    ...(redTeamTargets ? [
      '',
      '【红蓝对抗靶向攻击目标（来自已独立完成的产业链视角与政治视角，请逐项审查并指出其可能出错的前提、反驳推理与反向公司股价区间）】',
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

export function buildSynthesisStagePrompt({ event, requestId, perspectivesById, lowConfidenceHypotheses = [], highlightsById = {}, userThesis = '', retryHint = '', reviewTicket = null }) {
  const cutoff = researchCutoff(event)
  const horizon = explicitResearchHorizonDays(event)
  const deepMode = requiresDeepDeduction(requestId)
  const specialistPayloads = PERSPECTIVE_IDS.map(id =>
    formatSpecialistDigest(id, perspectivesById[id], highlightsById[id], id === 'conspiracy' ? lowConfidenceHypotheses : [])
  ).join('\n\n')

  if (!deepMode && reviewTicket) {
    return [
      '【多智能体工作流 · 阶段 3 续接：提交最终复核】',
      '草稿已获批并签发复核票据 `reviewTicket="' + reviewTicket + '"`，上次尝试未能完成收口：' + retryHint,
      '请直接调用 `' + RESULT_TOOL + '` 提交复核回答：',
      JSON.stringify({
        result: {
          request_id: requestId,
          event,
          logicReview: {
            ticket: reviewTicket,
            netDirection: 'undetermined | conditional | supported 选其一',
            upside: '上行驱动与前提',
            downside: '下行阻力与对冲',
            netTest: '用哪项可核经营量与基准对照检验净方向',
            recoveryBasis: 'unknown（无披露恢复时长源文时固定填 unknown）',
            recoveryTest: '拟于何时核查何种公开数据以评估恢复节奏',
            carryover: '区分窗口当期脉冲与累计净结果',
            samePremiseFalsifier: '在原题前提不变时足以推翻主判断的观测事实',
          },
        },
      }),
      '收到 `ok:true` 后立即结束！',
    ].join('\n')
  }

  return [
    '【多智能体工作流 · 阶段 3/3：首席策略官审查纠偏、深度顺推与单次定榜】',
    '本会话已在上一步完成 `' + SCAN_TOOL + '`（无需重复扫描！直接依据上文的公开报道 S#/G#/覆盖公司全集 与下方 5 位独立专家的结论进行终局裁决）。',
    ...(userThesis ? [
      '',
      '⚖️ **【用户指定的纠偏/前提判断（最高优先级审视与顺推）】**：',
      userThesis,
      '你必须在 `premiseAudit` 中新增一项 `target:"user"` 来评价这一判断（哪里成立、哪里有风险边界），并确保整份总结论与 `bullish`/`bearish` 充分顺着这个核心判断向产业链深层推演与计算情景股价空间！',
    ] : []),
    '',
    '🎯 **首席策略官两大核心任务（绝不当传话筒、绝不和稀泥；行文坚持「白话 + 专业」）**：',
    '- **文风铁律（白话同时专业）**：推演骨架必须有买方投研深度（说清可替代性、毛利定价权、订单交付传导与估值弹性），但语言务必用流畅干净的大白话和短句分段讲透“为什么、传到哪、怎么算”，少堆生僻英文缩写和学术腔。',
    '1. **【判断真伪、错了就纠偏、对了就顺推到底】（`premiseAudit`）**：',
    '   逐一审查 5 位专家输出的核心前提与判断：',
    '   - 哪位专家判断 **逻辑太浅或明显不对**（比如误判宏观博弈方向、停在行业泛泛而谈没筛选可替代性与定价权、或反方挑刺脱离产业现实）→ **必须在 `premiseAudit` 中将 `verdict` 设为 `"corrected"`，直截了当指出错误原因并纠偏，然后用纠偏后的正确逻辑继续往下推导产业链与个股；如对某个视角判断改写了方向，请在 `perspectives` 里仅提交需重写的那个视角的完整新对象，未需重写的视角直接不填，宿主会自动保留！**',
    '   - 哪位专家判断 **深刻准确** → `verdict` 设为 `"adopted"`（或 `"partially_adopted"`），**沿它的正确前提一竿子推深三层**：先说谁易被替代并下跌，再说哪条替代链（如昇腾链等自主主线）崛起，再筛选链内「可替代性低 + 利润率定价强可控」的核心龙头与卡位标的！',
    '2. **【挖出真刀真枪的 `bullish` / `bearish` 标的 + 测算情景股价影响区间】**：',
    deepMode
      ? '   - **严禁 `bullish` / `bearish` 留空偷懒！** 必须在 `bullish` 给出 **3–5 家最受益公司**（重点挖出链条中可替代性低、议价权强、毛利弹性大的赢家）、在 `bearish` 给出 **1–3 家最易被替代/受损公司**！你可以从全链扩展标的中直接下钻挖掘 Stage 2 未提到的关键瓶颈股，并在 `perspectives` 标注其所属维度（如 `["industry"]`，**切勿包含 `conspiracy`**）！'
      : '   - 根据已核敞口或情景规则确定公司排序；',
    '   - 每只上榜公司写全且保持凝练（每个字段 **60–140 字**，总 JSON 精简防截断）：`ticker, name, market, direction("bull"|"bear"), score(正分1..100/负分-100..-1), confidence("high"|"medium"|"low"), mechanism, moat, priceRange, watch, perspectives`！',
    '⚠️ **工具传参防出错铁律（务必严格遵守）**：',
    '   - 直接把 `{ "result": { ... } }` 作为工具参数对象传入 `event_predict_result`：**顶层只能有唯一的 `result` 对象键**！绝不要再用 `{ "arguments": "..." }` 字符串二次包装，也绝不要把 `premiseAudit`/`bullish` 写到 `result` 外面！',
    '   - 宿主已冻结阶段 2 的 5 份视角，无需重抄：未改写视角请**直接省略 `perspectives` 字段**，只需输出改动的那 1 份（或完全省略 `perspectives`）即可！',
    ...(retryHint ? ['', '⚠️ 上一次提交草稿失败原因（请逐项修正后重交）：' + retryHint, ''] : []),
    '',
    '请直接调用 `' + RESULT_TOOL + '` 提交' + (deepMode ? '最终裁决报告（一步到位，收到 `ok:true` 即完成）：' : '完整草稿：'),
    '```json',
    JSON.stringify({
      result: {
        request_id: requestId,
        event,
        ...(userThesis ? { userThesis } : {}),
        summary: {
          overall: '多级因果总论：核心前提 → 被替代链/崛起链分叉 → 低可替代性+强定价权关键环节 → 核心赢家/输家与情景估值弹性（80..800字）',
          horizonDays: horizon ?? 90,
          confidence: 'medium',
          confidenceRationale: '写明核心依据、关键前提及推翻信号（40..300字）',
        },
        premiseAudit: [
          ...(userThesis ? [{
            target: 'user',
            verdict: 'adopted',
            agentClaim: '用户判断前提摘要',
            ruling: '评价是否成立与边界',
            continuation: '顺推选股与产业链方向',
          }] : []),
          {
            target: 'politics',
            verdict: 'adopted | corrected | partially_adopted',
            agentClaim: '专家核心判断',
            ruling: '直评对错或纠偏依据',
            continuation: '采信/纠偏后的顺推结论',
          },
          {
            target: 'industry',
            verdict: 'adopted | corrected | partially_adopted',
            agentClaim: '产业专家核心判断',
            ruling: '是否挖透可替代性与定价权？补充/纠正点',
            continuation: '下钻高壁垒与定价权标的结论',
          },
          {
            target: 'adversarial',
            verdict: 'adopted | corrected | partially_adopted',
            agentClaim: '反方最强质疑',
            ruling: '哪条反例成立、哪条过于极端',
            continuation: '风险校准后的多空边界与定价区间',
          },
        ],
        bullish: [{
          ticker: '严格匹配扫描或全链列表代码',
          name: '公司全称',
          market: 'A',
          direction: 'bull',
          score: 82,
          confidence: 'medium',
          mechanism: '因果传导与量价利润增厚（60..140字）',
          moat: '低可替代性、认证/工艺壁垒与强定价权依据（60..140字）',
          priceRange: '情景测算：营收/利润弹性与未来3-12月潜在估值/股价空间如+20%~+35%（60..140字）',
          watch: '核心可核验订单/毛利指标',
          perspectives: ['industry'],
        }],
        bearish: [{
          ticker: '易被替代或承压的扫描/全链列表代码',
          name: '公司全称',
          market: 'A',
          direction: 'bear',
          score: -72,
          confidence: 'medium',
          mechanism: '替代流失或利润率挤压机理（60..140字）',
          moat: '壁垒低/可替代性强/议价弱依据（60..140字）',
          priceRange: '情景测算：盈利下修与未来3-12月潜在下行压力如-15%~-25%（60..140字）',
          watch: '份额/毛利率下行信号',
          perspectives: ['industry'],
        }],
        lowConfidence: lowConfidenceHypotheses,
        factChecks: [{
          claim: '客观事实或条件主张',
          status: 'reported | hypothetical | unverified | supported | disputed',
          citations: [{ sourceId: 'S1', quote: '逐字短引' }],
        }],
        verificationPlan: {
          question: '最关键的待核问题',
          source: '拟查机构/公告/数据口径',
          timing: '核查时点/触发条件',
          overturn: '足以推翻主判断并改仓的观测事实',
        },
        falsifiers: ['关键证伪观测条目（1..6条）'],
        openQuestions: ['尚待跟踪核实的细节'],
        dataGaps: ['当前公开材料尚未披露的范围'],
        disclaimers: ['情景与估值区间推演基于特定前提，仅供参考，不构成投资建议。'],
      },
    }, null, 2),
    '```',
    '',
    '关键校验边界：',
    '1. `bullish` 按 `score` 降序（均 > 0），`bearish` 按 `score` 升序（均 < 0），同一代码勿重复上榜；`perspectives` 可引 `industry`/`politics`/`history`/`adversarial`（禁引 `conspiracy`）。',
    '2. **所填 `ticker`、`name`、`market` 须严格匹配扫描及全链覆盖列表给出的公司信息（不要自创未展示代码）**！',
    '3. `summary.horizonDays` 为 **`' + (horizon ?? '90') + '`**（整数）；`factChecks` 若有 `S#`/`G#` 报道原文请据实引用；若未查到外部新闻，仅保留 1–2 条 `status:"hypothetical", citations:[]` 的简洁大白话假设前提（例如“假设……，若未落地则……”），**严禁写入 `"检索状态为 partial"`、`已读取原文 0 篇`、路透社索引等系统内部术语**！',
    deepMode ? '4. 单次定稿：`ok:true` 即完成收工！' : '4. 收到 `stage="review"` 与 `reviewTicket` 后按问题提交 `logicReview`，直至 `ok:true`。',
    cutoff ? '5. 历史回看截至日：' + cutoff + '，严禁使用晚于该日的资料。' : '',
    '',
    '【原始事件原文（请原样保留在 result.event）】',
    JSON.stringify({ event }),
    '',
    '【五位独立专家核心研判纪要（阶段 2 已冻结，未改写视角请勿重抄 perspectives）】',
    specialistPayloads,
  ].filter(Boolean).join('\n')
}
