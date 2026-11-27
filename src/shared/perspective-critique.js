export const critiqueRoles = {
  politics: '谁有权改变结果，谁付出代价。区分决定权、执行权、利益冲突与真实约束。题目没有政策或治理冲击时，点出哪个实际参与方有变更权，缺什么授权记录。',
  industry: '指出传导最容易断在哪一环。找出瓶颈、替代或议价权，把变化落实到具体订单、销量、售价、交付或成本。',
  history: '挑战最容易被引用的类比。用实际可核先例指出一项会改变结论的差异。没有在案先例时，明确需要哪组同口径样本、缺哪项可比变量和两种可能读数。',
  conspiracy: '检验一个通常被忽略的解释及其可观察痕迹，例如统计口径、利益披露、库存搬移或自然波动。没有异常材料就给出一个可检验的常规解释及区分办法，不猜测幕后行为。',
  adversarial: '选最有力量的反例，在原题前提仍成立的情况下说明为何核心判断可能失效。给出对照组、分界条件或何种实际记录足以推翻。',
}

export function requiresPerspectiveCritique(requestId) {
  return typeof requestId === 'string' && /^ep-r[34]-(?:web|local)-horizons-critical-/u.test(requestId)
}

const fields = ['question','ifConfirmed','ifRefuted']
const compact = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const filler = /综合来看|从.{1,12}视角(?:来看)?|本次事件|该事件|相关公司|相关方面|相关行业|行业整体|各方面|多方面|该公司|有关主体|结论判断|具体情况|相关情况|后续发展|后续动态|后续披露|仍需关注|值得关注|有待观察|密切关注|进一步核实|无法判断|尚不明确|不确定性|潜在影响|因素|原因|具体影响|利好或利空|存在影响|证据不足|资料不足|持续跟踪|才能判断|调整判断|市场变化/gu
const substantive = (text, min, max) => typeof text === 'string' && text.length <= max && compact(text.replace(filler,'')).length >= min
const observation = /若|如(?:果|能|在)|一旦|当.{2,40}时|发现|出现|观察到|显示|披露|表明|核对|对照|记录|公告|没有|可见|仅当|验收|订单|审批|许可|价格|成本|收入|出货|销量|(?:if|when|records|filings)\b/iu
const meaningfulBranch = text => substantive(text,14,500) && observation.test(text)

function address(value) {
  if (typeof value !== 'string' || value.length > 1200) return ''
  try {
    const url = new URL(value)
    if (['https:','http:'].includes(url.protocol) && !url.username && !url.password &&
        (url.pathname !== '/' || url.search)) return value.trim()
  } catch { /* Show the missing source rather than creating a link. */ }
  return ''
}

export function preparePerspectiveCritique(lens, refs) {
  const raw = lens.critique
  const reasoning = lens.reasoning
  const providedQuote = substantive(raw?.quote,6,160) ? raw.quote : null
  const fallbackQuote = !providedQuote && substantive(reasoning?.quote,6,160) && address(reasoning?.sourceRef) ? reasoning.quote : null
  const quote = providedQuote ?? fallbackQuote
  const source = quote && address(providedQuote ? raw.sourceRef ?? refs.get(raw.sourceId) : reasoning.sourceRef)
  const hasUnusableSource = providedQuote && (raw.sourceRef !== undefined || raw.sourceId !== undefined) && !source
  return {
    quote:hasUnusableSource ? null : quote,
    ...(source && {sourceRef:source}),
    question:substantive(raw?.question,12,400) ? raw.question : null,
    ifConfirmed:meaningfulBranch(raw?.ifConfirmed) ? raw.ifConfirmed : null,
    ifRefuted:meaningfulBranch(raw?.ifRefuted) ? raw.ifRefuted :
      meaningfulBranch(reasoning?.countercase) ? reasoning.countercase : null,
  }
}

export function readPerspectiveCritique(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      value.quote !== null && !substantive(value.quote,6,160) ||
      value.question !== null && !substantive(value.question,12,400) ||
      !['ifConfirmed','ifRefuted'].every(key=>value[key] === null || meaningfulBranch(value[key])) ||
      value.sourceRef !== undefined && (!value.quote || !address(value.sourceRef))) return null
  return {quote:value.quote?.trim() ?? null, ...(value.sourceRef && {sourceRef:value.sourceRef}),
    ...Object.fromEntries(fields.map(key=>[key,value[key]?.trim() ?? null]))}
}

function trigrams(value) {
  const text = compact(value.replace(filler,''))
  const characters = [...text]
  return new Set(characters.slice(0,-2).map((_,i)=>characters.slice(i,i+3).join('')))
}

function similarText(left, right) {
  if (!left || !right) return false
  const a = trigrams(left), b = trigrams(right)
  if (Math.min(a.size,b.size) < 12) return compact(left) === compact(right)
  const same = [...a].filter(item=>b.has(item)).length
  return same * 2 / (a.size + b.size) >= .70
}

export function singlePerspectiveCritiqueProblems(lens, event, seen = [], required = true) {
  const errors = []
  if (!required && lens.critique === undefined) return errors
  const critique = readPerspectiveCritique(lens.critique)
  if (!critique || !substantive(lens.narrative, 15, 2000)) {
    errors.push(lens.title + ' 请写出有内容的判断 narrative，并在 critique 填本轮原句 quote、关键矛盾 question、何种观察支持 ifConfirmed、何种相反观察改变判断 ifRefuted。' +
      (critiqueRoles[lens.id] ?? ''))
    return errors
  }
  const { quote, sourceRef, question, ifConfirmed, ifRefuted } = critique
  if (quote && !sourceRef && !event.includes(quote)) errors.push(lens.title + ' 的引文须逐字摘自原题，或附本轮已读材料网址。')
  const basis = lens.reasoning?.basis
  const countercase = lens.reasoning?.countercase
  if (!question && !substantive(basis, 14, 500) || !ifConfirmed && !ifRefuted && !meaningfulBranch(countercase)) {
    errors.push(lens.title + ' 需要具体判断依据，以及至少一个可核对、能够检验判断的记录。')
  }
  if (similarText(ifConfirmed, ifRefuted) || similarText(question, lens.narrative)) {
    errors.push(lens.title + ' 请分别写关键问题与当前判断，并提供会产生不同结论的两种可观察结果。')
  }
  if (similarText(lens.narrative, quote)) errors.push(lens.title + ' 的判断只复述引文。请说清这一句改变了哪个判断。')
  const hinge = question ?? basis
  if (seen.some(prior => similarText(prior.question, hinge) || similarText(prior.narrative, lens.narrative) ||
      (similarText(prior.ifConfirmed, ifConfirmed) && similarText(prior.ifRefuted, ifRefuted)))) {
    errors.push(lens.title + ' 与另一视角在重复同一个论点或检验。' + (critiqueRoles[lens.id] ?? ''))
  }
  seen.push({ question: hinge, narrative: lens.narrative, ifConfirmed, ifRefuted })
  return errors
}

export function perspectiveCritiqueProblems(report) {
  const required = requiresPerspectiveCritique(report.request_id ?? report.requestId)
  const seen = []
  const errors = []
  for (const lens of report.perspectives) {
    errors.push(...singlePerspectiveCritiqueProblems(lens, report.event, seen, required))
  }
  return errors
}
