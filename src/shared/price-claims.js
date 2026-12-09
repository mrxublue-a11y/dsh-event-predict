// The plugin never computes stock-price outcomes. Model-written price or
// valuation targets are detected here so the report can mark them as
// unverified speculation instead of presenting them like analysis results.
export const PRICE_CLAIM_NOTE = '这是模型写的股价或估值推测，插件没有计算或核实，不能当作目标价。'

const NUM = '[+\\-－−]?\\d+(?:\\.\\d+)?'
const UNIT = '\\s*(?:%|％|倍|元|个百分点)'
const RANGE = '(?:\\s*(?:[~～\\-－—–至到])\\s*' + NUM + '(?:' + UNIT + ')?)?'
const GAP = '[^。；;，,！？!?\\n]'
const PRICE_SUBJECT = '(?:股价|市值|目标价|上行空间|下行空间|上涨空间|下跌空间|估值弹性|超额收益|(?:[一二两三四五1-5]|半)年(?:内)?(?:的)?空间)'
const VALUATION_SUBJECT = '(?:估值|市盈率|市净率|PE|PB|PS|EV\\/EBITDA)'
const SOURCE =
  PRICE_SUBJECT + GAP + '{0,14}?' + NUM + UNIT + RANGE + '|' +
  VALUATION_SUBJECT + GAP + '{0,16}?\\d+(?:\\.\\d+)?\\s*倍' + GAP + '{0,8}?(?:修复至|升至|至|到|向|~|～|-|—)\\s*\\d+(?:\\.\\d+)?(?:\\s*(?:至|到|~|～|-|—)\\s*\\d+(?:\\.\\d+)?)?\\s*倍?'

export function findPriceClaims(text) {
  if (typeof text !== 'string' || !text) return []
  return [...text.matchAll(new RegExp(SOURCE, 'giu'))].map(m => ({ text: m[0], index: m.index }))
}

// Split text into plain and flagged segments, in order.
export function splitPriceClaims(text) {
  if (typeof text !== 'string' || !text) return [{ text: text ?? '', flagged: false }]
  const parts = []
  let at = 0
  for (const claim of findPriceClaims(text)) {
    if (claim.index > at) parts.push({ text: text.slice(at, claim.index), flagged: false })
    parts.push({ text: claim.text, flagged: true })
    at = claim.index + claim.text.length
  }
  if (at < text.length) parts.push({ text: text.slice(at), flagged: false })
  return parts.length ? parts : [{ text, flagged: false }]
}

const FIGURE = /\d+(?:\.\d+)?\s*(?:%|％|万吨|千吨|吨|亿美元|亿元|万元|亿|万台|万辆|GWh|GW|MW|TWh|倍|元\/吨|美元\/吨)/u

// A concrete business figure (volume, revenue, share…) written in a reason.
export function hasConcreteFigure(text) {
  return typeof text === 'string' && FIGURE.test(text)
}
