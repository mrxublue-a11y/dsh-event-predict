import { latestResearchDate } from '../shared/cutoff.js'

// Bind a personnel change to its subject in the same clause. An issuer mentioned
// elsewhere in the question, or an officer commenting on a peer, is insufficient.
const role = /(?:首席执行官|首席執行官|执行长|執行長|总裁|總裁|CEO|chief executive(?: officer)?|president)/iu
const change = /(?:复任|復任|返任|回任|复职|復職|回归|回歸|重返|重回|重掌|回到|回锅|重新担任|重新出任|再次担任|再次出任|恢复|恢復|辞职|辭職|辞任|辞去|辭去|辞退|离职|離職|离任|卸任|罢免|免职|免職|解职|解聘|撤换|任免|变更|更替|交接|reinstat\w*|resign\w*|return\w*|rejoin\w*|reappoint\w*|dismiss\w*|fired|step(?:ped|s)? down)/iu
const officerAction = /^(?:已经|前几天|董事会|近日|最近|刚刚|是否|正式|可能|或将|确认|宣布|再次(?!(?:担任|出任))|重新(?!(?:担任|出任))|的|将|应|已|被|由|遭|又|才|was|has|been|is|will|to|officially|recently|again|the board|\s)*/iu
const postRestoration = /^(?:了|其|为|担任|担任了|出任|的|as|to|\s)*/iu
const issuerRole = /^(?:\s*['’]s\s*|\s*的?\s*)/iu
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function aliasPattern(aliases) {
  return aliases.map(name => /^[\x00-\x7F]+$/u.test(name)
    ? '(?<![a-z0-9])' + escape(name) + '(?![a-z0-9])'
    : escape(name)).join('|')
}

function officerMatches(clause, officer) {
  const person = aliasPattern(officer.personAliases)
  const issuer = aliasPattern(officer.issuerAliases)
  const sameIssuer = new RegExp('^(?:' + issuer + ')', 'iu')
  const sameRole = new RegExp('^' + role.source, 'iu')
  const subject = new RegExp('(?:' + person + '|(?:' + issuer + ')' + issuerRole.source.slice(1) + role.source + ')', 'giu')
  for (const hit of clause.matchAll(subject)) {
    const tail = clause.slice(hit.index + hit[0].length)
      .replace(/^(?:于|在)?(?:(?:19|20)\d{2}年)?\d{1,2}月(?:\d{1,2}[日号])?/u, '').replace(officerAction, '')
    const verb = tail.match(change)
    if (verb?.index === 0) {
      const target = tail.slice(verb[0].length).split(/[，,。；;：:]/u, 1)[0].replace(postRestoration, '')
      const roleMatch = target.match(role)
      if (roleMatch && roleMatch.index > 0 && !sameIssuer.test(target) && !/^(?:公司|后|後|前|时|時|期间|并|且|之后|then\b|after\b|before\b|following\b)/iu.test(target)) continue
      if (sameRole.test(target)) {
        const employer = target.replace(sameRole, '').match(/^\s+(?:of|at)\s+(.+)/iu)
        if (employer && !sameIssuer.test(employer[1])) continue
      }
      if (/^(?:首席(?:技术|财务|營運|运营|法务)|技术总监|财务总监|CTO|CFO|COO|chairman|chairperson|董事长)/iu.test(target)) continue
      if (/^(?:变更|恢复|交接)$/u.test(verb[0]) && /^(?:产品|市场|价格|定价|订单|業務|业务|生产|供货)/u.test(target)) continue
      // A general return may be a return to a conference, country or production.
      if (/回归|回歸|重返|重回|回到|恢复|恢復|return|rejoin/iu.test(verb[0])) {
        if (!new RegExp('^(?:' + role.source + '|' + issuer + '|公司|岗位|職務|职务|position|office)', 'iu').test(target)) continue
        if (sameIssuer.test(target) && /^(?:的)?(?:开发者大会|峰会|大会|发布会|论坛|工厂|展台|展会)/u.test(target.replace(sameIssuer, '').trimStart())) continue
      }
      return true
    }
    // 'The board reinstated Jensen Huang' or '董事会恢复黄仁勋职务'.
    const before = clause.slice(0, hit.index).trimEnd()
    if (/(?:董事会|board).{0,24}(?:接受|恢复|恢復|罢免|解聘|免去|任命|reinstated|dismissed|accepted the resignation of)\s*$/iu.test(before)) return true
  }
  return false
}

// These are the dates referring to the event, not the research cutoff. Compare
// the date given with both dates on the filing, since an announcement can follow
// the board decision. A broad question can retrieve the entire disclosed sequence.
function matchesPeriod(clause, row, latest) {
  const year = Number(latest.slice(0, 4))
  const month = Number(latest.slice(5, 7))
  const offsets = { 前年: -2, 去年: -1, 今年: 0, 明年: 1, 后年: 2 }
  for (const [term, offset] of Object.entries(offsets)) {
    if (clause.includes(term) && Number(row.effectiveDate.slice(0, 4)) !== year + offset) return false
  }
  for (const [term, offset] of [['上个月', -1], ['上月', -1], ['本月', 0], ['下月', 1], ['下个月', 1]]) {
    if (!clause.includes(term)) continue
    const period = new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7)
    if (!row.effectiveDate.startsWith(period) && !row.publishedAt.startsWith(period)) return false
  }
  const dates = [...clause.matchAll(/(?<!\d)((?:19|20)\d{2})(?:年|[-/](?=\d{1,2}(?!\d))|(?=\b))(?:(\d{1,2})(?:月|[-/](?=\d{1,2}(?!\d))|(?=\b))(?:(\d{1,2})(?:日|号|(?=\b)))?)?|(\d{1,2})月(?:(\d{1,2})[日号])?/gu)]
  if (!dates.length) return true
  return dates.some(([, year, month, day, monthOnly, dayOnly]) => [row.effectiveDate, row.publishedAt].some(date => {
    const [y, m, d] = date.split('-').map(Number)
    return (!year || y === +year) && (!(month || monthOnly) || m === +(month || monthOnly)) &&
      (!(day || dayOnly) || d === +(day || dayOnly))
  }))
}

export async function lookupGovernanceDisclosures(store, event, cutoff) {
  const subjectText = event.normalize('NFKC').replace(/资料\s*截[至止](?:日期|日|时间)?\s*(?:为\s*)?[:：]?\s*\d{4}(?:-\d{1,2}-\d{1,2}|年\d{1,2}月\d{1,2}日)/gu, '')
  if (!change.test(subjectText)) return undefined
  const clauses = subjectText.split(/[。；;！？!?\n]/u)
  const catalog = await store.readJSON('governance-disclosures.json')
  const latest = cutoff ?? latestResearchDate()
  const rows = []
  for (const officer of catalog?.officers ?? []) {
    const matched = clauses.filter(clause => officerMatches(clause, officer))
    if (!matched.length) continue
    for (const row of officer.disclosures) {
      if (row.publishedAt > latest || !matched.some(clause => matchesPeriod(clause, row, latest))) continue
      rows.push({ ticker: officer.ticker, person: officer.person, ...row })
    }
  }
  if (rows.length) return rows.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt))
  return role.test(subjectText) || /复职|返任|离任|免职|辞职|辞任|reinstat|resign/iu.test(subjectText) ? [] : undefined
}
