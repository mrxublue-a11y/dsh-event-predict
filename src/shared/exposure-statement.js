const clauseBoundary = /[，,。；;！!？?\n（）()]/u
const negative = /从未|并未|尚未|未曾|没有|并无|暂无|无须|无需|无关|不存在|不再|不曾|不属于|不在|不经|不含|不涉及|不依赖|不承担|未(?!来)|并非|无(?:任何|相关|直接|间接|经营|业务|销售|订单|客户|产能|基地|敞口)|不(?:使用|经过|经由|设|持有|采购|供应|承担|负责|从事|运营|经营|依靠|靠|获得|生产|销售|采购|涉及|受限|来自|覆盖)|(?:放弃|撤出|迁出|退出|剥离|排除)|(?:占比|敞口|采购量|销量|收入|订单)(?:均|仅|仍)?(?:为|是|等于|为数)?(?:零|0(?:\.0+)?[%％])|\b(?:never|no longer|without|not|no)\b/iu
const uncertain = /是否|有无|能否|尚待|待确认|待核实|不明|不详|未知|不能确认|可能|假如|如果|拟(?:使用|设立|采购|开展)|计划(?:使用|设立|采购|开展)|预计(?:使用|设立|采购|开展)/u
const deniedIntroduction = /(?:无(?:法|从)|未能|尚未|不能|并未|没有|无).{0,10}(?:证明|证实|表明|显示|确认|包括|包含|涉及|例如|如下)[：:\s]*$/u
const differentSubject = /^(?:但|而|此外)?(?:另一家(?:公司|企业)|其他(?:公司|企业)|同行(?:公司|企业)|竞争对手|友商|竞争者)(?:曾|已|仍|目前|从|在|有|通过|经由|使用|设立|采购|营运|运营|负责|承担)/u
const endsUse = /停止|终止|取消|关闭|关停|停用/u
const pastExit = /(?:早已|早在|此前|多年前|上年已|不再|永久拆除).{0,18}(?:停止|终止|取消|关闭|关停|停用|退出)|(?:关闭|停用).{0,5}(?:多年|数年)/u
const shock = /(?:因|由于|受|遭遇).{1,22}(?:关闭|停产|暂停|关停|停止)|(?:洪水|洪灾|暴雨|火灾|事故).{0,8}(?:导致|致使|造成|迫使)/u
const clean = value => typeof value === 'string' ? value.normalize('NFKC').replace(/[^\S\n]+/gu, '')
  .replace(/(但(?:是)?|然而|而(?=不|未|无|是|仅)|且(?=不|未|无))/gu, '，$1') : ''

// Assess the clause containing this occurrence, including any words just
// outside the cited excerpt. Other clauses may describe entirely different routes.
function affirmedAt(text, position, length) {
  let left = position, right = position + length
  while (left > 0 && !clauseBoundary.test(text[left - 1])) left--
  while (right < text.length && !clauseBoundary.test(text[right])) right++
  const statement = text.slice(left, right)
  if (negative.test(statement) || uncertain.test(statement) || differentSubject.test(statement) || pastExit.test(statement)) return false
  if (endsUse.test(statement) && !shock.test(statement)) return false
  const separator = text[left - 1]
  if (separator && /[，,(（]/u.test(separator)) {
    const previous = text.slice(0, left - 1).split(clauseBoundary).at(-1)
    if (deniedIntroduction.test(previous)) return false
  }
  return true
}

// Optional anchor restricts the claim to its occurrence *inside the exact quote*.
// A positive occurrence of the same route elsewhere cannot repair a clipped denial.
export function affirmsExposureText(source, quote, anchor) {
  const text = clean(source), excerpt = clean(quote), subject = clean(anchor)
  if (!text || !excerpt || (subject && !excerpt.includes(subject))) return false
  let located = false
  for (let start = text.indexOf(excerpt); start >= 0; start = text.indexOf(excerpt, start + 1)) {
    located = true
    let positive = false
    const parts = subject ? [subject] : excerpt.split(clauseBoundary).filter(Boolean)
    for (const part of parts) {
      for (let at = excerpt.indexOf(part); at >= 0; at = excerpt.indexOf(part, at + 1)) {
        if (affirmedAt(text, start + at, part.length)) positive = true
        else if (subject) return false
      }
    }
    // An ambiguous short quote must be expanded to identify the affirmative occurrence.
    if (!positive) return false
  }
  return located
}

export function eventDeniesCompanyExposure(event, row, anchor) {
  const name = clean(row.name), ticker = clean(row.ticker).toUpperCase(), subject = clean(anchor)
  if (!subject) return false
  return clean(event).split(clauseBoundary).some(clause => {
    if (!clause.includes(subject) || !(clause.includes(name) || clause.toUpperCase().includes(ticker))) return false
    if (/请判断|请分析|请评估|是否|有无/u.test(clause)) return false
    return negative.test(clause) || pastExit.test(clause) || (endsUse.test(clause) && !shock.test(clause))
  })
}
