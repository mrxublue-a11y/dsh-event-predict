import { RESULT_META_KIND, canonicalMarket, readPremiseAudit, readVerificationPlan } from '../shared/contract.js'

import { readLogicReview, requiresLogicReview } from '../shared/logic-review.js'
import { readPerspectiveCompanyImpacts, readPerspectiveReasoning } from '../shared/perspective-reasoning.js'
import { readPerspectiveCritique } from '../shared/perspective-critique.js'

function rankedCompany(company) {
  const { ticker, name, direction, score, mechanism } = company
  const row = { ticker, name, direction, score, mechanism }
  if (company.market !== undefined) row.market = canonicalMarket(company.market)
  for (const key of ['industry', 'segment', 'watch', 'moat', 'priceRange', 'perspectives', 'needsVerify', 'verifyReason', 'confidence']) {
    if (company[key] !== undefined) row[key] = company[key]
  }
  if (company.evidence !== undefined) row.evidence = company.evidence.map(entry => {
    const { source, date, detail } = entry
    const citation = { source, date, detail }
    for (const key of ['scope', 'url', 'locator']) if (entry[key] !== undefined) citation[key] = entry[key]
    return citation
  })
  return row
}

export function buildResultMeta(result) {
  const { overall, horizonDays, confidence } = result.summary
  const verificationPlan = readVerificationPlan(result.verificationPlan)
  const premiseAudit = readPremiseAudit(result.premiseAudit)
  const logicReview = requiresLogicReview(result.request_id) ? readLogicReview(result.logicReview) : null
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
