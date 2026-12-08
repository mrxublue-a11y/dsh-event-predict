import { RESULT_META_KIND, canonicalMarket, readPremiseAudit, readVerificationPlan } from '../shared/contract.js'
import { readEarningsBridge } from '../shared/earnings-bridge.js'
import { readMacroRegime } from '../shared/regime-rules.js'
import { readLogicReview, requiresDeepDeduction, requiresLogicReview } from '../shared/logic-review.js'
import { readPerspectiveCompanyImpacts, readPerspectiveReasoning } from '../shared/perspective-reasoning.js'
import { readPerspectiveCritique } from '../shared/perspective-critique.js'

function copyRegimeFields(source, target) {
  for (const key of ['shockType', 'regimeNote', 'regimeAlignment', 'regimeReason', 'multipleCap', 'crowdedBeforeEvent']) {
    if (source[key] !== undefined) target[key] = source[key]
  }
}

function rankedCompany(company) {
  const { ticker, name, direction, score, mechanism } = company
  const row = { ticker, name, direction, score, mechanism }
  if (company.market !== undefined) row.market = canonicalMarket(company.market)
  for (const key of ['industry', 'segment', 'watch', 'moat', 'priceRange', 'impactTier', 'perspectives', 'needsVerify', 'verifyReason', 'confidence']) {
    if (company[key] !== undefined) row[key] = company[key]
  }
  copyRegimeFields(company, row)
  if (company.earningsBridge !== undefined) {
    const bridge = readEarningsBridge(company.earningsBridge)
    if (bridge) row.earningsBridge = bridge
  }
  if (company.evidence !== undefined) row.evidence = company.evidence.map(entry => {
    const { source, date, detail } = entry
    const citation = { source, date, detail }
    for (const key of ['scope', 'url', 'locator']) if (entry[key] !== undefined) citation[key] = entry[key]
    return citation
  })
  return row
}

function scenarioCompany(company) {
  const { ticker, name, direction, mechanism } = company
  const row = { ticker, name, direction, mechanism }
  if (company.market !== undefined) row.market = canonicalMarket(company.market)
  for (const key of ['industry', 'segment', 'watch', 'perspectives']) {
    if (company[key] !== undefined) row[key] = company[key]
  }
  copyRegimeFields(company, row)
  return row
}

export function buildResultMeta(result) {
  const { overall, horizonDays, confidence } = result.summary
  const verificationPlan = readVerificationPlan(result.verificationPlan)
  const premiseAudit = readPremiseAudit(result.premiseAudit)
  const logicReview = (requiresLogicReview(result.request_id) || requiresDeepDeduction(result.request_id)) && result.logicReview
    ? readLogicReview(result.logicReview) : null
  const macroRegime = result.macroRegime === null ? null : readMacroRegime(result.macroRegime)
  const perspectives = result.perspectives.map(p => {
    if (p.id === 'conspiracy' && (p.affectedTickers?.length || p.mechanisms?.length || p.confidence !== 'low')) {
      return { id: p.id, title: p.title, narrative: '未证实假设见下方列表。', confidence: 'low', mechanisms: [], affectedTickers: [] }
    }
    const reasoning = readPerspectiveReasoning(p.reasoning)
    const critique = readPerspectiveCritique(p.critique)
    return {
      ...(reasoning ? { reasoning } : {}),
      ...(critique ? { critique } : {}),
      ...readPerspectiveCompanyImpacts(p),
      id: p.id,
      title: p.title,
      narrative: p.narrative,
      confidence: p.confidence,
      mechanisms: Array.isArray(p.mechanisms) ? p.mechanisms : [],
      affectedTickers: p.affectedTickers ?? [],
    }
  })
  return {
    kind: RESULT_META_KIND,
    ...(logicReview ? { logicReview } : {}),
    request_id: result.request_id,
    requestId: result.request_id,
    event: result.event,
    summary: result.summary.confidenceRationale === undefined ? { overall, horizonDays, confidence } :
      { overall, horizonDays, confidence, confidenceRationale: result.summary.confidenceRationale },
    perspectives,
    bullish: result.bullish.map(rankedCompany),
    bearish: result.bearish.map(rankedCompany),
    ...(Array.isArray(result.scenarioCandidates) ? { scenarioCandidates: result.scenarioCandidates.map(scenarioCompany) } : {}),
    ...(result.macroRegime !== undefined ? { macroRegime } : {}),
    lowConfidence: result.lowConfidence.map(({ assumption, why, watch, note }) => ({ assumption, why, watch, note })),
    falsifiers: result.falsifiers,
    openQuestions: result.openQuestions,
    ...(verificationPlan ? { verificationPlan } : {}),
    ...(premiseAudit ? { premiseAudit } : {}),
    ...(typeof result.userThesis === 'string' && result.userThesis.trim() ? { userThesis: result.userThesis.trim() } : {}),
    dataGaps: result.dataGaps,
    disclaimers: result.disclaimers,
  }
}
