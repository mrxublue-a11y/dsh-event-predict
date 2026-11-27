import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, evidenceReference, isObservationImpact, readPremiseAudit, readVerificationPlan } from '../../shared/contract.js'
import { companyImpactLabels, reasoningModes, readPerspectiveCompanyImpacts, readPerspectiveReasoning } from '../../shared/perspective-reasoning.js'
import { impactPeriods } from '../../shared/impact-periods.js'
import { readPerspectiveCritique } from '../../shared/perspective-critique.js'
import { readLogicReview, requiresDeepDeduction, requiresLogicReview } from '../../shared/logic-review.js'
import { contractGrossProfit } from '../../shared/contract-gross-profit.js'
import { createIndustryMap } from './industry-map.js'
import { createPublicResearchView } from './public-research.js'
import { createGovernanceDisclosures } from './governance-disclosures.js'
import { researchCutoff } from '../../shared/cutoff.js'

const confidenceLabels = { high: '高', medium: '中', low: '低' }
const horizonDirections = { bull: '潜在利好', bear: '潜在利空', undetermined: '方向待定' }
const directionLabels = { undetermined: '净方向未定', conditional: '经营方向取决于条件', supported: '有公司敞口依据的净方向' }
const scopeLabels = { exposure: '公司敞口', business: '业务关联' }
const auditTargetLabels = { ...PERSPECTIVE_TITLES, user: '用户判断分支', consensus: '市场主流共识' }
const auditVerdictLabels = { adopted: '✓ 采纳并深化', corrected: '✕ 纠偏重构', partially_adopted: '△ 部分采纳并修正' }
const unverifiedNote = '未证实，不进入公司排序'
const dash = value => value == null || value === '' ? '—' : value

function fmtScore(score) {
  if (!Number.isFinite(score)) return '—'
  return score > 0 ? '+' + score : String(score)
}

const SECTION_TITLE_ALIASES = {
  独特结论: '核心判断',
  底层博弈判断: '核心判断',
  一句话定调: '核心判断',
  '依据·最强对照组': '依据与前提',
  依据与对照组: '依据与前提',
  '传导·四步': '因果传导拆解',
  拆解与传导: '因果传导拆解',
  反向观察与分界: '什么时候判断会错',
  推翻条件: '什么时候判断会错',
}

function normalizeSectionTitle(raw) {
  const clean = raw.trim().replace(/[：:]\s*$/u, '')
  return SECTION_TITLE_ALIASES[clean] || clean
}

function splitBulletItems(body) {
  const text = body.trim()
  if (!text) return []
  const markerPattern = /(?=(?:^|\s|；|。)(?:第[1-9一二三四五六七八]步[^：\n]{0,16}[：:]|[①②③④⑤⑥⑦]|[（(]?[1-6][）)、．]\s*))/gu
  const parts = text.split(markerPattern).map(s => s.replace(/^[；。\s]+/u, '').trim()).filter(Boolean)
  if (parts.length >= 2) return parts
  const lines = text.split(/\n+/u).map(s => s.trim()).filter(Boolean)
  return lines.length >= 2 ? lines : [text]
}

function renderNarrativeContent(h, rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return h('p', { className: 'ep-lens-narrative' }, dash(rawText))
  }
  const text = rawText.trim()
  const bracketRe = /【([^】]{1,28})】/gu
  const matches = [...text.matchAll(bracketRe)]
  if (matches.length >= 2) {
    const sections = []
    if (matches[0].index > 0) {
      const lead = text.slice(0, matches[0].index).trim()
      if (lead) sections.push({ title: '核心导读', body: lead })
    }
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i].index + matches[i][0].length
      const end = i + 1 < matches.length ? matches[i + 1].index : text.length
      const title = normalizeSectionTitle(matches[i][1])
      const body = text.slice(start, end).trim()
      if (body) sections.push({ title, body })
    }
    return h('div', { className: 'ep-narrative-structured', 'data-structured-narrative': '' }, sections.map((sec, idx) => {
      const items = splitBulletItems(sec.body)
      return h('section', { key: idx, className: 'ep-narrative-block' },
        h('h4', { className: 'ep-narrative-heading' }, sec.title),
        items.length >= 2
          ? h('ul', { className: 'ep-narrative-steps' }, items.map((item, j) => {
              const split = /^((?:第[1-9一二三四五六七八]步[^：\n]{0,18}|[①②③④⑤⑥⑦]|[（(]?[1-6][）)])[：:、\s]*)(.+)$/su.exec(item)
              return h('li', { key: j }, split ? [h('strong', { key: 'k' }, split[1].replace(/[：:\s]+$/u, '') + ' · '), split[2]] : item)
            }))
          : h('p', null, items[0] || sec.body))
    }))
  }
  const paragraphs = text.split(/\n{1,}/u).map(s => s.trim()).filter(Boolean)
  if (paragraphs.length >= 2) {
    return h('div', { className: 'ep-narrative-paragraphs' }, paragraphs.map((p, idx) => h('p', { key: idx, className: 'ep-lens-narrative' }, p)))
  }
  return h('p', { className: 'ep-lens-narrative' }, text)
}

function renderImpactReason(h, why) {
  if (typeof why !== 'string' || !why.trim()) return dash(why)
  const parts = why.trim().split(/(?:^|[；;\s])(?=[1-4][）)]|[①②③④])/gu)
    .map(s => s.replace(/^[；;。\s]+/u, '').trim()).filter(Boolean)
  if (parts.length < 2) return why
  return h('ul', { className: 'ep-impact-bullets' }, parts.map((item, i) => {
    const m = /^([1-4][）)]|[①②③④])\s*([^：:\n]{2,18}[：:])?(.+)$/su.exec(item)
    return h('li', { key: i }, m
      ? [h('strong', { key: 'h' }, m[1] + (m[2] ? ' ' + m[2] : ' ')), m[3].trim()]
      : item)
  }))
}

function renderStructuredClauses(h, text) {
  if (typeof text !== 'string' || !text.trim()) return dash(text)
  const trimmed = text.trim()
  const numbered = trimmed.split(/(?=(?:^|\s|；)(?:[1-6][）)、．]\s*|[①②③④⑤⑥]\s*))/gu)
    .map(s => s.replace(/^[；\s]+/u, '').trim()).filter(Boolean)
  const items = numbered.length >= 2
    ? numbered
    : trimmed.split(/[；;\n]+/u).map(s => s.trim()).filter(s => s.length >= 4)
  if (items.length < 2) return trimmed
  return h('ul', { className: 'ep-clause-list' }, items.map((item, i) => {
    const m = /^([^：:\n]{2,16})[：:]\s*(.+)$/su.exec(item)
    return h('li', { key: i }, m ? [h('strong', { key: 'k' }, m[1] + ' · '), m[2]] : item)
  }))
}

export function givenCalculation(React, event, { draft = false, onCopy } = {}) {
  const calc = contractGrossProfit(event)
  if (!calc) return null
  const h = React.createElement
  const title = '题设中的单笔合同毛利'
  const conclusion = '假设合同条件兑现，按题中给出的不含税收入减去对应营业成本计算。仅凭这笔合同，集团同期净利润的增减和金额均未知。'
  const fields = [
    ['收入原文', calc.revenueQuote], ['成本原文', calc.costQuote], ['题设条件', calc.condition],
    ['实际金额有差异时', '用同一合同、同一期间的已确认收入和归属成本重新计算。收入及其他成本不变时，剔除误计成本会提高毛利，补记遗漏成本会降低毛利。'],
    ['核验时点与证据', '先核对履约及收入确认条件，再核对确认的收入与成本。开票、收款或坏账可触发复查，各自对收入和毛利的影响须另有依据。内部凭据未公开时，保留核验缺口。'],
    ['集团与单笔的口径', '集团利润还涉及其他业务、费用、税项及其他损益。若分部还包含其他交易，需要能单独归属本单的披露，才能用分部数字核验本单。'],
  ]
  const amount = calc.amount + ' ' + calc.unit
  return h('section', { key: 'given-calculation', className: 'ep-given-calculation', 'aria-label': draft ? '按当前输入即时核算' : '按已提交题设计算', 'data-given-calculation': '' },
    h('div', { className: 'ep-calc-pair' }, h('h3', null, title), h('strong', { className: 'ep-calc-value' }, amount)),
    h('p', null, conclusion),
    h('details', null, h('summary', null, '核对题设与计算依据'),
      h('dl', { className: 'ep-verification-fields' }, fields.map(([label, value]) =>
        h('div', { key: label }, h('dt', null, label), h('dd', null, value))))),
    onCopy ? h('button', { type: 'button', 'data-action': 'copy-calculation',
      onClick: () => onCopy([title + '　' + amount, conclusion, '输入原文　' + event,
        ...fields.map(([label, value]) => label + '　' + value)].join('\n')) }, '复制题设核算') : null)
}

export function createResultView(React) {
  const h = React.createElement
  const IndustryMap = createIndustryMap(React)
  const PublicResearchView = createPublicResearchView(React)
  const GovernanceDisclosures = createGovernanceDisclosures(React)
  const empty = () => h('p', { className: 'ep-empty' }, '—')

  function companyEvidence(row) {
    if (!row.evidence?.length) return h('span', { className: 'ep-quiet-text' }, '待核验 · 未附公司依据')
    return h('details', { className: 'ep-evidence' },
      h('summary', null, row.evidence.length + ' 条依据'),
      h('ul', null, row.evidence.map((entry, i) => {
        const { title, url, locator, locatable } = evidenceReference(entry)
        return h('li', { key: i },
          h('p', null, h('strong', null, scopeLabels[entry.scope] || '范围未标注'), ' · ', entry.detail),
          h('p', null, title ? title + ' · ' : '', h('time', { dateTime: entry.date }, entry.date)),
          locator ? h('p', null, '定位 · ', locator) : null,
          url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title: url }, '打开原文') : null,
          !locatable ? h('p', { className: 'ep-quiet-text' }, '出处待定位') : null
        )
      }))
    )
  }

  function companyTable(key, title, rows, compare, perspectives, deepMode = false) {
    const ranked = rows.filter(row => !row.perspectives?.includes('conspiracy')).sort(compare)
    const table = (companies, label) => h('table', { 'aria-label': label },
      h('thead', null, h('tr', null, ['代码', '名称', '市场', '影响机制', '观察指标', '公司依据', '影响分'].map(label =>
        h('th', { key: label, scope: 'col' }, label)
      ))),
      h('tbody', null, companies.map((row, index) =>
        h('tr', { key: row.ticker + '-' + index, 'data-company-row': row.ticker },
          h('td', { className: 'ep-mono ep-ticker' }, dash(row.ticker)),
          h('td', { className: 'ep-name' }, dash(row.name),
            row.needsVerify ? h('p', { className: 'ep-quiet-text' }, '待核验 · ', dash(row.verifyReason)) : null),
          h('td', { className: 'ep-mono ep-market' }, dash(row.market)),
          h('td', { className: 'ep-mechanism', 'data-label': '影响机制' }, dash(row.mechanism),
            row.moat ? h('p', { className: 'ep-company-moat' }, h('strong', null, '壁垒与定价权 · '), row.moat) : null,
            row.priceRange ? h('p', { className: 'ep-company-price' }, h('strong', null, '股价情景空间 · '), row.priceRange) : null,
            h('div', { className: 'ep-lens-links' }, perspectives.filter(p => p.id !== 'conspiracy' && row.perspectives?.includes(p.id) &&
              (deepMode || p.companyImpacts?.some(impact => impact.ticker === row.ticker.toUpperCase())))
              .map(p => jumpTo(p.title, '[data-perspective-id="' + p.id + '"]', true, p.id, row.ticker)))),
          h('td', { className: 'ep-watch', 'data-label': '观察指标', title: row.watch ? undefined : '尚缺观察指标' }, dash(row.watch)),
          h('td', { className: 'ep-proof', 'data-label': '公司依据' },
            companyEvidence(row),
            h('p', { className: 'ep-quiet-text' }, '方向置信度 · ', confidenceLabels[row.confidence] || '未评定')
          ),
          h('td', { className: 'ep-score ep-mono ' + (key === 'bullish' ? 'ep-positive' : 'ep-negative') }, fmtScore(row.score))
        )
      ))
    )
    function group(companies, label) {
      if (!companies.length) return null
      return h('section', { className: 'ep-company-group', 'aria-label': label },
        h('h3', null, label, ' · ', companies.length),
        table(companies.slice(0, 3), title + ' · ' + label),
        companies.length > 3 ? h('details', { className: 'ep-more-companies' },
          h('summary', null, '查看其余 ', companies.length - 3, ' 家'),
          table(companies.slice(3), title + ' · 其余' + label)
        ) : null
      )
    }
    const cited = []
    const observations = []
    for (const row of ranked) {
      if (isObservationImpact(row)) observations.push(row)
      else cited.push(row)
    }
    return h('section', { key, className: 'ep-table-block', 'data-table': key },
      h('h2', null, title, observations.length && !cited.length ? ' · 全部待核验 · ' : ' · ', ranked.length),
      group(cited, '已列公司敞口依据'),
      group(observations, '条件观察'),
      ranked.length ? null : h('p', { className: 'ep-empty' }, '本次无上榜公司')
    )
  }

  function companyPeriod(period, impact) {
    if (!impact) return h('section', {key:period,className:'ep-impact-period','data-impact-period':period},
      h('div', {className:'ep-impact-head'},h('h4',null,impactPeriods[period]),h('span', {className:'ep-quiet-text'}, '待补判断')))
    return h('section', {key:period, className:'ep-impact-period', 'data-impact-period':period, 'data-impact-direction':impact.direction},
      h('div', {className:'ep-impact-head'},
        h('h4', null, impactPeriods[period]), h('span', {className:'ep-impact-direction'}, horizonDirections[impact.direction]),
        h('span', {className:'ep-impact-confidence'}, '信心指数 ', h('strong', {className:'ep-mono'},
          impact.confidenceIndex === null ? '待评定' : impact.confidenceIndex + '/100'))),
      h('p', null, h('strong', null, '为什么 · '), renderImpactReason(h, impact.why)),
      impact.confidenceBasis ? h('p', null, h('strong', null, '信心依据 · '), impact.confidenceBasis) : null,
      impact.watch ? h('p', null, h('strong', null, '怎么验证 · '), impact.watch) : null,
      impact.citations.length ? h('details', {className:'ep-impact-sources'},
        h('summary', null, '依据原文 · ', impact.citations.length),
        h('ul', null, impact.citations.map(cite=>h('li', {key:cite.sourceRef}, h('q', null, cite.quote), ' · ',
          h('a', {href:cite.sourceRef,target:'_blank',rel:'noopener noreferrer'}, '打开原文'))))) : null)
  }

  function perspectiveCompanyReasons(id, perspective, companies, rankings) {
    const company = readPerspectiveCompanyImpacts(perspective)
    const legacy = !company
    if (legacy && !perspective.affectedTickers?.length) return null
    const impacts = company?.companyImpacts ?? perspective.affectedTickers.map(ticker => {
      const row = rankings.get(ticker.toUpperCase())
      return row?.perspectives?.includes(id) ? row : { ticker }
    })
    return h('section', { className: 'ep-lens-companies', 'aria-label': '本视角的公司影响' },
      h('h3', null, '本视角的公司影响'),
      company?.companyGap ? h('p', { className: 'ep-quiet-text' }, company.companyGap) : null,
      impacts.length ? h('ul', { className: 'ep-lens-company-list' }, impacts.map(impact => {
        const info = companies.get(impact.ticker.toUpperCase())
        return h('li', { key: impact.ticker, className: 'ep-lens-company', 'data-lens-company': impact.ticker },
          h('div', { className: 'ep-lens-company-title' },
            h('strong', null, info?.name || impact.ticker),
            info?.name && info.name !== impact.ticker ? h('span', { className: 'ep-mono' }, impact.ticker) : null,
            impact.direction ? h('span', { className: 'ep-lens-mode' }, companyImpactLabels[impact.direction]) : null),
          info?.link ? h('p', { className: 'ep-quiet-text' }, info.link) : null,
          Object.hasOwn(impact,'shortTerm') ? h('div', {className:'ep-impact-periods'}, Object.keys(impactPeriods).map(period=>companyPeriod(period, impact[period]))) :
          h('p', null, legacy ? (impact.mechanism
            ? [h('strong', { key:'label' }, '当时的公司榜判断 · '), impact.mechanism]
            : '原报告只列出了标的，未逐只记录本视角的理由。')
            : [h('strong', { key:'label' }, '为什么 · '), impact.why]),
          impact.watch ? h('p', null, h('strong', null, '怎么验证 · '), impact.watch) : null)
      })) : null)
  }

  function companySynthesisSection(perspectives, companies, rankings) {
    const grouped = new Map()
    for (const p of perspectives) {
      if (!p || p.id === 'conspiracy') continue
      const parsed = readPerspectiveCompanyImpacts(p)
      for (const impact of parsed?.companyImpacts ?? []) {
        const ticker = impact.ticker.toUpperCase()
        if (!grouped.has(ticker)) grouped.set(ticker, { ticker, entries: [] })
        grouped.get(ticker).entries.push({ perspective: p, impact })
      }
    }
    if (!grouped.size) return null
    const maxConfidence = entries => Math.max(0, ...entries.flatMap(({ impact }) =>
      [impact.shortTerm?.confidenceIndex, impact.longTerm?.confidenceIndex].filter(Number.isFinite)))
    const stocks = [...grouped.values()].sort((a, b) => {
      const aRanked = rankings.has(a.ticker) ? 1 : 0
      const bRanked = rankings.has(b.ticker) ? 1 : 0
      if (bRanked !== aRanked) return bRanked - aRanked
      if (b.entries.length !== a.entries.length) return b.entries.length - a.entries.length
      return maxConfidence(b.entries) - maxConfidence(a.entries) || a.ticker.localeCompare(b.ticker)
    })
    function periodConsensus(entries, key) {
      const dirs = new Set(entries.map(({ impact }) => Object.hasOwn(impact, 'shortTerm') ? impact[key]?.direction : impact.direction)
        .filter(dir => dir && dir !== 'undetermined'))
      if (!dirs.size) return '方向待定'
      if (dirs.size > 1) return '多空分歧'
      return horizonDirections[[...dirs][0]]
    }
    const filterStocks = (btn, mode) => {
      const root = btn.closest('[data-company-synthesis]')
      if (!root) return
      for (const pill of root.querySelectorAll('[data-synthesis-filter]')) {
        pill.setAttribute('data-active', pill.getAttribute('data-synthesis-filter') === mode ? 'true' : 'false')
      }
      for (const card of root.querySelectorAll('[data-synthesis-company]')) {
        const dir = card.getAttribute('data-stock-dir')
        card.hidden = mode !== 'all' && dir !== mode
      }
    }
    const toggleAllStocks = (btn, open) => {
      const root = btn.closest('[data-company-synthesis]')
      if (!root) return
      for (const card of root.querySelectorAll('details[data-synthesis-company]')) card.open = open
    }
    return h('section', { key: 'synthesis', className: 'ep-stock-synthesis', 'data-company-synthesis': '', 'aria-label': '相关个股深度研判' },
      h('div', { className: 'ep-synthesis-header' },
        h('div', null,
          h('h3', { className: 'ep-synthesis-title' }, '相关个股深度研判 · ', stocks.length, ' 家'),
          h('p', { className: 'ep-quiet-text' }, '按红利好（▲）/ 蓝利空（▼）分区，默认展开前 2 家，点击卡片或下方按钮可随时切换。')),
        h('div', { className: 'ep-synthesis-toolbar', 'data-synthesis-toolbar': '' },
          h('button', { type: 'button', 'data-synthesis-filter': 'all', 'data-active': 'true', onClick: e => filterStocks(e.currentTarget, 'all') }, '全部 · ', stocks.length),
          h('button', { type: 'button', className: 'ep-filter-bull', 'data-synthesis-filter': 'bull', 'data-active': 'false', onClick: e => filterStocks(e.currentTarget, 'bull') }, '▲ 只看利好'),
          h('button', { type: 'button', className: 'ep-filter-bear', 'data-synthesis-filter': 'bear', 'data-active': 'false', onClick: e => filterStocks(e.currentTarget, 'bear') }, '▼ 只看利空'),
          h('button', { type: 'button', 'data-action': 'expand-all-stocks', onClick: e => toggleAllStocks(e.currentTarget, true) }, '全部展开'),
          h('button', { type: 'button', 'data-action': 'collapse-all-stocks', onClick: e => toggleAllStocks(e.currentTarget, false) }, '全部收起'))),
      h('div', { className: 'ep-stock-list' }, stocks.map(({ ticker, entries }, stockIdx) => {
        const info = companies.get(ticker)
        const rankedRow = rankings.get(ticker)
        const hasPhased = entries.some(({ impact }) => Object.hasOwn(impact, 'shortTerm'))
        const stDir = periodConsensus(entries, 'shortTerm')
        const ltDir = periodConsensus(entries, 'longTerm')
        const stockDir = rankedRow?.direction === 'bull' || (!rankedRow && (ltDir === '潜在利好' || stDir === '潜在利好') && ltDir !== '潜在利空' && stDir !== '潜在利空')
          ? 'bull'
          : rankedRow?.direction === 'bear' || (!rankedRow && (ltDir === '潜在利空' || stDir === '潜在利空') && ltDir !== '潜在利好' && stDir !== '潜在利好')
            ? 'bear'
            : 'mixed'
        return h('details', {
          key: ticker,
          className: 'ep-stock-card',
          'data-synthesis-company': ticker,
          'data-stock-dir': stockDir,
          open: stockIdx < 2 || undefined,
        },
          h('summary', { className: 'ep-stock-head' },
            h('div', { className: 'ep-stock-identity' },
              rankedRow
                ? h('span', { className: 'ep-stock-dir-badge ' + (rankedRow.direction === 'bull' ? 'ep-dir-bull' : 'ep-dir-bear') },
                    (rankedRow.direction === 'bull' ? '▲ 利好 ' : '▼ 利空 ') + fmtScore(rankedRow.score))
                : h('span', { className: 'ep-stock-dir-badge ' + (stockDir === 'bull' ? 'ep-dir-bull' : stockDir === 'bear' ? 'ep-dir-bear' : 'ep-dir-mixed') },
                    stockDir === 'bull' ? '▲ 偏多' : stockDir === 'bear' ? '▼ 偏空' : '◆ 待定'),
              h('strong', null, info?.name || rankedRow?.name || ticker),
              h('span', { className: 'ep-mono ep-ticker' }, ticker),
              info?.link ? h('span', { className: 'ep-quiet-text' }, info.link) : null),
            h('div', { className: 'ep-stock-badges' },
              hasPhased ? [
                h('span', { key: 'st', className: 'ep-lens-mode' }, '短期 · ', stDir),
                h('span', { key: 'lt', className: 'ep-lens-mode' }, '中长期 · ', ltDir),
              ] : h('span', { className: 'ep-lens-mode' }, stDir),
              h('span', { className: 'ep-quiet-text' }, entries.length, ' 个视角 · 点击展开/收起'))),
          h('div', { className: 'ep-stock-body' },
            rankedRow && (rankedRow.moat || rankedRow.priceRange) ? h('div', { className: 'ep-stock-thesis' },
              rankedRow.moat ? h('p', { key: 'moat' }, h('strong', null, '壁垒与定价权 · '), rankedRow.moat) : null,
              rankedRow.priceRange ? h('p', { key: 'price' }, h('strong', null, '股价情景空间 · '), rankedRow.priceRange) : null) : null,
            h('div', { className: 'ep-stock-lenses' }, entries.map(({ perspective, impact }) =>
              h('section', { key: perspective.id, className: 'ep-stock-lens', 'data-lens-id': perspective.id },
                h('div', { className: 'ep-stock-lens-head' },
                  h('strong', null, perspective.title || PERSPECTIVE_TITLES[perspective.id]),
                  jumpTo('定位到该视角', '[data-perspective-id="' + perspective.id + '"]', true, 'jump-' + perspective.id, ticker)),
                Object.hasOwn(impact, 'shortTerm')
                  ? h('div', { className: 'ep-impact-periods' }, Object.keys(impactPeriods).map(period => companyPeriod(period, impact[period])))
                  : [
                      h('p', { key: 'why' }, h('strong', null, '传导分析 · '), renderImpactReason(h, impact.why)),
                      impact.watch ? h('p', { key: 'watch' }, h('strong', null, '怎么验证 · '), impact.watch) : null,
                    ])))))
      })))
  }

  function perspectiveCard(id, perspective, companies, rankings, initiallyOpen, deepMode = false) {
    const speculative = id === 'conspiracy'
    const argument = readPerspectiveReasoning(perspective?.reasoning)
    const critique = readPerspectiveCritique(perspective?.critique)
    const basisLabel = argument?.supportMode === 'documented' ? '已读事实与边界' : argument?.supportMode === 'conditional' ? '成立前提' : '欠缺什么'
    const mechanisms = perspective?.mechanisms || []
    const companyReasons = perspective && (!speculative || perspective.companyGap)
      ? perspectiveCompanyReasons(id, perspective, companies, rankings) : null
    const auditBlocks = [
      argument ? h('div', { key: 'reasoning', className: 'ep-reasoning' },
        h('p', null, h('strong', null, basisLabel + ' · '), renderStructuredClauses(h, argument.basis)),
        argument.quote ? h('p', null, h('q', null, argument.quote), ' · ',
          h('a', { href: argument.sourceRef, target: '_blank', rel: 'noopener noreferrer' }, '打开披露原文')) : null,
        argument.mechanism ? h('p', null, h('strong', null, '传导路径 · '), renderStructuredClauses(h, argument.mechanism)) : null,
        argument.difference ? h('p', null, h('strong', null, '样本差异 · '), renderStructuredClauses(h, argument.difference)) : null,
        h('p', null, h('strong', null, argument.supportMode === 'insufficient' ? '如何解除缺口 · ' : '如何推翻或区分 · '), renderStructuredClauses(h, argument.countercase))
      ) : h('p', { key: 'no-reasoning', className: 'ep-quiet-text' }, '旧报告未记录本视角的论证结构。'),
      !speculative && mechanisms.length ? h('div', { key: 'steps', className: 'ep-steps' },
        h('h4', null, '传导步骤'),
        h('ol', null, mechanisms.map((item, i) => h('li', { key: i }, item)))) : null,
    ].filter(Boolean)
    return h('details', { key: id, className: 'ep-perspective', 'data-perspective-id': id, open: initiallyOpen || undefined },
      h('summary', null,
        h('span', null, perspective?.title || PERSPECTIVE_TITLES[id]),
        argument ? h('span', { className: 'ep-lens-mode', 'data-mode': argument.supportMode }, reasoningModes[argument.supportMode]) : null,
        h('span', { className: 'ep-quiet-text' }, '置信度', dash(confidenceLabels[perspective?.confidence])),
        speculative ? h('span', { className: 'ep-badge' }, unverifiedNote) : null,
        !speculative && perspective?.companyImpacts?.length ? h('span', { className: 'ep-quiet-text' }, '公司理由 · ', perspective.companyImpacts.length) : null,
        critique ? h('span', {className:'ep-critique-preview'}, perspective.narrative?.replace(/^【[^】]{1,28}】\s*/u, '')) : null
      ),
      h('div', { className: 'ep-perspective-body' },
        renderNarrativeContent(h, perspective?.narrative),
        critique ? h('section', {className:'ep-critique', 'aria-label':'关键争点和验证'},
          h('h3', null, deepMode ? '关键分歧与验真清单' : '关键争点'),
          critique.question ? h('p', {className:'ep-critique-question'}, critique.question) : null,
          h('div', {className:'ep-critique-branches'},
            h('div', {className:'ep-branch ep-branch-yes'}, h('h4', null, deepMode ? '✓ 什么事实证明判断对了' : '什么支持这个判断'),
              renderStructuredClauses(h, critique.ifConfirmed || '待补支持该判断的观察')),
            h('div', {className:'ep-branch ep-branch-no'}, h('h4', null, deepMode ? '✕ 什么信号说明判断错了' : '什么会改变判断'),
              renderStructuredClauses(h, critique.ifRefuted || '待补能改变判断的观察'))),
          critique.quote ? h('p', {className:'ep-quiet-text'}, critique.sourceRef
            ? [h('q', {key:'quote'}, critique.quote), ' · ',
              h('a', {key:'source',href:critique.sourceRef,target:'_blank',rel:'noopener noreferrer'}, '打开原文')]
            : ['从原题出发 · ', h('q', {key:'quote'}, critique.quote)]) : null) : null,
        companyReasons,
        deepMode
          ? h('details', { className: 'ep-reasoning-drawer', 'data-reasoning-drawer': '' },
              h('summary', null, '查看推演前提、先例差异与底层步骤'),
              auditBlocks)
          : auditBlocks
      )
    )
  }

  function listBlock(key, label, items) {
    return h('section', { key, className: 'ep-note-block', ['data-' + key]: '' },
      h('h3', null, label),
      items?.length ? h('ul', null, items.map((text, i) => h('li', { key: i }, text))) : empty()
    )
  }

  function premiseAuditCard(audit) {
    if (!audit?.length) return null
    return h('section', { className: 'ep-premise-audit', 'data-premise-audit': '', 'aria-label': '总策略师前提裁决与顺延推演' },
      h('h3', null, '总策略师前提裁决与顺延推演'),
      h('p', { className: 'ep-quiet-text' }, '逐项审视前提是否站得住脚：错则指出漏洞并纠偏，对则沿产业链向下游深挖壁垒标的与股价弹性。'),
      h('div', { className: 'ep-audit-list' }, audit.map((row, index) =>
        h('article', { key: row.target + '-' + index, className: 'ep-audit-item', 'data-audit-target': row.target, 'data-audit-verdict': row.verdict },
          h('div', { className: 'ep-audit-head' },
            h('strong', null, auditTargetLabels[row.target] || row.target),
            h('span', { className: 'ep-audit-badge' }, auditVerdictLabels[row.verdict] || row.verdict)),
          h('p', null, h('strong', null, '原核心判断 · '), row.agentClaim),
          h('p', null, h('strong', null, '策略师裁决 · '), row.ruling),
          h('p', null, h('strong', null, '顺延向下推导 · '), row.continuation)
        )
      ))
    )
  }

  function logicCard(result, review) {
    if (!review) return null
    const field = (label, value) => h('p', null, h('strong', null, label + ' · '), value)
    return h('details', { className: 'ep-priority', 'data-logic-review': '' },
      h('summary', null, '经营净影响复核'),
      field('有利条件', review.upside), field('不利条件', review.downside),
      field('如何判断净效应', review.netTest),
      review.exposureQuote ? field('原题给定的公司敞口', review.exposureQuote) : null,
      review.exposureAnchor ? field('与公司披露对应的范围', review.exposureAnchor) : null,
      (review.companyExposures || []).map(entry => {
        const company = [...result.bullish, ...result.bearish].find(row => row.ticker.toUpperCase() === entry.ticker)
        return h('div', { key: entry.ticker }, h('strong', null, (company?.name || entry.ticker) + ' · ' + entry.ticker),
          entry.exposureQuote ? field('原题给定的公司敞口', entry.exposureQuote) : null,
          entry.exposureAnchor ? field('与公司披露对应的范围', entry.exposureAnchor) : null)
      }),
      field(review.recoveryBasis === 'unknown' ? '恢复时长未确定，如何跟踪' : '恢复时长的观察依据', review.recoveryTest),
      review.recoveryQuote ? h('p', null, h('q', null, review.recoveryQuote), ' · ',
        h('a', { href: review.recoverySourceRef, target: '_blank', rel: 'noopener noreferrer' }, '打开恢复依据原文')) : null,
      review.recoveryComparability ? field('可比条件与差异', review.recoveryComparability) : null,
      field('窗口内已实现和可能补回的影响', review.carryover),
      field('原情景仍成立时的反证', review.samePremiseFalsifier),
      review.changedPremise ? field('若情景前提改变', review.changedPremise) : null)
  }

  function confidenceCard(summary, dataGaps, graph) {
    const disclosures = []
    for (const chain of graph?.industries || []) {
      for (const node of chain.nodes) {
        for (const row of node.companies) {
          if (row.role !== 'candidate' || row.matchKind !== 'entity') continue
          const source = row.source
          if (source?.kind !== 'issuer-disclosure' || !source.locator || !source.document) continue
          const ref = evidenceReference({ source: source.document, url: source.url })
          if (ref.url) disclosures.push({ row, source, url: ref.url })
        }
      }
    }
    function showSource({ row, source, url }) {
      return h('div', { key: row.ticker },
        h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' },
          row.name + '《' + source.document + '》', source.page ? ' · 第 ' + source.page + ' 页' : ''),
        h('p', null, '定位片段　', h('q', null, source.locator)))
    }
    const grade = confidenceLabels[summary.confidence] || '未评定'
    return h('details', { className: 'ep-rating', 'data-confidence-explanation': '' },
      h('summary', null,
        h('strong', null, '经营判断置信度'),
        h('span', { className: 'ep-rating-grade' }, grade),
        h('span', { className: 'ep-rating-toggle' }, '评级依据')),
      summary.confidenceRationale
        ? h('p', { className: 'ep-rating-reason' }, h('strong', null, '本次理由　'), summary.confidenceRationale)
        : h('p', { className: 'ep-rating-reason' }, '原报告未单列评级理由。'),
      !summary.confidenceRationale && dataGaps?.length
        ? h('p', null, h('strong', null, '报告列出的缺口　'), dataGaps[0]) : null,
      disclosures.length ? h('div', { className: 'ep-rating-sources', 'data-rating-sources': '' },
        h('strong', null, '本次可核对的公司披露'),
        showSource(disclosures[0]),
        disclosures.length > 1 ? h('details', null, h('summary', null, '其余 ', disclosures.length - 1, ' 家公司披露'),
          disclosures.slice(1).map(showSource)) : null) : null,
      h('p', { className: 'ep-quiet-text' }, '这个等级评估现有材料对经营判断的支持程度。高置信需要能定位到具体公司的披露、清楚的传导路径和可以推翻判断的条件。股价表现和预测命中率需另行验证。'))
  }

  function verificationCard(result) {
    const plan = readVerificationPlan(result.verificationPlan)
    const question = plan?.question ?? result.openQuestions?.[0]
    const overturn = plan?.overturn ?? result.falsifiers?.[0]
    const item = (label, value) => value ? h('div', { key: label }, h('dt', null, label), h('dd', null, value)) : null
    return h('section', { className: 'ep-priority', 'data-priority': '', 'aria-label': '优先核验' },
      h('h3', null, '优先核验'),
      question ? h('p', { className: 'ep-verification-question' }, question) : null,
      plan || overturn ? h('details', { className: 'ep-verification-detail' },
        h('summary', null, plan ? '核验来源、时点与反证' : '什么事实会推翻判断'),
        h('dl', { className: 'ep-verification-fields' },
          item('去哪里查', plan?.source), item('何时查', plan?.timing), item('什么事实会推翻判断', overturn))) : null,
      !plan ? h('p', { className: 'ep-tip' }, question || overturn
        ? '这份报告未单列拟查来源与核验时点。' : '这份报告未列出核验问题或推翻条件。') : null)
  }

  function summaryCompaniesBar(bullish, bearish) {
    const bulls = [...(bullish || [])].sort((a, b) => b.score - a.score)
    const bears = [...(bearish || [])].sort((a, b) => a.score - b.score)
    if (!bulls.length && !bears.length) return null
    const pill = (row, isBull) => h('button', {
      key: (isBull ? 'bull-' : 'bear-') + row.ticker,
      type: 'button',
      className: 'ep-stock-pill ' + (isBull ? 'ep-stock-pill-bull' : 'ep-stock-pill-bear'),
      'data-direction': isBull ? 'bull' : 'bear',
      title: row.mechanism || row.moat || undefined,
      onClick: event => {
        const root = event.currentTarget.closest('[data-event-result-view]')
        if (!root) return
        const upper = row.ticker.toUpperCase()
        const target = root.querySelector('[data-synthesis-company="' + upper + '"]') ||
          root.querySelector('[data-company-row="' + upper + '"]')
        if (!target) return
        if (target.tagName === 'DETAILS' || Object.hasOwn(target, 'open')) target.open = true
        target.hidden = false
        target.scrollIntoView({ block: 'start' })
      },
    },
      h('span', { className: 'ep-arrow', 'aria-hidden': true }, isBull ? '▲' : '▼'),
      h('strong', null, row.name || row.ticker),
      h('span', { className: 'ep-mono' }, row.ticker),
      h('span', { className: 'ep-mono ep-pill-score' }, fmtScore(row.score))
    )
    return h('section', { className: 'ep-summary-companies', 'data-summary-companies': '', 'aria-label': '核心受影响公司速览' },
      h('div', { className: 'ep-summary-companies-head' },
        h('strong', null, '受影响核心公司预先速览'),
        h('span', { className: 'ep-quiet-text' }, '红 ▲ 潜在利好 ', bulls.length, ' 家 · 蓝 ▼ 潜在利空 ', bears.length, ' 家（点击可直达详情）')),
      h('div', { className: 'ep-summary-pill-wrap' },
        bulls.map(row => pill(row, true)),
        bears.map(row => pill(row, false)))
    )
  }

  function jumpTo(label, selector, expand = false, key, ticker) {
    return h('button', { key, type: 'button', onClick: event => {
      const target = event.currentTarget.closest('[data-event-result-view]')?.querySelector(selector)
      if (!target) return
      if (expand || target.tagName === 'DETAILS') target.open = true
      const company = ticker ? target.querySelector('[data-lens-company="' + ticker.toUpperCase() + '"]') : null
      const heading = company?.querySelector('strong') ?? target.querySelector(expand ? 'summary' : 'h2')
      if (heading) {
        if (!expand || company) heading.tabIndex = -1
        heading.focus({ preventScroll: true })
      }
      const destination = company ?? target
      destination.scrollIntoView({ block: 'start' })
    } }, label)
  }

  function focusPerspective(root, targetId, { solo = false } = {}) {
    if (!root) return
    const cards = root.querySelectorAll('details[data-perspective-id]')
    for (const card of cards) {
      const id = card.getAttribute('data-perspective-id')
      if (id === targetId) card.open = true
      else if (solo) card.open = false
    }
    const navButtons = root.querySelectorAll('[data-perspective-tab]')
    for (const btn of navButtons) {
      btn.setAttribute('data-active', btn.getAttribute('data-perspective-tab') === targetId ? 'true' : 'false')
    }
    const target = root.querySelector('details[data-perspective-id="' + targetId + '"]')
    if (target) target.scrollIntoView({ block: 'start' })
  }

  function setAllPerspectivesOpen(root, open) {
    if (!root) return
    for (const card of root.querySelectorAll('details[data-perspective-id]')) card.open = open
    for (const btn of root.querySelectorAll('[data-perspective-tab]')) btn.setAttribute('data-active', 'false')
  }

  function ResultView({ result = {}, onCopy, premiseDraft = '', onPremiseDraftChange, onContinueWithThesis, busy = false } = {}) {
    const { summary = {}, perspectives = [], bullish = [], bearish = [], lowConfidence = [] } = result
    const firstCompanyLens = perspectives.find(p=>p.companyImpacts?.some(impact=>impact.shortTerm || impact.longTerm))?.id
    const expandRichLenses = Boolean(firstCompanyLens || perspectives.some(p => p?.critique || p?.reasoning))
    const rankings = new Map([...bullish, ...bearish].map(row => [row.ticker.toUpperCase(), row]))
    const companies = new Map([...rankings].map(([ticker, row]) => [ticker, {name:row.name, link:row.segment}]))
    for (const chain of result.industryMap?.industries ?? []) {
      for (const node of chain.nodes) for (const row of node.companies) {
        const ticker = row.ticker.toUpperCase()
        if (!companies.has(ticker) || row.role === 'candidate') {
          companies.set(ticker, { name:row.name, link:chain.name + ' / ' + node.name })
        }
      }
    }
    const requestId = result.requestId ?? result.request_id
    const deepMode = result.reasoningProtocol === 'ep-r4' || requiresDeepDeduction(requestId)
    const review = result.reasoningProtocol === 'ep-r3' && requiresLogicReview(requestId)
      ? readLogicReview(result.logicReview) : null
    const premiseAudit = readPremiseAudit(result.premiseAudit)
    const userThesis = typeof result.userThesis === 'string' ? result.userThesis.trim() : ''
    const calculation = givenCalculation(React, result.event)
    let cutoff = null
    let dateNote = ''
    try {
      cutoff = researchCutoff(result.event)
      if (cutoff) {
        if (result.researchCutoff === cutoff) dateNote = '资料按截至日筛选，产业分类使用当前快照重建。'
        else if (!result.researchCutoff) dateNote = '原文指定资料截至日 ' + cutoff + '；旧记录未保存日期筛选回执。'
        else dateNote = '日期筛选回执与原文不同，请复核本次结果。'
        if ([...bullish, ...bearish].some(row => row.evidence?.some(entry => entry.date > cutoff))) {
          dateNote += '本记录含晚于截至日的公司材料，请复核结论。'
        }
      }
    } catch {
      dateNote = '原记录的资料截至日不明确，请核对事件原文。'
    }
    return h('div', { className: 'ep-result', 'data-event-result-view': '' },
      h('section', { className: 'ep-summary', 'data-summary-card': '', 'aria-label': '总体摘要' },
        h('details', { className: 'ep-source-event' },
          h('summary', null, h('span', null, '事件原文'), h('span', { className: 'ep-event-snippet', 'aria-hidden': true }, dash(result.event))),
          h('p', null, dash(result.event))),
        result.publicResearch ? h(PublicResearchView, { research: result.publicResearch, checks: result.factChecks, governance: result.governanceDisclosures, deepMode }) : null,
        result.governanceDisclosures?.length ? h(GovernanceDisclosures, { rows: result.governanceDisclosures, event: result.event, cutoff: result.researchCutoff }) : null,
        userThesis ? h('aside', { className: 'ep-user-thesis', 'data-user-thesis': '' },
          h('strong', null, '本轮指定/纠偏判断：'), h('span', null, userThesis)) : null,
        h('div', { className: 'ep-verdict' },
          h('span', { className: 'ep-section-label' }, deepMode ? '深度因果推演 · 策略总览' : review ? '公司经营影响' : '总体摘要'),
          h('h2', { className: 'ep-summary-event' }, review ? directionLabels[review.netDirection] : deepMode ? '多步传导与投资裁决' : '情景判断'),
          review?.netDirection === 'undetermined' && !summary.overall ? h('p', { className: 'ep-verdict-boundary' }, '现有依据未能确定哪一方占优。判断影响大小，还要核对公司的量价、成本及履约情况。') : null),
        calculation,
        h('details', { className: 'ep-overall' },
          h('summary', { 'aria-label': '阅读完整判断' },
            calculation ? h('span', { className: 'ep-section-label ep-model-label' }, '模型研究摘要') : null,
            summary.overall ? h('span', { className: 'ep-overview-snippet' }, summary.overall) : null,
            h('span', { className: 'ep-overview-toggle' }, '阅读完整判断')),
          h('p', null, dash(summary.overall))),
        summaryCompaniesBar(bullish, bearish),
        confidenceCard(summary, result.dataGaps, result.industryMap),
        h('dl', { className: 'ep-summary-meta' },
          h('div', null, h('dt', null, '预测窗口'), h('dd', { className: 'ep-mono' }, summary.horizonDays ? summary.horizonDays + ' 天' : '—')),
          h('div', null, h('dt', null, '市场定价'), h('dd', null, '未评估')),
          cutoff ? h('div', null, h('dt', null, result.researchCutoff === cutoff ? '资料截至' : '原文指定日期'), h('dd', null, h('time', { dateTime: cutoff }, cutoff))) : null,
          cutoff && Number.isFinite(Date.parse(result.reportedAt)) ? h('div', null, h('dt', null, '报告生成于'),
            h('dd', null, h('time', { dateTime: result.reportedAt }, new Date(result.reportedAt).toLocaleDateString('zh-CN')))) : null
        ),
        dateNote ? h('p', { className: 'ep-quiet-text', 'data-cutoff-note': '' }, dateNote) : null,
        h(IndustryMap, { graph: result.industryMap }),
        verificationCard(result),
        premiseAuditCard(premiseAudit),
        logicCard(result, review),
        typeof onContinueWithThesis === 'function' ? h('section', { className: 'ep-premise-override', 'data-premise-override': '', 'aria-label': '按你的判断继续推演' },
          h('div', { className: 'ep-premise-override-head' },
            h('strong', null, '对结论有不同看法？输入你的判断让团队顺延重构'),
            h('span', { className: 'ep-quiet-text' }, '策略师会先评估你的前提是否成立：若不成立会指出反例并纠偏，若成立则沿你的方向深挖上下游高壁垒标的与股价空间。')),
          h('textarea', {
            className: 'ep-premise-input',
            value: premiseDraft,
            maxLength: 1200,
            disabled: busy,
            placeholder: '例如：我认为本土自主可控将更快兑现，顺延推导昇腾链中可替代性最低、提价权最强的配套公司及未来股价弹性区间…',
            onChange: e => onPremiseDraftChange?.(e.target.value),
          }),
          h('div', { className: 'ep-premise-actions' },
            h('button', {
              type: 'button',
              className: 'ep-primary',
              'data-action': 'continue-with-thesis',
              disabled: busy || !(typeof premiseDraft === 'string' && premiseDraft.trim()),
              onClick: () => onContinueWithThesis(premiseDraft.trim()),
            }, busy ? '推演中…' : '按我的判断继续推演'))
        ) : null,
        h('nav', { className: 'ep-report-nav', 'aria-label': '报告导航' },
          premiseAudit?.length ? jumpTo('前提裁决', '[data-premise-audit]') : null,
          jumpTo('五个视角', '[data-perspectives]'), jumpTo('公司影响', '.ep-companies'),
          onCopy ? h('button', { type: 'button', className: 'ep-quiet', 'data-action': 'copy-result', onClick: () => onCopy(result) }, '复制结果') : null)
      ),
      h('section', { className: 'ep-perspectives', 'data-perspectives': '' },
        h('div', { className: 'ep-perspectives-head' },
          h('h2', { className: 'ep-section-heading' }, 'AI 推演 · 五视角演绎'),
          result.pipelineMode === 'multi-agent-4+1'
            ? h('span', { className: 'ep-pipeline-badge', 'data-pipeline-mode': result.pipelineMode }, deepMode ? '4+1 深度因果推演与前提纠偏' : '4+1 独立视角红蓝对抗')
            : null),
        h('p', { className: 'ep-quiet-text' }, result.pipelineMode === 'multi-agent-4+1'
          ? (deepMode
            ? '四位专家先沿多步因果独立推演、反方靶向挑刺，最后由总策略师审查核心前提（错则纠偏、对则顺推高壁垒高定价权标的与股价区间）。'
            : '由五位独立视角 Agent 分别推演（产业与政治先定主论点，反方 Agent 靶向证伪，最后由主裁决官综合定榜），信心指数最高 100。')
          : firstCompanyLens
            ? '信心指数衡量证据对该期限经营判断的支持程度，最高 100。'
            : '五个视角来自同一次分析。多次引用同一份材料，只计一份依据。'),
        h('nav', { className: 'ep-perspective-nav', 'data-perspectives-nav': '', 'aria-label': '五视角快速切换导航' },
          PERSPECTIVE_IDS.map(id => h('button', {
            key: id,
            type: 'button',
            className: 'ep-perspective-tab',
            'data-perspective-tab': id,
            'data-active': 'false',
            onClick: e => focusPerspective(e.currentTarget.closest('[data-perspectives]'), id, { solo: true }),
          }, h('span', { className: 'ep-lens-dot', 'aria-hidden': true }), PERSPECTIVE_TITLES[id])),
          h('div', { className: 'ep-nav-controls' },
            h('button', { type: 'button', 'data-action': 'expand-all-perspectives', onClick: e => setAllPerspectivesOpen(e.currentTarget.closest('[data-perspectives]'), true) }, '全部展开'),
            h('button', { type: 'button', 'data-action': 'collapse-all-perspectives', onClick: e => setAllPerspectivesOpen(e.currentTarget.closest('[data-perspectives]'), false) }, '全部收起'))),
        PERSPECTIVE_IDS.map(id => {
          const lens = perspectives.find(p => p.id === id)
          const open = id === firstCompanyLens || (expandRichLenses && Boolean(lens?.critique || lens?.reasoning || lens?.companyImpacts?.length))
          return perspectiveCard(id, lens, companies, rankings, open, deepMode)
        })
      ),
      h('section', { className: 'ep-companies', 'aria-label': '公司影响排序' },
        h('h2', { className: 'ep-section-heading' }, '公司影响'),
        h('p', { className: 'ep-quiet-text' }, '影响分（−100 至 +100）衡量情景影响强弱，不代表涨跌幅或概率。条件观察的方向仍待核验。'),
        companySynthesisSection(perspectives, companies, rankings),
        companyTable('bullish', '潜在利好', bullish, (a, b) => b.score - a.score, perspectives, deepMode),
        companyTable('bearish', '潜在利空', bearish, (a, b) => a.score - b.score, perspectives, deepMode)
      ),
      h('section', { className: 'ep-note-block', 'data-low-confidence': '' },
        h('h2', null, '待验证的假设'),
        lowConfidence.length ? h('ul', null, lowConfidence.map((item, i) =>
          h('li', { key: i },
            h('strong', null, dash(item.assumption)),
            h('p', null, '依据不足 · ', dash(item.why)),
            h('p', null, '观察 · ', dash(item.watch)),
            h('span', { className: 'ep-badge' }, unverifiedNote)
          )
        )) : empty()
      ),
      listBlock('falsifiers', '失效条件', result.falsifiers),
      listBlock('open-questions', '待核验问题', result.openQuestions),
      listBlock('data-gaps', '本次材料的数据缺口', result.dataGaps),
      result.disclaimers?.length ? listBlock('disclaimers', '说明', result.disclaimers) : null
    )
  }

  return ResultView
}
