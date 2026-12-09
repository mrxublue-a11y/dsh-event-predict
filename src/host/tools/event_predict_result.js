import { defineTool } from '../dsl.js'
import { RESULT_TOOL, PERSPECTIVE_IDS, PERSPECTIVE_TITLES, canonicalMarket, validateSubmission, validateCompanyUniverse, mergePerspectivePatch } from '../../shared/contract.js'
import { computeEarningsBridge, computeImpactScore } from '../../shared/earnings-bridge.js'
import { CHAIN_STYLE_MAP, evaluateCompanyRegime } from '../../shared/regime-rules.js'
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

const enrichedReceipts = new WeakMap()

function enrichRowsWithRegime(rows, scan, companyChainByTicker, macroRegime) {
  if (!Array.isArray(rows)) return rows
  const fallbackChain = scan?.industries?.[0]?.id ?? null
  return rows.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row
    const ticker = typeof row.ticker === 'string' ? row.ticker.toUpperCase() : ''
    const chainId = companyChainByTicker.get(ticker) ??
      (typeof row.industry === 'string' && Object.hasOwn(CHAIN_STYLE_MAP, row.industry) ? row.industry : fallbackChain)
    const market = typeof row.market === 'string' ? canonicalMarket(row.market) : 'CN'
    const computed = evaluateCompanyRegime({ chainId, direction: row.direction, market, regime: macroRegime })
    return {
      ...row,
      regimeAlignment: computed.regimeAlignment,
      regimeReason: computed.regimeReason,
      multipleCap: computed.multipleCap,
      crowdedBeforeEvent: computed.crowdedBeforeEvent,
    }
  })
}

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
        unresolvedProblems: { type: 'array', items: { type: 'string' } },
        degraded: { type: 'object', additionalProperties: true },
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
      reasoningProtocol: receipt.reasoningProtocol || 'ep-r3', reviewTicket: receipt.reviewTicket,
      ...(receipt.researchCutoff ? { researchCutoff: receipt.researchCutoff } : {}),
    } : receipt?.stage === 'final' ? {
      ...structuredClone(receipt.report), reasoningProtocol: receipt.reasoningProtocol || 'ep-r3',
      ...(receipt.reviewTicket ? { reviewTicket: receipt.reviewTicket } : {}),
      ...(receipt.researchCutoff ? { researchCutoff: receipt.researchCutoff } : {}),
    } : ({
      ...(enrichedReceipts.get(receipt) ?? buildResultMeta(args.result)),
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
      '\n将下列原生对象中的 null 换成实际答案，直接用它作为工具参数。netDirection 选 undetermined/conditional/supported，recoveryBasis 选 unknown/sourced。只在确需改稿时增加 logicReview.changes。改视角时在 changes.perspectives 中按 id 只写要改的字段，未写字段（title/confidence/mechanisms 等）宿主沿用原稿。以 ok=true 的最终回执为准。\n' +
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
    const prepared = (needsReview || isDeep) && input.logicReview !== undefined ? review.prepare(input, exec) : null
    if (prepared?.previous) return terminal(prepared.previous)
    const submitted = prepared?.result ?? input
    const frozenScan = prepared ? prepared.frozenScan : services.snapshots?.lookup(submitted,exec)
    let result = submitted
    if (Object.hasOwn(result, 'macroRegime')) {
      const { macroRegime: _ignoredMacroRegime, ...withoutMacro } = result
      result = withoutMacro
    }
    if (!prepared) {
      const frozenPerspectives = services.snapshots?.getPerspectives?.(submitted, exec)
      if (frozenPerspectives && PERSPECTIVE_IDS.every(id => frozenPerspectives.has(id))) {
        const overrideSources = [
          ...(Array.isArray(submitted.perspectives) ? submitted.perspectives : []),
          ...(Array.isArray(submitted.perspectiveOverrides) ? submitted.perspectiveOverrides : []),
        ]
        // Every submitted lens is a patch over the frozen stage-2 lens (never a wholesale replacement).
        const overrides = new Map()
        for (const p of overrideSources) {
          if (p && typeof p === 'object' && !Array.isArray(p) && PERSPECTIVE_IDS.includes(p.id)) {
            overrides.set(p.id, { ...(overrides.get(p.id) ?? {}), ...p })
          }
        }
        {
          const mergedPerspectives = PERSPECTIVE_IDS.map(id => {
            const frozen = frozenPerspectives.get(id).perspective
            return overrides.has(id) ? mergePerspectivePatch(frozen, overrides.get(id)) : frozen
          })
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
        ...(Array.isArray(result.scenarioCandidates) ? { scenarioCandidates: normalizeDeepRows(result.scenarioCandidates) } : {}),
      }
    }
    function invalid(code, message, problems) {
      if (prepared) return terminal(review.reject(input, exec, code, message, problems))
      throw new SlError(code, message)
    }
    // The plugin never computes price outcomes, so a model-written priceRange is dropped
    // instead of being shown as if it were part of the report.
    for (const side of ['bullish', 'bearish', 'scenarioCandidates']) {
      if (!Array.isArray(result[side])) continue
      result = { ...result, [side]: result[side].map(row => row && typeof row === 'object' && !Array.isArray(row) && Object.hasOwn(row, 'priceRange')
        ? Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'priceRange'))
        : row) }
    }
    // Deterministically evaluate earningsBridge and structured impactTier scores before validation.
    for (const side of ['bullish', 'bearish']) {
      if (!Array.isArray(result[side])) continue
      const dir = side === 'bullish' ? 'bull' : 'bear'
      let computedAnyScore = false
      const nextRows = []
      for (const [idx, rawRow] of result[side].entries()) {
        if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
          nextRows.push(rawRow)
          continue
        }
        let row = rawRow
        if (row.earningsBridge !== undefined) {
          let bridge
          try {
            bridge = computeEarningsBridge(row.earningsBridge)
          } catch (err) {
            const msg = side + '[' + idx + '].earningsBridge 参数不合法：' + err.message
            return invalid('EP_VALIDATION', '结果校验失败：' + msg, [msg])
          }
          row = { ...row, earningsBridge: bridge }
        }
        const needsAutoScore = row.impactTier !== undefined || row.score === undefined || typeof row.score === 'string'
        if (needsAutoScore && (row.direction === dir || row.direction === undefined)) {
          row = { ...row, direction: row.direction ?? dir, score: computeImpactScore({ ...row, direction: row.direction ?? dir }) }
          computedAnyScore = true
        }
        nextRows.push(row)
      }
      if (computedAnyScore) {
        nextRows.sort((a, b) => dir === 'bull' ? (b?.score ?? 0) - (a?.score ?? 0) : (a?.score ?? 0) - (b?.score ?? 0))
      }
      result = { ...result, [side]: nextRows }
    }
    if (requiresPerspectiveCritique(result.request_id) && frozenScan && Array.isArray(result.perspectives)) {
      const refs = perspectiveSourceRefs(frozenScan)
      const scopedPool = expandScanUniverse(frozenScan, isDeep)
      const scopedScan = scopedPool === frozenScan.candidates ? frozenScan : { ...frozenScan, candidates: scopedPool }
      const preparedPeriods = prepareCompanyPeriods(result, scopedScan, refs, { deepMode: isDeep })
      result = preparedPeriods
      result.perspectives = result.perspectives.map(lens => Object.hasOwn(PERSPECTIVE_TITLES,lens?.id)
        ? {...lens,title:PERSPECTIVE_TITLES[lens.id],critique:preparePerspectiveCritique(lens,refs)} : lens)
    }
    const check = validateSubmission(result, frozenScan?.precedents)
    if (!check.ok) return invalid('EP_VALIDATION', '结果校验失败：' + check.errors.join('；'), check.errors)
    if (requiresFactScan && !frozenScan?.publicResearch) return invalid('EP_VALIDATION',
      '本次事实核验缺少同一请求和原题的扫描回执，请先扫描。', ['缺少冻结的资料清单'])
    const scan = frozenScan ?? await services.scan(result.event)
    const candidatePool = scan.candidates ?? []
    const expandedPool = expandScanUniverse(scan, true)
    const disclosures = frozenScan?.governanceDisclosures ?? []
    const governance = disclosures.length ? {governanceDisclosures: structuredClone(disclosures)} : {}
    const research = frozenScan?.publicResearch
    let facts = {}
    if (research && (needsReview || isDeep)) {
      const problem = reviewFactChecks(result.factChecks, frozenScan, result.event) || unsupportedDenial(result, frozenScan)
      if (problem) return invalid('EP_VALIDATION', problem, [problem])
      facts = {publicResearch: structuredClone(research), factChecks: structuredClone(result.factChecks)}
    }
    const lensPool = isDeep ? expandedPool : candidatePool
    const reasonSources = perspectiveSourceProblems(result.perspectives, lensPool, disclosures,
      [...result.bullish, ...result.bearish], research?.documents, scan.researchCutoff ?? undefined, frozenScan?.precedents)
    if (reasonSources.length) return invalid('EP_VALIDATION', reasonSources.join('；'), reasonSources)
    const contradiction = contradictedGovernance(result, disclosures)
    if (contradiction) return invalid('EP_VALIDATION', contradiction, [contradiction])
    const candidateCompanies = new Map(candidatePool.map(company => [company.ticker.toUpperCase(), company]))
    const expandedCompanies = new Map(expandedPool.map(company => [company.ticker.toUpperCase(), company]))
    // Other listings are named in the emitted scan, but its dated document belongs
    // to the representative ticker. Historical rankings need that ticker’s own filing.
    if (!scan.researchCutoff) {
      for (const candidate of candidatePool) {
        for (const listing of candidate.otherListings ?? []) {
          candidateCompanies.set(listing.ticker.toUpperCase(), { ...listing, industry: listing.industry ?? candidate.industry })
          expandedCompanies.set(listing.ticker.toUpperCase(), { ...listing, industry: listing.industry ?? candidate.industry })
        }
      }
      for (const company of expandedPool) {
        for (const listing of company.otherListings ?? []) {
          if (!expandedCompanies.has(listing.ticker.toUpperCase())) {
            expandedCompanies.set(listing.ticker.toUpperCase(), { ...listing, industry: listing.industry ?? company.industry })
          }
        }
      }
    }
    const missing = validateCompanyUniverse(result, candidateCompanies, expandedCompanies)
    if (missing.length) return invalid('EP_UNIVERSE', '本次扫描的展示候选校验失败：' + missing.join('、'), missing)
    const issuers = new Map(candidatePool.map(candidate => [candidate.ticker.toUpperCase(), candidate]))
    for (const row of [...result.bullish, ...result.bearish]) {
      if (!row.evidence?.length) continue
      const ticker = row.ticker.toUpperCase()
      const issuer = issuers.get(ticker) ?? candidatePool.find(candidate =>
        candidate.otherListings?.some(listing => listing.ticker.toUpperCase() === ticker))
      const anchors = result.logicReview?.companyExposures
      const companyAnchor = Array.isArray(anchors) ? anchors.find(item => item.ticker?.trim().toUpperCase() === ticker)?.exposureAnchor :
        result.logicReview?.exposureAnchor
      for (const [index, entry] of row.evidence.entries()) {
        const identityProblem = scan.researchCutoff ? historicalEvidenceProblem(entry, issuer, issuers) : currentEvidenceProblem(entry, issuer, issuers)
        const anchor = typeof companyAnchor === 'string' && entry.detail.includes(companyAnchor) ? companyAnchor : undefined
        const problem = identityProblem || (requiresPerspectiveReasoning(result.request_id) && exposureExcerptProblem(entry, issuer, anchor, needsReview || isDeep))
        if (problem) return invalid('EP_VALIDATION', row.ticker + ' 第 ' + (index + 1) + ' 条引文：' + problem, [row.ticker + '：' + problem])
      }
    }

    // Issue review tickets from the raw validated draft (preserving frozenScan semantics and compact patch digest parity),
    // then deterministically inject macro regime and overwrite company regime fields for final / legacy receipts.
    if (isDeep) {
      const hasFormalRankings = (result.bullish?.length || 0) + (result.bearish?.length || 0) > 0
      if (!prepared && hasFormalRankings) {
        return terminal(review.issue(result, exec, scan.researchCutoff, frozenScan))
      }
      if (prepared) {
        const problems = logicReviewSourceProblems(result, candidatePool)
        if (problems.length) return invalid('EP_VALIDATION', problems.join('；'), problems)
      }
    } else if (needsReview) {
      if (!prepared) return terminal(review.issue(result, exec, scan.researchCutoff, frozenScan))
      const problems = logicReviewSourceProblems(result, candidatePool)
      if (problems.length) return invalid('EP_VALIDATION', problems.join('；'), problems)
    }

    const macroRegime = scan.macroRegime !== undefined ? (scan.macroRegime ? structuredClone(scan.macroRegime) : null) : null
    const companyChainByTicker = new Map()
    for (const [key, item] of expandedCompanies.entries()) {
      if (item?.industry) companyChainByTicker.set(key, item.industry)
    }
    result = {
      ...result,
      macroRegime,
      bullish: enrichRowsWithRegime(result.bullish, scan, companyChainByTicker, macroRegime),
      bearish: enrichRowsWithRegime(result.bearish, scan, companyChainByTicker, macroRegime),
      ...(Array.isArray(result.scenarioCandidates)
        ? { scenarioCandidates: enrichRowsWithRegime(result.scenarioCandidates, scan, companyChainByTicker, macroRegime) }
        : {}),
    }

    if (isDeep) {
      if (prepared) {
        return terminal(review.finish(result, exec, prepared.digest, {
          ok: true, stage: 'final', request_id: result.request_id,
          reviewTicket: result.logicReview.ticket, reasoningProtocol: 'ep-r4', ...governance,
          report: { ...buildResultMeta(result), ...governance, ...facts, ...(frozenScan?.industryMap && { industryMap: frozenScan.industryMap }) },
          ...(scan.researchCutoff ? { researchCutoff: scan.researchCutoff } : {}),
        }))
      }
      return terminal({
        ok: true, stage: 'final', request_id: result.request_id, reasoningProtocol: 'ep-r4', ...governance,
        report: { ...buildResultMeta(result), ...governance, ...facts, ...(frozenScan?.industryMap && { industryMap: frozenScan.industryMap }) },
        ...(scan.researchCutoff ? { researchCutoff: scan.researchCutoff } : {}),
      })
    }
    if (needsReview) {
      return terminal(review.finish(result, exec, prepared.digest, { ok: true, stage: 'final', request_id: result.request_id,
        reviewTicket: result.logicReview.ticket, reasoningProtocol: 'ep-r3', ...governance, report: { ...buildResultMeta(result), ...governance, ...facts, ...(frozenScan?.industryMap && { industryMap:frozenScan.industryMap }) },
        ...(scan.researchCutoff ? { researchCutoff: scan.researchCutoff } : {}) }))
    }
    const legacyReceipt = { ok: true, request_id: result.request_id, ...governance,
      ...(scan.researchCutoff ? { researchCutoff: scan.researchCutoff } : {}),
      ...(requiresPerspectiveReasoning(result.request_id) ? { reasoningProtocol: 'ep-r2' } : {}),
      ...(frozenScan?.industryMap && {report:{industryMap:frozenScan.industryMap}}) }
    enrichedReceipts.set(legacyReceipt, buildResultMeta(result))
    return legacyReceipt
  },
})
