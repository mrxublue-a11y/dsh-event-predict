import { defineTool } from '../dsl.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES } from '../../shared/contract.js'
import { researchCutoff } from '../../shared/cutoff.js'
import { perspectiveSourceRefs } from '../../shared/impact-periods.js'
import {
  PERSPECTIVE_META_KIND,
  PERSPECTIVE_TOOL,
  readLowConfidenceHypotheses,
  readPerspectiveHighlights,
  validatePerspectiveSubmission,
} from '../../shared/multi-agent.js'
import { requiresDeepDeduction } from '../../shared/logic-review.js'
import { preparePerspectiveCritique, requiresPerspectiveCritique } from '../../shared/perspective-critique.js'
import { prepareCompanyPeriods, perspectiveSourceProblems } from '../../shared/perspective-reasoning.js'
import { contradictedGovernance } from '../fact-review.js'
import { authorizedPerspectiveSession, expandScanUniverse } from '../industry-map.js'
import { SlError } from '../errors.js'

const fail = (message, code = 'EP_VALIDATION') => { throw new SlError(code, message) }

export const makeTool = (services) => defineTool({
  name: PERSPECTIVE_TOOL,
  description: '提交多智能体工作流中的单个独立视角分析结论。严格依据本轮冻结扫描证据推演，通过校验后立即结束该视角会话。',
  parameters: {
    perspective: {
      type: 'object',
      required: true,
      additionalProperties: true,
      description: '单一视角对象，须含 request_id、event、id、title、narrative、confidence、mechanisms、reasoning、critique、companyImpacts',
    },
    lowConfidenceHypotheses: {
      type: 'array',
      description: '仅 conspiracy 视角可附带的 1–3 条非主流可检验假说',
      items: { type: 'object', additionalProperties: true },
    },
    highlights: {
      type: 'object',
      additionalProperties: true,
      description: '供前端一句话预览与主裁决汇总的核心要点（headline 一句话总结 + keyClaims/falsifiers/openQuestions 数组）',
    },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        request_id: { type: 'string' },
        perspectiveId: { type: 'string', enum: PERSPECTIVE_IDS },
        perspective: { type: 'object', additionalProperties: true },
        lowConfidenceHypotheses: { type: 'array', items: { type: 'object', additionalProperties: true } },
        highlights: { type: 'object', additionalProperties: true },
      },
      required: ['ok', 'request_id', 'perspectiveId'],
    },
    presentationMeta: (_args, receipt) => ({
      kind: PERSPECTIVE_META_KIND,
      requestId: receipt.request_id,
      perspective: structuredClone(receipt.perspective),
      ...(receipt.lowConfidenceHypotheses?.length && {
        lowConfidenceHypotheses: structuredClone(receipt.lowConfidenceHypotheses),
      }),
      ...(receipt.highlights && { highlights: structuredClone(receipt.highlights) }),
    }),
    render: (_args, receipt) => [{
      type: 'text',
      text: '独立视角已通过校验并冻结：' + receipt.perspective.title + '（' + receipt.perspective.id + '），request_id=' + receipt.request_id,
    }],
  },
  execute: async ({ perspective: input, lowConfidenceHypotheses: rawHypotheses, highlights: rawHighlights }, exec) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      fail('perspective 必须是对象。')
    }
    const { request_id: requestId, event, id } = input
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(requestId)) {
      fail('perspective.request_id 不合法。')
    }
    if (typeof event !== 'string' || !event.trim() || event.length > 4000) {
      fail('perspective.event 必须是 1..4000 字符的原文。')
    }
    if (!PERSPECTIVE_IDS.includes(id)) {
      fail('perspective.id 必须是 politics/industry/history/conspiracy/adversarial 之一。')
    }

    const agentId = exec?.agent?.id
    if (typeof agentId === 'string' && agentId.startsWith('session-event-predict-') &&
        !authorizedPerspectiveSession(agentId, requestId, id)) {
      fail('独立视角结论须绑定对应视角与请求号的研究会话。')
    }

    const lowConfidenceHypotheses = readLowConfidenceHypotheses(rawHypotheses)
    if (lowConfidenceHypotheses === null) {
      fail('lowConfidenceHypotheses 格式不合法：每项须含 assumption、why、watch 与固定 note:"未证实，不进入公司排序"。')
    }
    const highlights = readPerspectiveHighlights(rawHighlights)
    if (highlights === null) {
      fail('highlights 仅支持 headline（一句总结字符串）以及 keyClaims、falsifiers、openQuestions 字符串数组。')
    }

    const requiresFactScan = /^ep-r[34]-(?:web|local)-/u.test(requestId)
    const isDeep = requiresDeepDeduction(requestId)
    const lookupArgs = { request_id: requestId, event }
    const frozenScan = services.snapshots?.lookupForPerspective?.(lookupArgs, exec, id) ??
      services.snapshots?.lookup?.(lookupArgs, exec)
    if (requiresFactScan && !frozenScan?.publicResearch) {
      fail('当前请求尚未冻结统一扫描证据，请等待阶段 1 扫描完成或检查请求号与事件原文是否完全一致。')
    }

    let cutoff = null
    try { cutoff = researchCutoff(event) } catch (error) { fail(error.message) }
    if (frozenScan && cutoff && frozenScan.researchCutoff !== cutoff) {
      fail('冻结扫描的资料截至日与当前事件不一致。', 'EP_CUTOFF')
    }

    const scan = frozenScan ?? await services.scan(event)
    const sanitizeReasoning = raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
      const out = { ...raw }
      for (const k of ['sourceRef', 'quote', 'difference', 'mechanism']) {
        if (out[k] === null || out[k] === '') delete out[k]
      }
      if (out.supportMode !== 'documented') {
        delete out.sourceRef
        delete out.quote
      }
      return out
    }
    const sanitizeCritique = raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
      const out = { ...raw }
      for (const k of ['sourceRef', 'sourceId']) if (out[k] === null || out[k] === '') delete out[k]
      return out
    }
    let normalized = {
      ...input,
      title: PERSPECTIVE_TITLES[id],
      reasoning: sanitizeReasoning(input.reasoning),
      ...(input.critique !== undefined && { critique: sanitizeCritique(input.critique) }),
    }
    const pool = expandScanUniverse(scan, isDeep)
    if (requiresPerspectiveCritique(requestId) && frozenScan) {
      const refs = perspectiveSourceRefs(frozenScan)
      const scopedScan = pool === scan.candidates ? frozenScan : { ...frozenScan, candidates: pool }
      const prepared = prepareCompanyPeriods({ request_id: requestId, perspectives: [normalized] }, scopedScan, refs, { deepMode: isDeep })
      normalized = prepared.perspectives[0]
      if (isDeep && id !== 'conspiracy' && normalized.reasoning?.supportMode !== 'insufficient' &&
          Array.isArray(input.companyImpacts) && input.companyImpacts.length > 0 && !normalized.companyImpacts?.length) {
        fail('companyImpacts 格式未能解析（' + (normalized.companyGap || '请检查字段') + '）。请确保每只扫描内股票包含 shortTerm 和 longTerm 对象，direction 严格填 "bull" / "bear" / "undetermined"，why 填 20–1500 字实质传导分析，citations 可填 []。')
      }
      normalized = { ...normalized, title: PERSPECTIVE_TITLES[id], critique: preparePerspectiveCritique(normalized, refs) }
    }

    const check = validatePerspectiveSubmission(normalized, { requestId, event, lowConfidenceHypotheses })
    if (!check.ok) fail('独立视角校验失败：' + check.errors.join('；'))

    const allowed = new Set(pool.flatMap(candidate =>
      [candidate, ...(scan.researchCutoff ? [] : candidate.otherListings ?? [])].map(row => row.ticker.toUpperCase())))
    for (const ticker of normalized.affectedTickers ?? []) {
      if (!allowed.has(ticker.toUpperCase())) {
        fail(PERSPECTIVE_TITLES[id] + ' 中的 ' + ticker + ' 不在本次冻结扫描的候选范围内。', 'EP_UNIVERSE')
      }
    }

    const disclosures = frozenScan?.governanceDisclosures ?? []
    const research = frozenScan?.publicResearch
    const sourceProblems = perspectiveSourceProblems([normalized], pool, disclosures, [],
      research?.documents, scan.researchCutoff ?? undefined, frozenScan?.precedents)
    if (sourceProblems.length) fail(sourceProblems.join('；'))

    const contradiction = contradictedGovernance({
      event, summary: { overall: normalized.narrative }, perspectives: [normalized], lowConfidence: lowConfidenceHypotheses,
    }, disclosures)
    if (contradiction) fail(contradiction)

    services.snapshots?.savePerspective?.(lookupArgs, exec, id, {
      perspective: normalized,
      ...(lowConfidenceHypotheses.length ? { lowConfidenceHypotheses } : {}),
      ...(highlights ? { highlights } : {}),
    })
    if (typeof agentId === 'string' && agentId.startsWith('session-event-predict-')) {
      exec.concludeTurn?.()
    }
    return {
      ok: true,
      request_id: requestId,
      perspectiveId: id,
      perspective: normalized,
      ...(lowConfidenceHypotheses.length ? { lowConfidenceHypotheses } : {}),
      ...(highlights ? { highlights } : {}),
    }
  },
})
