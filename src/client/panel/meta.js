import { RESULT_META_KIND, readPremiseAudit, readVerificationPlan, validateResult } from '../../shared/contract.js'
import { readEarningsBridge } from '../../shared/earnings-bridge.js'
import { readMacroRegime } from '../../shared/regime-rules.js'
import { readIndustryMap } from '../../shared/industry-map.js'
import { readPublicResearch, readFactChecks, publicRequestMode } from './public-research.js'
import { readGovernanceDisclosures } from './governance-disclosures.js'
import { readPerspectiveCompanyImpacts, readPerspectiveReasoning } from '../../shared/perspective-reasoning.js'
import { readPerspectiveCritique } from '../../shared/perspective-critique.js'
import { readLogicReview, requiresDeepDeduction, requiresLogicReview } from '../../shared/logic-review.js'

const resultCompanyFields = [
  'ticker', 'name', 'market', 'industry', 'segment', 'direction', 'score',
  'mechanism', 'moat', 'priceRange', 'impactTier', 'watch', 'perspectives', 'needsVerify', 'verifyReason', 'confidence',
  'shockType', 'regimeNote', 'regimeAlignment', 'regimeReason', 'multipleCap', 'crowdedBeforeEvent',
]

const scenarioCompanyFields = [
  'ticker', 'name', 'market', 'industry', 'segment', 'direction',
  'mechanism', 'watch', 'perspectives',
  'shockType', 'regimeNote', 'regimeAlignment', 'regimeReason', 'multipleCap', 'crowdedBeforeEvent',
]

function copyResultFields(source, fields) {
  const copy = {}
  for (const key of fields) {
    const value = source[key]
    if (value !== undefined) copy[key] = Array.isArray(value) ? [...value] : value
  }
  return copy
}

function copyCompany(row) {
  const company = copyResultFields(row, resultCompanyFields)
  if (row.earningsBridge !== undefined) {
    const bridge = readEarningsBridge(row.earningsBridge)
    if (bridge) company.earningsBridge = bridge
  }
  if (row.evidence) company.evidence = row.evidence.map(item => copyResultFields(item, ['source', 'date', 'detail', 'scope', 'url', 'locator']))
  return company
}

function copyScenarioCompany(row) {
  return copyResultFields(row, scenarioCompanyFields)
}

export function readResultMeta(meta, requestId) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta) || meta.kind !== RESULT_META_KIND) return null
  const id = meta.requestId ?? meta.request_id
  if (id !== requestId || (meta.requestId !== undefined && meta.requestId !== id) ||
      (meta.request_id !== undefined && meta.request_id !== id)) return null

  // The presentation receipt uses requestId while the shared schema validates request_id.
  try {
    if (!validateResult({ ...meta, request_id: id }).ok) return null
  } catch {
    return null
  }
  const textLists = [meta.falsifiers, meta.openQuestions, meta.dataGaps, meta.disclaimers]
  for (const p of meta.perspectives) {
    textLists.push(p.mechanisms, p.affectedTickers)
    if (p.id === 'conspiracy' && p.affectedTickers?.length) return null
  }
  for (const row of [...meta.bullish, ...meta.bearish]) {
    textLists.push(row.perspectives, row.evidence)
    if (row.needsVerify && !row.verifyReason) return null
  }
  for (const row of meta.scenarioCandidates ?? []) {
    textLists.push(row.perspectives)
  }
  // Array.every/some in the shared validator skip holes; a receipt must contain actual values.
  if (textLists.some(list => list !== undefined && (!Array.isArray(list) || list.includes(undefined)))) return null

  const industryMap = readIndustryMap(meta.industryMap, { requestId, event: meta.event, researchCutoff: meta.researchCutoff ?? null })
  const governanceDisclosures = readGovernanceDisclosures(meta.governanceDisclosures, meta.event, meta.researchCutoff, !!publicRequestMode(requestId))
  const publicResearch = readPublicResearch(meta.publicResearch, meta.event, meta.researchCutoff, requestId)
  const factChecks = readFactChecks(meta.factChecks, publicResearch, governanceDisclosures)
  if (publicRequestMode(requestId) && (!publicResearch || !factChecks)) return null
  const verificationPlan = readVerificationPlan(meta.verificationPlan)
  const premiseAudit = readPremiseAudit(meta.premiseAudit)
  const userThesis = typeof meta.userThesis === 'string' && meta.userThesis.trim() ? meta.userThesis.trim() : ''
  const logicReview = ((requiresLogicReview(id) && meta.reasoningProtocol === 'ep-r3') ||
    (requiresDeepDeduction(id) && meta.reasoningProtocol === 'ep-r4')) && meta.logicReview
    ? readLogicReview(meta.logicReview) : null
  const macroRegime = meta.macroRegime === null ? null : readMacroRegime(meta.macroRegime)
  return {
    kind: RESULT_META_KIND,
    requestId: id,
    ...(publicResearch && factChecks ? { publicResearch, factChecks } : {}),
    ...(industryMap ? { industryMap } : {}),
    ...(meta.macroRegime !== undefined ? { macroRegime } : {}),
    ...(governanceDisclosures.length ? { governanceDisclosures } : {}),
    event: meta.event,
    ...(userThesis ? { userThesis } : {}),
    summary: copyResultFields(meta.summary, ['overall', 'horizonDays', 'confidence', 'confidenceRationale']),
    ...(premiseAudit ? { premiseAudit } : {}),
    perspectives: meta.perspectives.map(p => {
      const copy = copyResultFields(p, ['id', 'title', 'narrative', 'confidence', 'mechanisms', 'affectedTickers'])
      const reasoning = readPerspectiveReasoning(p.reasoning)
      if (reasoning) copy.reasoning = reasoning
      const critique = readPerspectiveCritique(p.critique)
      if (critique) copy.critique = critique
      return { ...copy, ...readPerspectiveCompanyImpacts(p) }
    }),
    bullish: meta.bullish.map(copyCompany),
    bearish: meta.bearish.map(copyCompany),
    ...(Array.isArray(meta.scenarioCandidates) ? { scenarioCandidates: meta.scenarioCandidates.map(copyScenarioCompany) } : {}),
    lowConfidence: meta.lowConfidence.map(item => copyResultFields(item, ['assumption', 'why', 'watch', 'note'])),
    falsifiers: [...meta.falsifiers],
    openQuestions: [...meta.openQuestions],
    ...(verificationPlan ? { verificationPlan } : {}),
    ...(logicReview ? { logicReview } : {}),
    dataGaps: [...meta.dataGaps],
    disclaimers: [...meta.disclaimers],
  }
}
