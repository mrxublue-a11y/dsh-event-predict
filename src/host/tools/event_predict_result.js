import { defineTool } from '../dsl.js'
import { RESULT_TOOL, PERSPECTIVE_IDS, PERSPECTIVE_TITLES, validateSubmission, validateCompanyUniverse } from '../../shared/contract.js'
import { perspectiveSourceProblems, prepareCompanyPeriods, requiresPerspectiveReasoning } from '../../shared/perspective-reasoning.js'
import { preparePerspectiveCritique, requiresPerspectiveCritique } from '../../shared/perspective-critique.js'
import { perspectiveSourceRefs } from '../../shared/impact-periods.js'
import { buildResultMeta } from '../../core/meta.js'
import { SlError } from '../errors.js'
import { currentEvidenceProblem, exposureExcerptProblem, historicalEvidenceProblem } from '../historical-evidence.js'
import { logicReviewSourceProblems, requiresDeepDeduction, requiresLogicReview } from '../../shared/logic-review.js'
import { createReportReview } from '../report-review.js'
import { expandScanUniverse } from '../industry-map.js'
import { unpackResultArguments } from '../../shared/result-arguments.js'

import { contradictedGovernance, reviewFactChecks, unsupportedDenial } from '../fact-review.js'

export const makeTool = (services, review = createReportReview()) => defineTool({
  name: RESULT_TOOL,
  normalizeArguments: unpackResultArguments,
  description: '提交事件分析。五视角结论、判断依据和反证属于主体；争点卡或公司期限无法完整填报时写明缺口。草稿取得票据后提交复核，以 ok:true 为最终签收。',
  parameters: {
    result: { type: 'object', required: true, additionalProperties: true, description: '完整结果对象，须含 request_id' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        request_id: { type: 'string' },
        researchCutoff: { type: 'string' },
        reasoningProtocol: { type: 'string', enum: ['ep-r2', 'ep-r3', 'ep-r4'] },
        stage: { type: 'string', enum: ['review', 'final', 'unresolved'] },
        kind: { type: 'string', enum: ['event-predict/unresolved@1'] },
        reason: { type: 'string' },
        reviewTicket: { type: 'string' },
        questions: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, prompt: { type: 'string' } }, required: ['id','prompt'] } },
        report: { type: 'object', additionalProperties: true },
        governanceDisclosures: { type: 'array', items: { type: 'object', additionalProperties: true } },
      },
      required: ['ok', 'request_id'],
    },
    presentationMeta: (args, receipt) => receipt?.stage === 'unresolved' ? {
      ...receipt, requestId: receipt.request_id,
    } : receipt?.stage === 'review' ? {
      kind: 'event-predict/review@1', stage: 'review', requestId: receipt.request_id, request_id: receipt.request_id,
      reasoningProtocol: 'ep-r3', reviewTicket: receipt.reviewTicket,
      ...(receipt.researchCutoff ? { researchCutoff: receipt.researchCutoff } : {}),
    } : receipt?.stage === 'final' ? {
      ...structuredClone(receipt.report), reasoningProtocol: receipt.reasoningProtocol || 'ep-r3',
      ...(receipt.reviewTicket ? { reviewTicket: receipt.reviewTicket } : {}),
      ...(receipt.researchCutoff ? { researchCutoff: receipt.researchCutoff } : {}),
    } : ({
      ...buildResultMeta(args.result),
      ...(receipt?.report?.industryMap && {industryMap:receipt.report.industryMap}),
      ...(receipt?.governanceDisclosures && {governanceDisclosures:receipt.governanceDisclosures}),
      ...(receipt?.researchCutoff ? { researchCutoff: receipt.researchCutoff } : {}),
      ...(receipt?.reasoningProtocol === 'ep-r2' ? { reasoningProtocol: 'ep-r2' } : {}),
    }),
    render: (args, v) => [{ type: 'text', text: v.stage === 'unresolved'
      ? '本轮复核已终止，未发布报告。' + v.reason + '\n请结束本次推演，不再尝试提交这张票据。'
      : v.stage === 'review' ?
      '草稿已收，尚待复核。ok=false，stage=review，request_id=' + v.request_id + '，reviewTicket=' + v.reviewTicket + '\n' +
      v.questions.map(question => question.id + '：' + question.prompt).join('\n') +
      '\n将下列原生对象中的 null 换成实际答案，直接用它作为工具参数。netDirection 选 undetermined/conditional/supported，recoveryBasis 选 unknown/sourced。只在确需改稿时增加 logicReview.changes。单个视角可按 id 给完整新值。以 ok=true 的最终回执为准。\n' +
      JSON.stringify({ result: { request_id: v.request_id, event: args.result.event, logicReview: { ticket: v.reviewTicket,
        netDirection: null, upside: null, downside: null, netTest: null, recoveryBasis: null,
        recoveryTest: null, carryover: null, samePremiseFalsifier: null } } }) :
      '事件预测结果已通过本地校验并回执，request_id=' + v.request_id }],
  },
  execute: async ({ result: input }, exec) => {
    if (Object.hasOwn(input,'industryMap')) throw new SlError('EP_VALIDATION', '产业链图谱由本次扫描生成，无需在报告中提交。')
    if (Object.hasOwn(input,'governanceDisclosures')) throw new SlError('EP_VALIDATION', '人事披露由本次扫描提供，请引用已读原文，无需自行提交治理材料清单。')
    if (Object.hasOwn(input, 'publicResearch')) throw new SlError('EP_VALIDATION', '公开材料清单来自本轮扫描；请仅在 factChecks 引用 S# 或 G#。')
    const requiresFactScan = /^ep-r[34]-(?:web|local)-/u.test(input.request_id)
    const boundSession = /^session-event-predict-ep-r[34]-(?:web|local)-/u.test(exec?.agent?.id)
    if ((requiresFactScan || boundSession) && exec?.agent?.id !== 'session-event-predict-' + input.request_id) {
      throw new SlError('EP_VALIDATION', '公开资料核验须绑定实际执行本次请求的研究会话。')
    }
    const needsReview = requiresLogicReview(input.request_id)
    const isDeep = requiresDeepDeduction(input.request_id)
    function terminal(receipt) {
      if ((receipt?.stage === 'final' || receipt?.stage === 'unresolved') &&
          typeof exec?.agent?.id === 'string' && exec.agent.id.startsWith('session-event-predict-')) {
        exec.concludeTurn?.()
      }
      return receipt
    }
    const prepared = needsReview && input.logicReview !== undefined ? review.prepare(input, exec) : null
    if (prepared?.previous) return terminal(prepared.previous)
    const submitted = prepared?.result ?? input
    const frozenScan = prepared ? prepared.frozenScan : services.snapshots?.lookup(submitted,exec)
    let result = submitted
    if (!prepared) {
      const frozenPerspectives = services.snapshots?.getPerspectives?.(submitted, exec)
      if (frozenPerspectives && PERSPECTIVE_IDS.every(id => frozenPerspectives.has(id))) {
        const overrideSources = [
          ...(Array.isArray(submitted.perspectives) ? submitted.perspectives : []),
          ...(Array.isArray(submitted.perspectiveOverrides) ? submitted.perspectiveOverrides : []),
        ]
        const omitOrEmpty = !Array.isArray(submitted.perspectives) || !submitted.perspectives.length
        const overrides = new Map(
          overrideSources
            .filter(p => PERSPECTIVE_IDS.includes(p?.id) && p.narrative && p.critique && p.reasoning)
            .map(p => [p.id, p])
        )
        if (omitOrEmpty || overrides.size < PERSPECTIVE_IDS.length || Array.isArray(submitted.perspectiveOverrides)) {
          const mergedPerspectives = PERSPECTIVE_IDS.map(id => overrides.get(id) ?? frozenPerspectives.get(id).perspective)
          const savedHypotheses = frozenPerspectives.get('conspiracy')?.lowConfidenceHypotheses
          const { perspectiveOverrides: _ignoredOverrides, ...rest } = result
          result = {
            ...rest,
            perspectives: mergedPerspectives,
            ...((!Array.isArray(result.lowConfidence) || !result.lowConfidence.length) && savedHypotheses?.length
              ? { lowConfidence: savedHypotheses }
              : {}),
          }
        }
      }
    }
    if (isDeep) {
      const normalizeDeepRows = rows => Array.isArray(rows)
        ? rows.map(row => row && typeof row === 'object' && !Array.isArray(row) &&
            (!Array.isArray(row.perspectives) || !row.perspectives.length)
            ? { ...row, perspectives: ['industry'] }
            : row)
        : rows
      result = {
        ...result,
        bullish: normalizeDeepRows(result.bullish),
        bearish: normalizeDeepRows(result.bearish),
      }
    }
    if (requiresPerspectiveCritique(result.request_id) && frozenScan && Array.isArray(result.perspectives)) {
      const refs = perspectiveSourceRefs(frozenScan)
      const scopedPool = expandScanUniverse(frozenScan, isDeep)
      const scopedScan = scopedPool === frozenScan.candidates ? frozenScan : { ...frozenScan, candidates: scopedPool }
      const prepared = prepareCompanyPeriods(result, scopedScan, refs, { deepMode: isDeep })
      result = prepared
      result.perspectives = result.perspectives.map(lens => Object.hasOwn(PERSPECTIVE_TITLES,lens?.id)
        ? {...lens,title:PERSPECTIVE_TITLES[lens.id],critique:preparePerspectiveCritique(lens,refs)} : lens)
    }
    function invalid(code, message, problems) {
      if (prepared) return terminal(review.reject(input, exec, code, message, problems))
      throw new SlError(code, message)
    }
    const check = validateSubmission(result, frozenScan?.precedents)
    if (!check.ok) return invalid('EP_VALIDATION', '结果校验失败：' + check.errors.join('；'), check.errors)
    if (requiresFactScan && !frozenScan?.publicResearch) return invalid('EP_VALIDATION',
      '本次事实核验缺少同一请求和原题的扫描回执，请先扫描。', ['缺少冻结的资料清单'])
    const scan = frozenScan ?? await services.scan(result.event)
    const pool = expandScanUniverse(scan, isDeep)
    const disclosures = frozenScan?.governanceDisclosures ?? []
    const governance = disclosures.length ? {governanceDisclosures: structuredClone(disclosures)} : {}
    const research = frozenScan?.publicResearch
    let facts = {}
    if (research && (needsReview || isDeep)) {
      const problem = reviewFactChecks(result.factChecks, frozenScan, result.event) || unsupportedDenial(result, frozenScan)
      if (problem) return invalid('EP_VALIDATION', problem, [problem])
      facts = {publicResearch: structuredClone(research), factChecks: structuredClone(result.factChecks)}
    }
    const reasonSources = perspectiveSourceProblems(result.perspectives, pool, disclosures,
      [...result.bullish, ...result.bearish], research?.documents, scan.researchCutoff ?? undefined, frozenScan?.precedents)
    if (reasonSources.length) return invalid('EP_VALIDATION', reasonSources.join('；'), reasonSources)
    const contradiction = contradictedGovernance(result, disclosures)
    if (contradiction) return invalid('EP_VALIDATION', contradiction, [contradiction])
    const companies = new Map(pool.map(company => [company.ticker.toUpperCase(), company]))
    // Other listings are named in the emitted scan, but its dated document belongs
    // to the representative ticker. Historical rankings need that ticker’s own filing.
    if (!scan.researchCutoff) {
      for (const candidate of pool) {
        for (const listing of candidate.otherListings ?? []) companies.set(listing.ticker.toUpperCase(), listing)
      }
    }
    const missing = validateCompanyUniverse(result, companies)
    if (missing.length) return invalid('EP_UNIVERSE', '本次扫描的展示候选校验失败：' + missing.join('、'), missing)
    const issuers = new Map(pool.map(candidate => [candidate.ticker.toUpperCase(), candidate]))
    for (const row of [...result.bullish, ...result.bearish]) {
      if (!row.evidence?.length) continue
      const ticker = row.ticker.toUpperCase()
      const issuer = issuers.get(ticker) ?? scan.candidates.find(candidate =>
        candidate.otherListings?.some(listing => listing.ticker.toUpperCase() === ticker))
      const anchors = result.logicReview?.companyExposures
      const companyAnchor = Array.isArray(anchors) ? anchors.find(item => item.ticker?.trim().toUpperCase() === ticker)?.exposureAnchor :
        result.logicReview?.exposureAnchor
      for (const [index, entry] of row.evidence.entries()) {
        const identityProblem = scan.researchCutoff ? historicalEvidenceProblem(entry, issuer, issuers) : currentEvidenceProblem(entry, issuer, issuers)
        const anchor = typeof companyAnchor === 'string' && entry.detail.includes(companyAnchor) ? companyAnchor : undefined
        const problem = identityProblem || (requiresPerspectiveReasoning(result.request_id) && exposureExcerptProblem(entry, issuer, anchor, needsReview))
        if (problem) return invalid('EP_VALIDATION', row.ticker + ' 第 ' + (index + 1) + ' 条引文：' + problem, [row.ticker + '：' + problem])
      }
    }
    if (isDeep) {
      return terminal({
        ok: true, stage: 'final', request_id: result.request_id, reasoningProtocol: 'ep-r4', ...governance,
        report: { ...buildResultMeta(result), ...governance, ...facts, ...(frozenScan?.industryMap && { industryMap: frozenScan.industryMap }) },
        ...(scan.researchCutoff ? { researchCutoff: scan.researchCutoff } : {}),
      })
    }
    if (needsReview) {
      if (!prepared) return terminal(review.issue(result, exec, scan.researchCutoff, frozenScan))
      const problems = logicReviewSourceProblems(result, scan.candidates)
      if (problems.length) return invalid('EP_VALIDATION', problems.join('；'), problems)
      return terminal(review.finish(result, exec, prepared.digest, { ok: true, stage: 'final', request_id: result.request_id,
        reviewTicket: result.logicReview.ticket, reasoningProtocol: 'ep-r3', ...governance, report: { ...buildResultMeta(result), ...governance, ...facts, ...(frozenScan?.industryMap && { industryMap:frozenScan.industryMap }) },
        ...(scan.researchCutoff ? { researchCutoff: scan.researchCutoff } : {}) }))
    }
    return { ok: true, request_id: result.request_id, ...governance,
      ...(scan.researchCutoff ? { researchCutoff: scan.researchCutoff } : {}),
      ...(requiresPerspectiveReasoning(result.request_id) ? { reasoningProtocol: 'ep-r2' } : {}),
      ...(frozenScan?.industryMap && {report:{industryMap:frozenScan.industryMap}}) }
  },
})
