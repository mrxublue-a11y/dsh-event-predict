// Sources are issued by the scan, never reconstructed from model-supplied URLs.
const validStatuses = new Set(['supported', 'reported', 'disputed', 'unverified', 'hypothetical'])
const uncertain = /不具名|匿名|知情(?:人士|人)|消息人士|据传|传闻|未经证实|rumou?rs?|people familiar|person familiar|sources? (?:said|told|close to|familiar)|anonym(?:ous|ity)|on condition of anonymity/iu
const incomplete = /暂定|正在(?:磋商|商谈|谈判)|考虑|据悉|尚待批准|explor(?:ing|atory)|considering|in (?:early )?talks|may (?:be|appoint|reach)|could (?:be|appoint|reach)|subject to approval/iu
const objection = /否认|辟谣|撤回|撤销|澄清|更正|尚未|并未|未曾|没有|不实|未签|未获|尚在|仍在磋商|den(?:y|ied|ies)|refut\w*|disput\w*|reject\w*|retract\w*|correct(?:ed|ion)|\b(?:not|no|never)\b/iu
const scenario = /假设|假如|假若|假定|反事实|倘若|如果|若(?:是|在|未来|再|将|有|发生|为|已|于)|^若|\b(?:what if|if|suppose|assuming|hypothetically)\b/iu
const dataGap = /是否|待(?:核|查|确认)|尚(?:待|需|缺|无)|未(?:能|经|获|查|见|取得|确认|证实|提供|核实)|缺[乏少]|无法(?:判断|确认|证实)|未知|unverified|unconfirmed|unknown|whether/iu
const unresolvedQuestion = /是否|能否|哪(?:天|个|家|位|方)|何时|何人|到底|[？?]$|whether/iu
const claimKey = text => text.trim().replace(/[。.]$/u, '')
const enough = (text, min, max) => typeof text === 'string' && text.length <= max &&
  (text.trim().match(/[\p{L}\p{N}]/gu) ?? []).length >= min
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const exactKeys = (value, keys) => plain(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key))
const fail = (index, why) => '第 ' + (index + 1) + ' 项事件核验：' + why

// Detect near-identical affirmative and negative statements about one action.
// Different dates or different parties often describe a sequence, not a dispute.
function propositionTokens(line) {
  const tokens = new Set()
  const english = line.toLowerCase().match(/[a-z][a-z-]{2,}/gu) ?? []
  const stop = /^(?:the|and|for|that|with|from|have|has|had|did|does|was|were|not|never|said|says|denied|denies|reported|reports|confirmed|source|sources|company|spokesperson)$/u
  for (const word of english) if (!stop.test(word)) tokens.add(word.replace(/(?:ed|s)$/u, ''))
  for (const [run] of line.matchAll(/[\u3400-\u9fff]{2,}/gu)) {
    for (let i = 0; i < run.length - 1; i++) tokens.add(run.slice(i, i + 2))
  }
  return tokens
}

// Topic anchors are deliberately conservative. If two short passages cannot be
// aligned, they can still be reported separately with their original attribution.
const topicTerms = [
  ['leave', /离开|离厂|\b(?:leave|left|leaving)\b/iu],
  ['workers', /工人|工厂员工|\bworkers?\b/iu],
  ['factory', /厂区|工厂|离厂|\b(?:factory|factories|plant)\b/iu],
  ['contract', /合同|协议|合约|\b(?:contract|agreement|deal)s?\b/iu],
  ['sign', /签(?:约|订|署)|\bsign(?:ed|ing)?\b/iu],
  ['halt', /停工|停产|停运|关闭|\b(?:close[ds]?|halt(?:ed)?|suspend(?:ed)?)\b/iu],
  ['merger', /合并|并购|收购|\b(?:acquisition|merger|takeover)\b/iu],
  ['rate', /利率|降息|加息|\b(?:interest rates?|rate cuts?|rate hikes?)\b/iu],
  ['chief', /首席执行官|首席執行官|\b(?:ceo|chief executive)\b/iu],
  ['appoint', /任命|就任|聘任|\bappoint(?:ed|ment)?\b/iu],
  ['resign', /离任|辞职|辞任|\bresign(?:ed|ation)?\b/iu],
  ['return', /回任|复任|复职|返任|\breinstat(?:e|ed|ement)\b/iu],
]

function topicAnchors(text) {
  const cleaned = text.replace(/该公司|本公司|公司|相关|报道|辟谣|否认|不实|是否|已经|正式|消息|有关|声称|表示|事件|监管机构|董事会/gu, ' ')
  const words = propositionTokens(cleaned)
  const concepts = new Set(topicTerms.filter(([, re]) => re.test(cleaned)).map(([key]) => key))
  return {words,concepts}
}
function intersection(a, b) {
  return [...a].filter(key => b.has(key)).length
}

function namesIn(line) {
  const names = line.match(/\b[A-Z][A-Za-z0-9.-]{1,30}\b/gu) ?? []
  const generic = /^(?:The|An|Reporters?|Workers?|According|Company|Reuters|AP|Officials?|Sources?|Did|Does|Has|Its|Was|CEO|Factory|Operator|Board)$/u
  const specific = new Set(names.filter(word => !generic.test(word)).map(word => word.toLowerCase()))
  for (const [, name] of line.matchAll(/(?:^|[，,。\s])(?:据)?([\p{Script=Han}]{1,8}?)(?:公司|集团|工厂|厂区|厂)/gu)) {
    if (!/^(?:[该本这那两各其]|两家|一家|另一家)$|报道|工人|员工|是否|离开|现场|生产|位于|有关|相关/u.test(name)) specific.add(name)
  }
  return specific
}

function sameTopic(left, right) {
  const a = topicAnchors(left), b = topicAnchors(right)
  const concepts = intersection(a.concepts, b.concepts), overlap = intersection(a.words, b.words)
  // A common counterparty does not align two otherwise distinct named companies.
  const first = namesIn(left), second = namesIn(right)
  if (first.size && second.size && (!intersection(first, second) ||
      ([...first].some(name => !second.has(name)) && [...second].some(name => !first.has(name))))) return false
  const dates = line => new Set(line.match(/(?:19|20)\d{2}(?:[-年]\d{1,2}(?:[-月]\d{1,2}日?)?)?/gu) ?? [])
  const leftDates = dates(left), rightDates = dates(right)
  if (leftDates.size && rightDates.size && !intersection(leftDates, rightDates)) return false
  if (concepts >= 3) return true
  if (concepts >= 1 && overlap >= 2 && overlap >= 0.4 * Math.min(a.words.size, b.words.size)) return true
  return overlap >= 3 && overlap >= 0.65 * Math.min(a.words.size, b.words.size)
}

function disputeIsAnchored(claim, matched) {
  return matched.every(citation => sameTopic(claim, citation.quote) && matched.some(other =>
    other.source.origin !== citation.source.origin && objection.test(other.quote) !== objection.test(citation.quote) &&
    sameTopic(citation.quote, other.quote)))
}

function openOppositions(documents) {
  const pairs = []
  const predicates = [/签(?:订|署|约)|\bsign(?:ed|ing)?\b/iu,
    /停产|停工|停业|\b(?:closed?|halt(?:ed)?|suspend(?:ed)?)\b/iu,
    /任命|复任|\b(?:appoint(?:ed)?|reinstat(?:ed|e))\b/iu,
    /辞职|离任|\bresign(?:ed)?\b/iu]
  for (let i = 0; i < documents.length; i++) {
    for (const other of documents.slice(i + 1)) {
      const first = documents[i]
      if (first.publishedAt !== other.publishedAt || objection.test(first.excerpt) === objection.test(other.excerpt) ||
          !predicates.some(re => re.test(first.excerpt) && re.test(other.excerpt)) || !sameTopic(first.excerpt, other.excerpt)) continue
      const before = propositionTokens(first.excerpt), after = propositionTokens(other.excerpt)
      const overlap = [...before].filter(w => after.has(w)).length
      if (overlap >= 3 && overlap >= 0.7 * Math.min(before.size, after.size)) pairs.push([first.id, other.id])
    }
  }
  return pairs
}

function sourceIndex(scan) {
  const sources = new Map()
  for (const [i, row] of (scan.governanceDisclosures ?? []).entries()) {
    sources.set('G' + (i + 1), { parts: [row.quote, row.detail], publisher: row.ticker, origin: row.ticker, curated: true })
  }
  for (const row of scan.publicResearch?.documents ?? []) {
    sources.set(row.id, {parts:[row.excerpt], publisher:row.publisher, origin:row.origin})
  }
  return sources
}

function sentences(text) {
  // Keep embedded decimals, abbreviations and every qualifier within the sentence.
  return [text, ...text.split(/(?<=[。！？!?])\s*|(?<=[.])\s+(?=[A-Z])/u)].map(s => claimKey(s)).filter(Boolean)
}

function attributionPrefix(text, source) {
  const prefix = text.match(/^(?:据|根據|根据)([^，,：:\n]{1,100})[，,：:]\s*/u)
  if (!prefix) return text
  const name = prefix[1].replace(/(?:的)?(?:报道|报导|披露|公告|声明|现场报道|采访)$/u, '').trim()
  return name && source.publisher?.toLowerCase() === name.toLowerCase() ? text.slice(prefix[0].length) : text
}

// Extractive factual publication prevents genuine quotes being coupled to an unrelated
// translated/paraphrased fact. Analysis can still be written in the report's language.
export function reviewFactChecks(checks, scan, event = '') {
  if (!Array.isArray(checks) || !checks.length || checks.length > 12) return '请在 factChecks 逐项提交本事件的事实、已归属报道、争议、待核事实或题设（1–12项）。'
  const sources = sourceIndex(scan)
  const seen = new Set()
  let cited = false
  for (const [i, item] of checks.entries()) {
    if (!exactKeys(item, ['status', 'claim', 'citations']) || !validStatuses.has(item.status) ||
        !enough(item.claim, 4, 800) || !Array.isArray(item.citations) || item.citations.length > 4) {
      return fail(i, '需要 claim、status 及最多四项 citations。')
    }
    const { claim, status, citations } = item
    if (seen.has(claimKey(claim))) return fail(i, '同一主张只保留一次；冲突时并列各方依据。')
    seen.add(claimKey(claim))
    const ids = new Set(), origins = new Set(), matched = []
    for (const citation of citations) {
      if (!exactKeys(citation, ['sourceId', 'quote']) || !sources.has(citation.sourceId) ||
          ids.has(citation.sourceId) || !enough(citation.quote, 6, 600)) {
        return fail(i, '每条引文需要不同的本轮 S#/G# sourceId 和 6–600 字的具体原文 quote。')
      }
      const source = sources.get(citation.sourceId)
      const quote = citation.quote.trim()
      const original = source.parts.find(part => part?.includes(quote))
      if (!original) return fail(i, 'quote 须逐字保留 ' + citation.sourceId + ' 的连续原文，包括修饰语、空白及标点。')
      cited = true
      ids.add(citation.sourceId)
      if (source.origin) origins.add(source.origin)
      matched.push({source, quote, original})
    }
    if (status === 'unverified' || status === 'hypothetical') {
      if (status === 'hypothetical' && citations.length) return fail(i, '题设的 citations 请留空，已核材料另列一项。')
      if (!(status === 'unverified' ? dataGap : scenario).test(claim)) {
        return fail(i, status === 'unverified' ? '写明确仍待核实的事项，不能把查不到写成事件没有发生。' : '明确用“假设”或“如果”标记题设。')
      }
      continue
    }
    if (!matched.length) return fail(i, '已支持或已报道的主张须附本轮实际取得的原文。')
    if (status === 'disputed') {
      if (origins.size < 2 || new Set(matched.map(c => claimKey(c.quote).toLowerCase())).size < 2 ||
          !matched.some(c => objection.test(c.quote)) || !matched.some(c => !objection.test(c.quote)) ||
          matched.some(c => !sentences(c.original).includes(claimKey(c.quote))) || !unresolvedQuestion.test(claim) ||
          !disputeIsAnchored(claim, matched)) {
        return fail(i, '以中性待核问句列出分歧，附不同原始出处的两种具体说法（一方有明确异议/更正）。问句与两方引文须指向同一具体对象和事项。同源转载不增加印证；不易对照的跨语报道可分项列为 reported。')
      }
      continue
    }
    const entailed = matched.filter(({source, original, quote}) => {
      const passage = claimKey(attributionPrefix(claim, source))
      if (source.curated) return source.parts.some(part => sentences(part).includes(passage))
      return claimKey(original) === passage && passage.includes(claimKey(quote))
    })
    if (entailed.length !== matched.length) return fail(i, 'claim 直接使用支持该项的完整公开摘录或已核人事记录原句，也可写“据<材料中发布方>报道：<原句>”。保留否定、计划、归属及范围，中文解释另写入分析。')
    if (status === 'supported' && !entailed.some(({original, source}) =>
      (source.curated || (!/…|\.\.\./u.test(original) && /[.。！？!?”’']$/u.test(original.trim()))) && !/[?？]\s*$/u.test(original) && !uncertain.test(original) && !incomplete.test(original))) {
      return fail(i, '引文不完整、来自知情人士或仅涉及未决磋商；请以 reported 保留消息归属和进展。')
    }
  }
  if (!cited && scan.publicResearch?.documents?.length) {
    return '本轮已取得公开原文。请至少核对一份 S#/G# 并引用其原句；若该材料只证明报道、涉及其他对象或没有回答主张，可保留 unverified 并说明具体缺口。'
  }
  for (const pair of openOppositions(scan.publicResearch?.documents ?? [])) {
    const represented = new Set(checks.filter(row => row.status === 'reported' || row.status === 'disputed')
      .flatMap(row => row.citations.map(c => c.sourceId)))
    if (!pair.every(id => represented.has(id))) {
      return '同日原文 ' + pair.join('、') + ' 对同一动作有肯定与否定说法。请分别按 reported 保留两方原话，或用 disputed 并列核对。'
    }
  }
  // A known, subject-matched filing cannot silently disappear from the fact cards.
  // A subsequent hypothetical return or a request before an announcement is separate.
  const actions = {reinstatement:/复任|复职|返任|重返|恢复.{0,10}职务|reinstat/iu, resignation:/离任|辞任|辞去|辞职|resign/iu}
  const clauses = factualGovernanceClauses(event)
  for (const [i, record] of (scan.governanceDisclosures ?? []).entries()) {
    if (!clauses.some(clause => actions[record.action]?.test(clause))) continue
    const id = 'G' + (i + 1)
    if (!checks.some(card => ['supported','disputed'].includes(card.status) && card.citations.some(c => c.sourceId === id))) {
      return '题目所问的人事变动已有 ' + id + ' 对应原文。请单列已核事实并保留生效/公开口径；未来经营及不同任期可另列未知或假设。'
    }
  }
  return null
}

function publicStatements(result) {
  const sections = [result.summary, result.perspectives, result.bullish, result.bearish, result.verificationPlan,
    result.openQuestions, result.falsifiers, result.lowConfidence, result.dataGaps, result.disclaimers, result.logicReview]
  const texts = []
  function visit(value) {
    if (typeof value === 'string') texts.push(value)
    else if (Array.isArray(value)) value.forEach(visit)
    else if (plain(value)) for (const [key, child] of Object.entries(value)) {
      if (!['quote','exposureQuote','sourceRef','url','ticket','changes','detail','recoveryQuote'].includes(key)) visit(child)
    }
  }
  sections.forEach(visit)
  if (Array.isArray(result.factChecks)) for (const check of result.factChecks) {
    if (check && check.status !== 'hypothetical') texts.push(check.claim)
  }
  return texts.filter(text => typeof text === 'string').flatMap(text => text.split(/[。；！？;!?\n]/u))
}

const governanceChange = /离任|离职|复任|复职|返任|辞任|重返|董事会|任命|reinstat|resign|\bCEO\b/iu
function factualGovernanceClauses(event) {
  return event.split(/[。；！？;!?，,\n]/u).filter(clause => governanceChange.test(clause) &&
    !scenario.test(clause) && !/明年|下次|下一次|再次复任|再次返任|再次重返|下一任|未来是否|未来可能/u.test(clause))
}

// Explicitly scoped legacy contradictions. Extractive source-backed cards carry the
// generic factual claims; a free-text prose check is not a semantic proof.
export function contradictedGovernance(result, disclosures) {
  if (!disclosures.length || !factualGovernanceClauses(result.event).length) return null
  const returning = disclosures.find(row => row.action === 'reinstatement')
  if (!returning) return null
  const issuer = returning.detail?.match(/^([\p{L}\p{N}]{2,20})(?:董事会|的董事会)/u)?.[1]
  const names = [returning.person,returning.ticker,issuer].filter(Boolean)
  for (const sentence of publicStatements(result)) {
    const clauses = sentence.split(/[，,]/u)
    let anotherSubject = false
    for (const statement of clauses) {
      const otherYear = [...statement.matchAll(/((?:19|20)\d{2})年/gu)].some(([, year]) =>
        ![returning.publishedAt, returning.effectiveDate].some(date => date.startsWith(year + '-')))
      if (otherYear || scenario.test(statement) || /再次|另一次|另一起|另一(?:位|家)|其他(?:时期|公司|高管)|未来是否|此后是否|CFO|CTO|首席财务官|首席技术官/iu.test(statement)) continue
      const missing = /(?:本次|本轮|本地|扫描)(?:材料|资料|扫描|回执)?(?:中)?(?:并|仍|尚)?(?:未(?:能)?(?:见|含|收录|提供|找到)|没有)[^，,。；]{0,14}(?:返任|复任|重返)[”」’']?(?:本身)?(?:的|所对应的)?(?:正式)?(?:公告|披露|记录|生效日)/u
      const recheck = /(?:确认|查明|核[验实对查])是否(?:曾经|曾)?(?:存在|发生|有)(?:过)?(?:CEO|首席执行官)(?:职务)?(?:离任|返任|复任|变更)(?:的)?(?:记录|公告|事实)?/iu
      const doubtful = /(?:返任|复任)(?:一事|本身)?(?:是否属实|是否确有其事|是否真实发生|是否确已发生)|(?:即使|即便)[“「‘]?(?:返任|复任)[”」’']?(?:一事)?属实/u
      const uninterrupted = /(?:一直|始终|持续)在任|(?:始终|一直|连续)(?:担任|出任|任)[^，。]{0,18}(?:首席执行官|CEO)|(?:从未|始终没(?:有)?|一直没(?:有)?|并未|没有)(?:曾经|中途|实际)?(?:离(?:开(?:过)?(?:这[一个]{1,2})?(?:个)?职位|过职|任|职)|辞去.{0,16}(?:CEO|职务)|辞任|卸任|复任|复职)|never (?:resigned|stepped down|left (?:the |his )?post)/iu
      const continuous = uninterrupted.exec(statement)
      if (continuous) {
        const prefix = statement.slice(0, continuous.index).trim()
        const ours = names.some(name => statement.toLowerCase().includes(name.toLowerCase()))
        if (ours) anotherSubject = false
        else if (/(?:[A-Za-z][A-Za-z.-]+|[\u3400-\u9fff]{2,14})(?:公司的|公司|集团|的)?(?:首席执行官|总裁|CEO)\s*(?:此前|此前曾|至今|期间)?$/iu.test(prefix) ||
            /^(?:另一(?:位|家)|另有|相比之下|对照(?:组|公司)|其余公司)/u.test(prefix)) anotherSubject = true
      }
      const sinceReturn = /(?:复任|复职|返任|重返.{0,12}(?:岗位|职务|公司)|恢复.{0,10}职务)(?:之后|以后|后|以来|至今)[^，。]{0,14}(?:一直|始终|持续)(?:在任|担任)/u.test(statement)
      const correction = /(?:并非|而非|不是|已(?:经)?排除|足以排除|与.{0,8}相反|推翻|不能说|不能断言|不应.{0,6}认为)[^，。]{0,12}(?:一直|始终|从未|没有)|(?:一直在任|从未离任)[”」’']?(?:的)?(?:假设|说法|解释)(?:已|并不|缺乏)/u
      if (missing.test(statement) || recheck.test(statement) || doubtful.test(statement) ||
          (continuous && !anotherSubject && !sinceReturn && !correction.test(statement))) {
        return '本轮已有 ' + returning.ticker + ' 的人事披露（' + returning.publishedAt + ' 公开，' + returning.effectiveDate +
          ' 生效）。请核对所引原句，直接说明此次复任，将核验问题转向仍缺的授权细节或经营变化。'
      }
    }
  }
  return null
}

export function unsupportedDenial(result, scan) {
  const passages = [...(scan.publicResearch?.documents ?? []).map(row => row.excerpt), ...(scan.governanceDisclosures ?? []).map(row => row.detail)]
  const completion = unsupportedCompletion(result, passages)
  if (completion) return completion
  const sources = sourceIndex(scan)
  const cards = Array.isArray(result.factChecks) ? result.factChecks : []
  const denials = cards.filter(card => ['supported','reported','disputed'].includes(card?.status))
    .flatMap(card => Array.isArray(card.citations) ? card.citations : [])
    .flatMap(citation => {
      const source = sources.get(citation?.sourceId)
      const quote = citation?.quote
      if (typeof quote !== 'string' || !objection.test(quote) || !source?.parts.some(part => part?.includes(quote))) return []
      return [quote]
    })
  const denyEvent = /(?:该|本次|此次|上述|这[件起]?)事件(?:确实|实际|根本|并|从来)?(?:没有|不曾|并未|未曾|未|不)发生|(?:这[一条则]?|该|上述|此次)(?:消息|报道|传言)(?:是|确系|已被证实为)?(?:谣言|不实|虚假)|(?:公司|企业|厂方|发言人|监管机构|监管部门|央行|董事会)(?:(?:已经|已|正式|亲自|公开|明确)\s*)*(?:辟谣|否认)|\b(?:the event (?:did not|never) happen|the company denied the report)\b/iu
  const corporate = /(?:公司|企业|厂方|董事会)(?:已经|已|曾|正式|亲自|公开|明确|发言人|向媒体)*(?:辟谣|否认)|(?:company|corporation|operator|board|manufacturer|issuer|automaker)(?:'s spokesperson)?(?: formally| publicly| expressly)? (?:denied|denies|refuted)/iu
  const regulator = /监管(?:机构|部门)|央行|regulator|central bank|authorit(?:y|ies)/iu
  for (const text of publicStatements(result)) {
    for (const clause of text.split(/[,，]/u)) {
      if (denyEvent.test(clause) && !scenario.test(clause) && !/是否|能否|如果|若|一旦|无法|不能|不足以|不代表|不意味|无从判断|并非说明|不应|难以认定|尚未确认|没有证据(?:证明|表明)|whether|cannot conclude/iu.test(clause)) {
        const attributed = /辟谣|否认|\bden(?:ies|ied|y)\b/iu.test(clause)
        const scoped = clause.replace(denyEvent, ' ').trim()
        const target = enough(scoped, 4, 600) ? scoped : result.event ?? ''
        if (denials.some(passage => {
          // A party's denial does not establish that the event never occurred.
          if (passage.includes(clause.trim()) && sameTopic(target, passage)) return true
          if (!attributed || !/辟谣|否认|称.{0,12}不实|den(?:ies|ied|y)|refut\w*/iu.test(passage)) return false
          if (corporate.test(clause) && !corporate.test(passage)) {
            const namedSpeaker = passage.match(/\b([A-Z][A-Za-z0-9.-]+) (?:denied|denies|refuted)\b/u)?.[1]
            if (!namedSpeaker || !target.toLowerCase().includes(namedSpeaker.toLowerCase())) return false
          }
          return regulator.test(clause) === regulator.test(passage) && sameTopic(target, passage)
        })) continue
        return '本轮未取得可以否认事件的原文，请注明搜索范围和待查事项。检索失败、未查到与权威来源明确否认须区分。'
      }
    }
  }
  return null
}

// When all relevant passages describe a contemplated action, reporting its actual
// completion needs additional evidence. These checks only cover explicit, high-
// information predicates. They do not pretend to infer arbitrary textual entailment.
function unsupportedCompletion(result, passages) {
  const transitions = [
    {topic:/停产|停工|暂停.{0,8}生产|(?:halt|stop|suspend|shut).{0,35}(?:produc|plant|factor|operat)/iu,
      done:/(?:已经|已实际|确已|实际已经)(?:全面|全部|正式)?(?:停产|停工|暂停.{0,6}生产)|\b(?:has|have|had) (?:already )?(?:halted|suspended) production\b/iu},
    {topic:/拟签|签约|签署.{0,8}(?:合同|协议)|磋商|谈判|negotiat|in talks|sign.{0,20}(?:contract|agreement|deal)/iu,
      done:/(?:已(?:经|实际|正式)?|正式完成)签(?:订|约|署)(?:了)?(?:正式)?(?:合同|协议|合约)?|\bhas signed (?:the |an? )?(?:contract|agreement|deal)\b/iu},
  ]
  const tentative = /计划|拟议|将于|可能|拟签|磋商|谈判中|打算|拟于|\b(?:will|plan(?:s|ned)?|intend(?:s|ed)?|considering|in talks|could|may)\b/iu
  for (const {topic, done} of transitions) {
    const relevant = passages.filter(line => topic.test(line))
    if (!relevant.length || !relevant.every(line => tentative.test(line) && !done.test(line))) continue
    for (const sentence of publicStatements(result)) {
      for (const clause of sentence.split(/[,，]/u)) {
        if (done.test(clause) && !scenario.test(clause) &&
            !/能否|是否|不能|未能|不足以|无法|若|如已|一旦|以为|尚待|待(?:查|核)|仍需|才可|核对|缺少|并不意味|未经证实|尚无|还未|即使|假设|假定|待确认|^则|^那么/iu.test(clause)) {
          return '当前材料只记载计划或磋商。将已执行或已签署写成事实还需直接记录，请保留原文的进展和时态。'
        }
      }
    }
  }
  return null
}
