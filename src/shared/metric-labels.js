// One vocabulary for the two numbers a reader needs:
//   影响强度 — how hard the event hits a company's business (强/中/弱; the −100..+100
//             score is only shown in the detail table). It is not a price move.
//   证据支持度 — how well the material supports the call (高/中/低; 0–100 per horizon).
//             It is not a probability or a hit rate.
export const IMPACT_NAME = '影响强度'
export const EVIDENCE_NAME = '证据支持度'
export const EVIDENCE_LEVELS = { high: '高', medium: '中', low: '低' }

export function evidenceLevel(confidence) {
  return EVIDENCE_LEVELS[confidence] || '未评定'
}

// Short chip text, e.g. 证据高 / 证据未评定
export function evidenceChip(confidence) {
  return '证据' + evidenceLevel(confidence)
}

// e.g. 证据支持度 62/100 / 证据支持度 待评定
export function evidenceIndexText(index, { withName = true } = {}) {
  const value = Number.isFinite(index) ? index + '/100' : '待评定'
  return withName ? EVIDENCE_NAME + ' ' + value : value
}

// e.g. 影响强 / 影响中 / 影响弱
export function impactChip(tier) {
  return tier ? '影响' + tier : ''
}

export const METRIC_LEGEND = '影响强度：事件对这家公司经营的冲击有多大（强/中/弱，明细表附 −100 至 +100 的分数），不是涨跌幅。' +
  '证据支持度：现有材料能在多大程度上支撑这个判断（高/中/低，分期限给 0–100），不是概率或命中率。'
