import {
  PERSPECTIVE_IDS,
  PERSPECTIVE_TITLES,
  companyStrengthTier,
  companyTagDescriptor,
  directionToneClass,
  evaluateEvidenceBanner,
  evidenceReference,
  isObservationImpact,
  readPremiseAudit,
  readVerificationPlan,
} from '../../shared/contract.js'
import { companyImpactLabels, reasoningModes, readPerspectiveCompanyImpacts, readPerspectiveReasoning } from '../../shared/perspective-reasoning.js'
import { impactPeriods } from '../../shared/impact-periods.js'
import { readPerspectiveCritique } from '../../shared/perspective-critique.js'
import { readLogicReview, requiresDeepDeduction, requiresLogicReview } from '../../shared/logic-review.js'
import { contractGrossProfit } from '../../shared/contract-gross-profit.js'
import {
  CHAIN_SW_SECTOR_MAP,
  REGIME_ALIGNMENT_LABELS,
  SHOCK_TYPE_LABELS,
  evaluateCompanyRegime,
  readMacroRegime,
  realMetric,
} from '../../shared/regime-rules.js'
import { formatPctInterval, readEarningsBridge } from '../../shared/earnings-bridge.js'
import { PRICE_CLAIM_NOTE, hasConcreteFigure, splitPriceClaims } from '../../shared/price-claims.js'
import { EVIDENCE_NAME, IMPACT_NAME, METRIC_LEGEND, evidenceChip, evidenceIndexText, evidenceLevel, impactChip } from '../../shared/metric-labels.js'
import { createIndustryMap } from './industry-map.js'
import { createPublicResearchView } from './public-research.js'
import { createGovernanceDisclosures } from './governance-disclosures.js'
import { researchCutoff } from '../../shared/cutoff.js'

const confidenceLabels = { high: '高', medium: '中', low: '低' }
const horizonDirections = { bull: '潜在利好', bear: '潜在利空', undetermined: '方向待定' }
const directionSymbols = { bull: '▲', bear: '▼', undetermined: '◆' }
const directionLabels = { undetermined: '净方向未定', conditional: '经营方向取决于条件', supported: '有公司敞口依据的净方向' }
const scopeLabels = { exposure: '公司敞口', business: '业务关联' }
const auditTargetLabels = { ...PERSPECTIVE_TITLES, user: '用户判断分支', consensus: '市场主流共识' }
const auditVerdictLabels = { adopted: '✓ 采纳并深化', corrected: '✕ 纠偏重构', partially_adopted: '△ 部分采纳并修正' }
const MATRIX_LENS_IDS = ['politics', 'industry', 'history', 'adversarial']
const MATRIX_LENS_SHORT = { politics: '政治', industry: '产业链', history: '历史', adversarial: '反方' }
const REGIME_ICONS = {
  tailwind: { icon: '↗', short: '顺风' },
  headwind: { icon: '↘', short: '逆风' },
  liquidity_suppressed: { icon: '≋', short: '压制' },
  neutral: { icon: '—', short: '中性' },
}
const SCENARIO_SECTION_TITLE = '情景推演 · AI 初稿，未经证据复核，不进入榜单与命中统计'
const unverifiedNote = '未证实，不进入公司排序'
const dash = value => value == null || value === '' ? '—' : value

// Mark model-written stock-price / valuation targets inline as unverified.
function flagText(h, text) {
  if (typeof text !== 'string') return text
  const parts = splitPriceClaims(text)
  if (!parts.some(part => part.flagged)) return text
  return parts.map((part, i) => part.flagged
    ? h('mark', { key: i, className: 'ep-price-flag', 'data-price-claim': '', title: PRICE_CLAIM_NOTE },
      part.text, h('sup', { className: 'ep-price-flag-tag' }, '模型推测·未核'))
    : part.text)
}

function fmtScore(score) {
  if (!Number.isFinite(score)) return '—'
  return score > 0 ? '+' + score : String(score)
}

function fmtSigned(value, digits = null) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const text = digits === null ? String(value) : value.toFixed(digits)
  return value > 0 ? '+' + text : text
}

export function extractHeadlineSentence(overall, maxChars = 40) {
  if (typeof overall !== 'string') return ''
  const clean = overall.trim()
  if (!clean) return ''
  const sentenceEnd = clean.search(/[。！？!?\n]|(?<!\d)\.(?!\d)/u)
  const first = (sentenceEnd >= 0 ? clean.slice(0, sentenceEnd + 1) : clean).trim()
  const chars = [...first]
  if (chars.length <= maxChars) return first
  return chars.slice(0, Math.max(1, maxChars - 1)).join('') + '…'
}

export function renderCompanyTag(h, row, {
  isScenario = false,
  perspectives = [],
  colorScheme = 'red-up',
  onClick,
  key,
} = {}) {
  const desc = companyTagDescriptor(row, { isScenario, perspectives })
  const tone = directionToneClass(desc.direction, colorScheme)
  const regimeInfo = desc.regimeAlignment ? (REGIME_ICONS[desc.regimeAlignment] || null) : null
  const labelParts = [
    desc.arrow,
    desc.name,
    desc.strengthTier ? impactChip(desc.strengthTier) : null,
    desc.evidenceBadge ? '依据' + desc.evidenceBadge : null,
    regimeInfo ? '水位' + (REGIME_ALIGNMENT_LABELS[desc.regimeAlignment] || regimeInfo.short) : null,
    desc.crowdedBeforeEvent ? '事件前行业拥挤' : null,
  ].filter(Boolean)

  const TagElem = typeof onClick === 'function' ? 'button' : 'span'
  const props = {
    key: key ?? ((isScenario ? 'sc-' : desc.direction + '-') + (desc.ticker || desc.name)),
    className: 'ep-company-tag ' + tone + (isScenario ? ' ep-company-tag-scenario' : ''),
    'data-company-tag': desc.ticker || desc.name,
    'data-direction': desc.direction,
    'data-tone': tone,
    ...(isScenario ? { 'data-scenario-tag': 'true' } : {}),
    'aria-label': labelParts.join(' '),
    title: row?.mechanism || row?.regimeNote || undefined,
    ...(TagElem === 'button' ? { type: 'button', onClick } : {}),
  }

  return h(TagElem, props,
    h('span', { className: 'ep-tag-arrow', 'aria-hidden': true }, desc.arrow),
    h('strong', { className: 'ep-tag-name' }, desc.name),
    desc.strengthTier
      ? h('span', { className: 'ep-tag-strength', 'data-strength-tier': desc.strengthTier, title: IMPACT_NAME }, impactChip(desc.strengthTier))
      : null,
    h('span', { className: 'ep-tag-evidence', 'data-evidence-grade': desc.evidenceBadge }, desc.evidenceBadge),
    regimeInfo
      ? h('span', {
          className: 'ep-tag-regime',
          'data-regime-icon': desc.regimeAlignment,
          title: row?.regimeReason || REGIME_ALIGNMENT_LABELS[desc.regimeAlignment] || regimeInfo.short,
        }, regimeInfo.icon + regimeInfo.short)
      : null,
    desc.crowdedBeforeEvent
      ? h('span', {
          className: 'ep-tag-crowded',
          'data-crowded-icon': 'true',
          title: '事件前对应申万一级行业处于拥挤区间',
        }, '⚑拥挤')
      : null
  )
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
              return h('li', { key: j }, split ? [h('strong', { key: 'k' }, split[1].replace(/[：:\s]+$/u, '') + ' · '), flagText(h, split[2])] : flagText(h, item))
            }))
          : h('p', null, flagText(h, items[0] || sec.body)))
    }))
  }
  const paragraphs = text.split(/\n{1,}/u).map(s => s.trim()).filter(Boolean)
  if (paragraphs.length >= 2) {
    return h('div', { className: 'ep-narrative-paragraphs' }, paragraphs.map((p, idx) => h('p', { key: idx, className: 'ep-lens-narrative' }, flagText(h, p))))
  }
  return h('p', { className: 'ep-lens-narrative' }, flagText(h, text))
}

function renderImpactReason(h, why) {
  if (typeof why !== 'string' || !why.trim()) return dash(why)
  const parts = why.trim().split(/(?:^|[；;\s])(?=[1-4][）)]|[①②③④])/gu)
    .map(s => s.replace(/^[；;。\s]+/u, '').trim()).filter(Boolean)
  if (parts.length < 2) return flagText(h, why)
  return h('ul', { className: 'ep-impact-bullets' }, parts.map((item, i) => {
    const m = /^([1-4][）)]|[①②③④])\s*([^：:\n]{2,18}[：:])?(.+)$/su.exec(item)
    return h('li', { key: i }, m
      ? [h('strong', { key: 'h' }, m[1] + (m[2] ? ' ' + m[2] : ' ')), flagText(h, m[3].trim())]
      : flagText(h, item))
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

function fmtMetricEntry(entry, signed = false) {
  const m = realMetric(entry)
  if (!m) return '—'
  const val = typeof m.value === 'number'
    ? (signed ? fmtSigned(m.value) : String(m.value))
    : String(m.value)
  const unit = m.unit && m.unit !== 'score' && m.unit !== 'enum' && m.unit !== 'index'
    ? (m.unit === '%' || m.unit === 'bp' ? m.unit : ' ' + m.unit)
    : ''
  const pct = typeof m.pct5y === 'number' ? '（5Y分位 ' + m.pct5y + '）' : ''
  return val + unit + pct
}

export function renderMacroRegimeCard(h, rawRegime) {
  const regime = readMacroRegime(rawRegime)
  if (!regime) {
    return h('section', {
      key: 'macro-regime',
      className: 'ep-macro-card ep-macro-empty',
      'data-macro-regime-card': 'empty',
      'aria-label': '宏观水位',
    },
      h('div', { className: 'ep-macro-head' }, h('h3', null, '宏观水位')),
      h('p', { className: 'ep-empty' }, '本报告无水位快照')
    )
  }

  const scores = regime.scores || {}
  const scoreItems = [
    ['水源', scores.waterSourceScore],
    ['抵押品压力', scores.collateralStressScore],
    ['风险偏好', scores.riskAppetiteScore],
    ['综合流动性', scores.compositeLiquidityScore],
    ['人民币流动性', scores.cnyLiquidityScore],
  ]
  const shock = realMetric(regime.shock?.dominantShock)
  const spread4w = realMetric(regime.shock?.riskMinusHavenSpread4w)
  const usd = regime.usd || {}
  const cny = regime.cny || {}
  const swSectors = regime.swSectors || {}
  const indices = regime.indices || {}
  const nb = regime.northboundWeights || {}
  const commodities = regime.commodities || {}
  const mapping = regime.macroMapping || {}

  return h('section', {
    key: 'macro-regime',
    className: 'ep-macro-card' + (regime.stale ? ' ep-macro-stale' : ''),
    'data-macro-regime-card': regime.snapshotId,
    'aria-label': '宏观水位',
  },
    h('div', { className: 'ep-macro-head' },
      h('div', { className: 'ep-macro-title-group' },
        h('h3', null, '宏观水位'),
        h('span', { className: 'ep-mono ep-tag' }, regime.snapshotId),
        h('time', { className: 'ep-quiet-text', dateTime: regime.asOf }, '截至 ' + regime.asOf)),
      regime.stale
        ? h('span', { className: 'ep-amber-badge', 'data-macro-stale': 'true' }, '快照距研究日已超 10 天（stale）')
        : null),
    shock ? h('p', { className: 'ep-macro-shock' },
      h('strong', null, '主导冲击 · '),
      shock.label ? shock.label + '（' + shock.value + '）' : String(shock.value),
      spread4w ? ' · 风险-避险 4 周价差 ' + fmtMetricEntry(spread4w, true) : ''
    ) : null,
    h('dl', { className: 'ep-macro-scores', 'aria-label': '五项宏观流动性打分' },
      scoreItems.map(([label, metric]) => {
        const m = realMetric(metric)
        const num = m && typeof m.value === 'number' ? m.value : null
        return h('div', { key: label, className: 'ep-macro-score-cell' },
          h('dt', null, label),
          h('dd', { className: 'ep-mono' }, num !== null ? fmtSigned(num) : '—'))
      })),
    h('details', { className: 'ep-macro-details' },
      h('summary', null, '展开全部水位指标与数据出处'),
      h('div', { className: 'ep-macro-detail-grid' },
        h('section', { key: 'usd', className: 'ep-macro-group' },
          h('h4', null, '美元流动性与利率'),
          h('ul', null, [
            ['美元净流动性', fmtMetricEntry(usd.netLiquidity) + (realMetric(usd.netLiquidityChange4w) ? '，4周变化 ' + fmtMetricEntry(usd.netLiquidityChange4w, true) : '')],
            ['TGA 账户', fmtMetricEntry(usd.tga)],
            ['隔夜逆回购 RRP', fmtMetricEntry(usd.rrp)],
            ['SOFR - IORB', fmtMetricEntry(usd.sofrMinusIorb, true)],
            ['VIX / DXY', fmtMetricEntry(usd.vix) + ' / ' + fmtMetricEntry(usd.dxy)],
            ['美债 10Y / 2Y / 10Y-2Y', fmtMetricEntry(usd.ust10y) + ' / ' + fmtMetricEntry(usd.ust2y) + ' / ' + fmtMetricEntry(usd.spread10y2y)],
          ].map(([k, v]) => h('li', { key: k }, h('strong', null, k + '：'), v)))),
        h('section', { key: 'cny', className: 'ep-macro-group' },
          h('h4', null, '人民币流动性与汇率'),
          h('ul', null, [
            ['DR007', fmtMetricEntry(cny.dr007)],
            ['3M AAA 同业存单', fmtMetricEntry(cny.ncdAaa3m)],
            ['USD/CNY 中间价 / USD/CNH', fmtMetricEntry(cny.usdcnyMid) + ' / ' + fmtMetricEntry(cny.usdcnh)],
          ].map(([k, v]) => h('li', { key: k }, h('strong', null, k + '：'), v)))),
        Object.keys(swSectors).length ? h('section', { key: 'sw', className: 'ep-macro-group' },
          h('h4', null, '申万一级行业（1周 / 4周 / 5年分位）'),
          h('ul', null, Object.entries(swSectors).map(([sector, row]) => {
            const r1 = realMetric(row?.return1w)
            const r4 = realMetric(row?.return4w)
            const p5 = realMetric(row?.pct5y)
            const pctVal = p5?.value ?? r1?.pct5y ?? '—'
            return h('li', { key: sector },
              h('strong', null, sector + '：'),
              (r1 ? fmtSigned(r1.value) + '%' : '—') + ' / ' +
              (r4 ? fmtSigned(r4.value) + '%' : '—') + ' / 分位 ' + pctVal)
          }))) : null,
        Object.keys(commodities).length ? h('section', { key: 'cmd', className: 'ep-macro-group' },
          h('h4', null, '大宗商品库存与供需状态'),
          h('ul', null, [
            commodities.copper ? ['铜 (copper)', '仓单 ' + fmtMetricEntry(commodities.copper.shfeRegisteredWarrants) +
              '（4周 ' + fmtMetricEntry(commodities.copper.warrantsChange4wPct, true) + '），沪铜 ' +
              fmtMetricEntry(commodities.copper.shfePrice) + '（4周 ' + fmtMetricEntry(commodities.copper.priceChange4wPct, true) +
              '），供需状态 ' + dash(realMetric(commodities.copper.supplyState)?.value)] : null,
            commodities.crude ? ['原油 (crude)', '美商业库存4周 ' + fmtMetricEntry(commodities.crude.usCommercialInventoryChange4wPct, true) +
              '，WTI 4周 ' + fmtMetricEntry(commodities.crude.priceChange4wPct, true) +
              '，供需状态 ' + dash(realMetric(commodities.crude.supplyState)?.value)] : null,
            commodities.gold ? ['黄金 (gold)', 'GLD持仓4周 ' + fmtMetricEntry(commodities.gold.gldHoldingsChange4wPct, true) +
              '，供需状态 ' + dash(realMetric(commodities.gold.supplyState)?.value)] : null,
          ].filter(Boolean).map(([k, v]) => h('li', { key: k }, h('strong', null, k + '：'), v)))) : null,
        (Object.keys(indices).length || Object.keys(nb).length || Object.keys(mapping).length)
          ? h('section', { key: 'idx', className: 'ep-macro-group' },
              h('h4', null, '指数、北向权重与跨资产水位映射'),
              h('ul', null, [
                ...Object.entries(indices).map(([name, row]) => {
                  const r1 = realMetric(row?.return1w)
                  const r4 = realMetric(row?.return4w)
                  const p5 = realMetric(row?.pct5y)
                  return [name, (r1 ? fmtSigned(r1.value) + '%' : '—') + ' / ' + (r4 ? fmtSigned(r4.value) + '%' : '—') + ' / 分位 ' + (p5?.value ?? r1?.pct5y ?? '—')]
                }),
                ...Object.entries(nb).map(([, row]) => {
                  const q2 = realMetric(row?.q2)
                  const q3 = realMetric(row?.q3)
                  return [row?.label || '北向权重', (q2 ? q2.value + '%' : '—') + ' → ' + (q3 ? q3.value + '%' : '—')]
                }),
                Object.keys(mapping).length
                  ? ['跨资产水位映射', [
                      realMetric(mapping.usTech) ? '美股科技 ' + realMetric(mapping.usTech).value : null,
                      realMetric(mapping.gold) ? '黄金 ' + realMetric(mapping.gold).value : null,
                      realMetric(mapping.ustLong) ? '长端美债 ' + realMetric(mapping.ustLong).value : null,
                    ].filter(Boolean).join(' · ')]
                  : null,
              ].filter(Boolean).map(([k, v]) => h('li', { key: k }, h('strong', null, k + '：'), v))))
          : null),
      h('p', { className: 'ep-quiet-text ep-macro-source' },
        '数据出处：', dash(regime.source), '（截至 ', dash(regime.asOf), ' · 仅使用 provenance=real 实测序列）'))
  )
}

export function renderScenarioSection(h, scenarioCandidates, { perspectives = [], colorScheme = 'red-up' } = {}) {
  const isLegacyMissing = scenarioCandidates === undefined
  const items = Array.isArray(scenarioCandidates) ? scenarioCandidates : []
  return h('section', {
    key: 'scenario-section',
    className: 'ep-scenario-section',
    'data-scenario-section': '',
    'aria-label': SCENARIO_SECTION_TITLE,
  },
    h('div', { className: 'ep-scenario-head' },
      h('h3', { className: 'ep-scenario-title' }, SCENARIO_SECTION_TITLE),
      !isLegacyMissing ? h('span', { className: 'ep-quiet-text' }, items.length + ' 家') : null),
    isLegacyMissing
      ? h('p', { className: 'ep-empty' }, '本报告无此项')
      : items.length === 0
        ? h('p', { className: 'ep-empty' }, '本次无情景推演候选')
        : [
            h('div', { key: 'tags', className: 'ep-tag-wrap' },
              items.map((row, idx) => renderCompanyTag(h, row, {
                key: 'sc-tag-' + row.ticker + '-' + idx,
                isScenario: true,
                perspectives,
                colorScheme,
              }))),
            h('details', { key: 'details', className: 'ep-scenario-details' },
              h('summary', null, '查看情景推演传导与观察指标（', items.length, ' 家）'),
              h('ul', { className: 'ep-scenario-list' }, items.map((row, idx) =>
                h('li', { key: row.ticker + '-' + idx, className: 'ep-scenario-item', 'data-scenario-row': row.ticker },
                  h('div', { className: 'ep-scenario-item-head' },
                    renderCompanyTag(h, row, { isScenario: true, perspectives, colorScheme }),
                    h('span', { className: 'ep-mono ep-quiet-text' }, row.ticker, row.market ? ' · ' + row.market : ''),
                    row.shockType ? h('span', { className: 'ep-tag' }, SHOCK_TYPE_LABELS[row.shockType] || row.shockType) : null),
                  h('p', null, h('strong', null, '推演机制 · '), flagText(h, dash(row.mechanism))),
                  row.regimeNote ? h('p', { className: 'ep-quiet-text' }, h('strong', null, '宏观水位 · '), row.regimeNote) : null,
                  row.watch ? h('p', { className: 'ep-quiet-text' }, h('strong', null, '跟踪指标 · '), row.watch) : null)
              ))),
          ]
  )
}

export function createResultView(React) {
  const h = React.createElement
  const hasHooks = typeof React.useState === 'function'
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

  function renderRowRegimeAndBridge(row) {
    const bridge = readEarningsBridge(row.earningsBridge)
    const hasRegime = Boolean(row.regimeAlignment || row.crowdedBeforeEvent === true || row.multipleCap !== undefined || row.shockType || row.regimeNote)
    return [
      hasRegime ? h('div', { key: 'regime-badges', className: 'ep-row-regime-badges' },
        row.regimeAlignment
          ? h('span', {
              key: 'align',
              className: 'ep-tag ep-regime-badge',
              'data-row-regime': row.regimeAlignment,
              title: row.regimeReason || undefined,
            }, '水位 · ' + (REGIME_ALIGNMENT_LABELS[row.regimeAlignment] || row.regimeAlignment))
          : null,
        row.crowdedBeforeEvent === true
          ? h('span', { key: 'crowd', className: 'ep-amber-badge', 'data-row-crowded': 'true' }, '⚑ 事件前行业拥挤')
          : null,
        row.multipleCap !== undefined && row.multipleCap !== null
          ? h('span', { key: 'mcap', className: 'ep-tag ep-mono' }, '倍数上限 ' + row.multipleCap)
          : null,
        row.shockType
          ? h('span', { key: 'shock', className: 'ep-tag' }, SHOCK_TYPE_LABELS[row.shockType] || row.shockType)
          : null,
        row.regimeNote
          ? h('p', { key: 'rnote', className: 'ep-quiet-text' }, '水位解释 · ', row.regimeNote)
          : null
      ) : null,
      bridge?.status === 'complete'
        ? h('div', { key: 'bridge-ok', className: 'ep-earnings-bridge', 'data-earnings-bridge': 'complete' },
            h('p', null,
              h('strong', null, '盈利桥区间 · '),
              '营收 ', h('span', { className: 'ep-mono' }, formatPctInterval(bridge.deltaRevenuePct)),
              ' / 毛利 ', h('span', { className: 'ep-mono' }, formatPctInterval(bridge.deltaGrossProfitPct))),
            bridge.note ? h('p', { className: 'ep-quiet-text' }, bridge.note) : null)
        : bridge?.status === 'incomplete'
          ? h('div', { key: 'bridge-gap', className: 'ep-earnings-bridge ep-earnings-bridge-incomplete', 'data-earnings-bridge': 'incomplete' },
              h('p', { className: 'ep-quiet-text' }, '盈利桥未完成 · 缺少：', bridge.missing.join('、')))
          : null,
    ]
  }

  function companyTable(key, title, rows, compare, perspectives, deepMode = false, colorScheme = 'red-up') {
    const ranked = rows.filter(row => !row.perspectives?.includes('conspiracy')).sort(compare)
    const sideDir = key === 'bullish' ? 'bull' : 'bear'
    const scoreTone = directionToneClass(sideDir, colorScheme)
    const table = (companies, label) => h('table', { 'aria-label': label },
      h('thead', null, h('tr', null, ['代码', '名称', '市场', '影响机制', '观察指标', '公司依据', IMPACT_NAME].map(labelText =>
        h('th', { key: labelText, scope: 'col' }, labelText)
      ))),
      h('tbody', null, companies.map((row, index) =>
        h('tr', { key: row.ticker + '-' + index, 'data-company-row': row.ticker },
          h('td', { className: 'ep-mono ep-ticker' }, dash(row.ticker)),
          h('td', { className: 'ep-name' }, dash(row.name),
            row.needsVerify ? h('p', { className: 'ep-quiet-text' }, '待核验 · ', dash(row.verifyReason)) : null),
          h('td', { className: 'ep-mono ep-market' }, dash(row.market)),
          h('td', { className: 'ep-mechanism', 'data-label': '影响机制' }, flagText(h, dash(row.mechanism)),
            row.moat ? h('p', { className: 'ep-company-moat' }, h('strong', null, '壁垒与定价权 · '), flagText(h, row.moat)) : null,
            row.priceRange ? h('p', { className: 'ep-company-price', 'data-legacy-price-range': '', title: PRICE_CLAIM_NOTE },
              h('strong', null, '股价情景空间（旧版·模型推测·未核） · '), row.priceRange) : null,
            h('div', { className: 'ep-lens-links' }, perspectives.filter(p => p.id !== 'conspiracy' && row.perspectives?.includes(p.id) &&
              (deepMode || p.companyImpacts?.some(impact => impact.ticker === row.ticker.toUpperCase())))
              .map(p => jumpTo(p.title, '[data-perspective-id="' + p.id + '"]', true, p.id, row.ticker)))),
          h('td', { className: 'ep-watch', 'data-label': '观察指标', title: row.watch ? undefined : '尚缺观察指标' }, dash(row.watch)),
          h('td', { className: 'ep-proof', 'data-label': '公司依据' },
            companyEvidence(row),
            h('p', { className: 'ep-quiet-text' }, EVIDENCE_NAME + ' · ', evidenceLevel(row.confidence)),
            ...renderRowRegimeAndBridge(row)
          ),
          h('td', { className: 'ep-score ' + scoreTone, 'data-label': IMPACT_NAME },
            h('strong', null, companyStrengthTier(row.score) || '—'), ' ', h('span', { className: 'ep-mono ep-quiet-text' }, fmtScore(row.score)))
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

  function companyPeriod(period, impact, colorScheme = 'red-up') {
    if (!impact) return h('section', { key: period, className: 'ep-impact-period', 'data-impact-period': period },
      h('div', { className: 'ep-impact-head' }, h('h4', null, impactPeriods[period]), h('span', { className: 'ep-quiet-text' }, '待补判断')))
    const tone = directionToneClass(impact.direction, colorScheme)
    return h('section', { key: period, className: 'ep-impact-period', 'data-impact-period': period, 'data-impact-direction': impact.direction },
      h('div', { className: 'ep-impact-head' },
        h('h4', null, impactPeriods[period]),
        h('span', { className: 'ep-impact-direction ' + tone }, (directionSymbols[impact.direction] || '') + ' ' + horizonDirections[impact.direction]),
        h('span', { className: 'ep-impact-confidence' }, EVIDENCE_NAME + ' ', h('strong', { className: 'ep-mono' },
          evidenceIndexText(impact.confidenceIndex, { withName: false }))),
        !impact.citations?.length && hasConcreteFigure(impact.why)
          ? h('span', { className: 'ep-uncited-badge', 'data-uncited-figure': '', title: '理由里有具体数字，但这一期限没有附依据原文，请自行核对出处。' }, '数字未附出处')
          : null),
      h('p', null, h('strong', null, '为什么 · '), renderImpactReason(h, impact.why)),
      impact.confidenceBasis ? h('p', null, h('strong', null, '支持度依据 · '), impact.confidenceBasis) : null,
      impact.watch ? h('p', null, h('strong', null, '怎么验证 · '), impact.watch) : null,
      impact.citations?.length ? h('details', { className: 'ep-impact-sources' },
        h('summary', null, '依据原文 · ', impact.citations.length),
        h('ul', null, impact.citations.map(cite => h('li', { key: cite.sourceRef }, h('q', null, cite.quote), ' · ',
          h('a', { href: cite.sourceRef, target: '_blank', rel: 'noopener noreferrer' }, '打开原文'))))) : null)
  }

  function perspectiveCompanyReasons(id, perspective, companies, rankings, colorScheme = 'red-up') {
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
            impact.direction ? h('span', { className: 'ep-lens-mode ' + directionToneClass(impact.direction, colorScheme) }, companyImpactLabels[impact.direction]) : null),
          info?.link ? h('p', { className: 'ep-quiet-text' }, info.link) : null,
          Object.hasOwn(impact, 'shortTerm') ? h('div', { className: 'ep-impact-periods' }, Object.keys(impactPeriods).map(period => companyPeriod(period, impact[period], colorScheme))) :
          h('p', null, legacy ? (impact.mechanism
            ? [h('strong', { key: 'label' }, '当时的公司榜判断 · '), impact.mechanism]
            : '原报告只列出了标的，未逐只记录本视角的理由。')
            : [h('strong', { key: 'label' }, '为什么 · '), impact.why]),
          impact.watch ? h('p', null, h('strong', null, '怎么验证 · '), impact.watch) : null)
      })) : null)
  }

  function collectCompanyImpactEntries(perspectives, companies, rankings) {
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
    const maxConfidence = entries => Math.max(0, ...entries.flatMap(({ impact }) =>
      [impact.shortTerm?.confidenceIndex, impact.longTerm?.confidenceIndex].filter(Number.isFinite)))
    const stocks = [...grouped.values()].sort((a, b) => {
      const aRanked = rankings.has(a.ticker) ? 1 : 0
      const bRanked = rankings.has(b.ticker) ? 1 : 0
      if (bRanked !== aRanked) return bRanked - aRanked
      if (b.entries.length !== a.entries.length) return b.entries.length - a.entries.length
      return maxConfidence(b.entries) - maxConfidence(a.entries) || a.ticker.localeCompare(b.ticker)
    })
    return stocks.map(stock => ({
      ...stock,
      info: companies.get(stock.ticker),
      rankedRow: rankings.get(stock.ticker),
    }))
  }

  function normalizePeriodImpact(impact, period) {
    if (!impact) return null
    if (Object.hasOwn(impact, 'shortTerm') || Object.hasOwn(impact, 'longTerm')) {
      return impact[period] || null
    }
    if (period === 'shortTerm' && impact.direction) {
      return {
        direction: impact.direction,
        confidenceIndex: null,
        why: impact.why || '',
        confidenceBasis: '',
        watch: impact.watch || '',
        citations: [],
      }
    }
    return null
  }

  function hasPeriodDisagreement(entries, period) {
    const dirs = new Set()
    for (const { impact } of entries) {
      const cell = normalizePeriodImpact(impact, period)
      if (cell?.direction === 'bull' || cell?.direction === 'bear') {
        dirs.add(cell.direction)
      }
    }
    return dirs.size > 1
  }

  function companyMatrixSection(stocks, { colorScheme = 'red-up', expandedCell, onToggleCell, hidden = false } = {}) {
    if (!stocks.length) return null
    const periods = ['shortTerm', 'longTerm']
    const periodShort = { shortTerm: '短期', longTerm: '中长期' }

    const toggleDomCell = (btn, cellKey) => {
      if (typeof onToggleCell === 'function') {
        onToggleCell(cellKey)
      }
      const root = btn?.closest?.('[data-company-matrix]')
      if (!root) return
      for (const panel of root.querySelectorAll('[data-matrix-detail-key]')) {
        const match = panel.getAttribute('data-matrix-detail-key') === cellKey
        panel.hidden = match ? !panel.hidden : true
      }
    }

    const allPopulatedDetails = []
    const bodyRows = stocks.map(({ ticker, entries, info, rankedRow }) => {
      const byLens = new Map(entries.map(e => [e.perspective.id, e]))
      const stDivergent = hasPeriodDisagreement(entries, 'shortTerm')
      const ltDivergent = hasPeriodDisagreement(entries, 'longTerm')
      const divergent = stDivergent || ltDivergent
      const displayName = info?.name || rankedRow?.name || ticker

      const cells = MATRIX_LENS_IDS.flatMap(lensId => periods.map(period => {
        const entry = byLens.get(lensId)
        const cell = entry ? normalizePeriodImpact(entry.impact, period) : null
        const cellKey = ticker + ':' + lensId + ':' + period
        if (!cell) {
          return h('td', { key: cellKey, className: 'ep-matrix-cell ep-matrix-cell-empty' }, '—')
        }
        allPopulatedDetails.push({ cellKey, displayName, lensId, period, cell, perspective: entry.perspective })
        const symbol = directionSymbols[cell.direction] || '◆'
        const tone = directionToneClass(cell.direction, colorScheme)
        const confText = Number.isFinite(cell.confidenceIndex) ? String(cell.confidenceIndex) : '—'
        const isExpanded = expandedCell === cellKey
        const ariaLabel = [
          displayName,
          MATRIX_LENS_SHORT[lensId],
          periodShort[period],
          horizonDirections[cell.direction] || '方向待定',
          evidenceIndexText(cell.confidenceIndex),
        ].join(' ')
        return h('td', { key: cellKey, className: 'ep-matrix-cell' },
          h('button', {
            type: 'button',
            className: 'ep-matrix-cell-btn ' + tone + (isExpanded ? ' ep-matrix-cell-open' : ''),
            'data-matrix-cell': cellKey,
            'data-direction': cell.direction,
            'aria-label': ariaLabel,
            'aria-expanded': isExpanded ? 'true' : 'false',
            onClick: e => toggleDomCell(e.currentTarget, cellKey),
          },
            h('span', { className: 'ep-matrix-sym', 'aria-hidden': true }, symbol),
            h('span', { className: 'ep-mono ep-matrix-conf' }, confText)))
      }))

      return h('tr', {
        key: 'row-' + ticker,
        className: 'ep-matrix-row' + (divergent ? ' ep-matrix-row-divergent' : ''),
        'data-matrix-row': ticker,
        ...(divergent ? { 'data-divergent': 'true' } : {}),
      },
        h('th', { scope: 'row', className: 'ep-matrix-company-cell' },
          h('div', { className: 'ep-matrix-company-head' },
            h('strong', null, displayName),
            h('span', { className: 'ep-mono ep-quiet-text' }, ticker)),
          divergent
            ? h('span', {
                className: 'ep-amber-badge ep-divergence-badge',
                'data-divergence-badge': 'true',
              }, '视角分歧')
            : null),
        ...cells)
    })

    return h('section', {
      key: 'company-matrix',
      className: 'ep-company-matrix',
      'data-company-matrix': '',
      'aria-label': '公司 × 视角影响矩阵',
      hidden: hidden || undefined,
    },
      h('p', { className: 'ep-quiet-text' },
        '默认展示公司 × 视角分期矩阵（点击任意单元格可展开理由与引文；同一公司同一期限多空不一致时整行高亮标注「视角分歧」）。'),
      h('div', { className: 'ep-matrix-scroll' },
        h('table', { className: 'ep-matrix-table', 'aria-label': '公司与四视角短中长期影响矩阵' },
          h('thead', null,
            h('tr', null,
              h('th', { rowSpan: 2, scope: 'col', className: 'ep-matrix-company-col' }, '公司'),
              ...MATRIX_LENS_IDS.map(lensId =>
                h('th', { key: lensId, colSpan: 2, scope: 'colgroup', className: 'ep-matrix-lens-group' }, MATRIX_LENS_SHORT[lensId])
              )),
            h('tr', null,
              ...MATRIX_LENS_IDS.flatMap(lensId => periods.map(period =>
                h('th', { key: lensId + '-' + period, scope: 'col', className: 'ep-matrix-period-col' }, periodShort[period])
              )))),
          h('tbody', null, bodyRows))),
      allPopulatedDetails.map(({ cellKey, displayName, lensId, period, cell, perspective }) => {
        const open = expandedCell === cellKey
        return h('article', {
          key: 'detail-' + cellKey,
          className: 'ep-matrix-detail-drawer',
          'data-matrix-detail-key': cellKey,
          hidden: !open || undefined,
        },
          h('div', { className: 'ep-matrix-detail-box' },
            h('div', { className: 'ep-matrix-detail-head' },
              h('strong', null, displayName + ' · ' + (perspective.title || PERSPECTIVE_TITLES[lensId]) + ' · ' + impactPeriods[period]),
              h('span', { className: 'ep-lens-mode ' + directionToneClass(cell.direction, colorScheme) },
                (directionSymbols[cell.direction] || '') + ' ' + horizonDirections[cell.direction]),
              h('span', { className: 'ep-mono ep-quiet-text' },
                evidenceIndexText(cell.confidenceIndex))),
            h('p', null, h('strong', null, '理由 · '), renderImpactReason(h, cell.why)),
            cell.confidenceBasis ? h('p', null, h('strong', null, '支持度依据 · '), cell.confidenceBasis) : null,
            cell.watch ? h('p', null, h('strong', null, '核验指标 · '), cell.watch) : null,
            cell.citations?.length ? h('ul', { className: 'ep-matrix-citations' },
              cell.citations.map((cite, idx) => h('li', { key: cite.sourceRef + '-' + idx },
                h('q', null, cite.quote), ' · ',
                h('a', { href: cite.sourceRef, target: '_blank', rel: 'noopener noreferrer' }, '打开原文')))) : null))
      }))
  }

  function companySynthesisSection(stocks, { colorScheme = 'red-up', hidden = false, legacyFallbackRows = null } = {}) {
    if (!stocks.length) {
      const legacyRows = Array.isArray(legacyFallbackRows) ? legacyFallbackRows : []
      return h('section', {
        key: 'synthesis-fallback',
        className: 'ep-stock-synthesis ep-stock-cards-fallback',
        'data-company-synthesis': '',
        'data-matrix-fallback': 'cards',
        'aria-label': '公司影响卡片视图',
      },
        h('div', { className: 'ep-synthesis-header' },
          h('div', null,
            h('h3', { className: 'ep-synthesis-title' }, '公司影响卡片视图', legacyRows.length ? ' · ' + legacyRows.length + ' 家' : ''),
            h('p', { className: 'ep-quiet-text' }, '本报告无分视角公司矩阵记录，已自动退回卡片视图。'))),
        legacyRows.length
          ? h('div', { className: 'ep-stock-list' }, legacyRows.map((row, idx) => {
              const tone = directionToneClass(row.direction, colorScheme)
              return h('article', {
                key: row.ticker + '-' + idx,
                className: 'ep-stock-card',
                'data-synthesis-company': row.ticker,
                'data-stock-dir': row.direction,
              },
                h('div', { className: 'ep-stock-head' },
                  h('div', { className: 'ep-stock-identity' },
                    h('span', { className: 'ep-stock-dir-badge ' + tone },
                      (row.direction === 'bear' ? '▼ 利空' : '▲ 利好') + (companyStrengthTier(row.score) ? ' · ' + impactChip(companyStrengthTier(row.score)) : '')),
                    h('strong', null, dash(row.name)),
                    h('span', { className: 'ep-mono ep-ticker' }, dash(row.ticker)))),
                h('div', { className: 'ep-stock-body' },
                  h('p', null, h('strong', null, '影响机制 · '), flagText(h, dash(row.mechanism))),
                  row.watch ? h('p', { className: 'ep-quiet-text' }, h('strong', null, '观察指标 · '), row.watch) : null))
            }))
          : null)
    }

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
    return h('section', {
      key: 'synthesis',
      className: 'ep-stock-synthesis',
      'data-company-synthesis': '',
      'aria-label': '相关个股深度研判',
      hidden: hidden || undefined,
    },
      h('div', { className: 'ep-synthesis-header' },
        h('div', null,
          h('h3', { className: 'ep-synthesis-title' }, '相关个股深度研判 · ', stocks.length, ' 家'),
          h('p', { className: 'ep-quiet-text' }, '按利好（▲）/ 利空（▼）分区，默认展开前 2 家，点击卡片或下方按钮可随时切换。')),
        h('div', { className: 'ep-synthesis-toolbar', 'data-synthesis-toolbar': '' },
          h('button', { type: 'button', 'data-synthesis-filter': 'all', 'data-active': 'true', onClick: e => filterStocks(e.currentTarget, 'all') }, '全部 · ', stocks.length),
          h('button', { type: 'button', className: 'ep-filter-bull ' + directionToneClass('bull', colorScheme), 'data-synthesis-filter': 'bull', 'data-active': 'false', onClick: e => filterStocks(e.currentTarget, 'bull') }, '▲ 只看利好'),
          h('button', { type: 'button', className: 'ep-filter-bear ' + directionToneClass('bear', colorScheme), 'data-synthesis-filter': 'bear', 'data-active': 'false', onClick: e => filterStocks(e.currentTarget, 'bear') }, '▼ 只看利空'),
          h('button', { type: 'button', 'data-action': 'expand-all-stocks', onClick: e => toggleAllStocks(e.currentTarget, true) }, '全部展开'),
          h('button', { type: 'button', 'data-action': 'collapse-all-stocks', onClick: e => toggleAllStocks(e.currentTarget, false) }, '全部收起'))),
      h('div', { className: 'ep-stock-list' }, stocks.map(({ ticker, entries, info, rankedRow }, stockIdx) => {
        const hasPhased = entries.some(({ impact }) => Object.hasOwn(impact, 'shortTerm'))
        const stDir = periodConsensus(entries, 'shortTerm')
        const ltDir = periodConsensus(entries, 'longTerm')
        const stockDir = rankedRow?.direction === 'bull' || (!rankedRow && (ltDir === '潜在利好' || stDir === '潜在利好') && ltDir !== '潜在利空' && stDir !== '潜在利空')
          ? 'bull'
          : rankedRow?.direction === 'bear' || (!rankedRow && (ltDir === '潜在利空' || stDir === '潜在利空') && ltDir !== '潜在利好' && stDir !== '潜在利好')
            ? 'bear'
            : 'mixed'
        const dirTone = stockDir === 'bull' || stockDir === 'bear' ? directionToneClass(stockDir, colorScheme) : 'ep-dir-mixed'
        return h('details', {
          key: ticker,
          className: 'ep-stock-card ' + dirTone,
          'data-synthesis-company': ticker,
          'data-stock-dir': stockDir,
          open: stockIdx < 2 || undefined,
        },
          h('summary', { className: 'ep-stock-head' },
            h('div', { className: 'ep-stock-identity' },
              rankedRow
                ? h('span', { className: 'ep-stock-dir-badge ' + directionToneClass(rankedRow.direction, colorScheme) },
                    (rankedRow.direction === 'bull' ? '▲ 利好' : '▼ 利空') + (companyStrengthTier(rankedRow.score) ? ' · ' + impactChip(companyStrengthTier(rankedRow.score)) : ''))
                : h('span', { className: 'ep-stock-dir-badge ' + dirTone },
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
              rankedRow.moat ? h('p', { key: 'moat' }, h('strong', null, '壁垒与定价权 · '), flagText(h, rankedRow.moat)) : null,
              rankedRow.priceRange ? h('p', { key: 'price', 'data-legacy-price-range': '', title: PRICE_CLAIM_NOTE },
                h('strong', null, '股价情景空间（旧版·模型推测·未核） · '), rankedRow.priceRange) : null) : null,
            h('div', { className: 'ep-stock-lenses' }, entries.map(({ perspective, impact }) =>
              h('section', { key: perspective.id, className: 'ep-stock-lens', 'data-lens-id': perspective.id },
                h('div', { className: 'ep-stock-lens-head' },
                  h('strong', null, perspective.title || PERSPECTIVE_TITLES[perspective.id]),
                  jumpTo('定位到该视角', '[data-perspective-id="' + perspective.id + '"]', true, 'jump-' + perspective.id, ticker)),
                Object.hasOwn(impact, 'shortTerm')
                  ? h('div', { className: 'ep-impact-periods' }, Object.keys(impactPeriods).map(period => companyPeriod(period, impact[period], colorScheme)))
                  : [
                      h('p', { key: 'why' }, h('strong', null, '传导分析 · '), renderImpactReason(h, impact.why)),
                      impact.watch ? h('p', { key: 'watch' }, h('strong', null, '怎么验证 · '), impact.watch) : null,
                    ])))))
      })))
  }

  function perspectiveCard(id, perspective, companies, rankings, initiallyOpen, deepMode = false, colorScheme = 'red-up') {
    const speculative = id === 'conspiracy'
    const argument = readPerspectiveReasoning(perspective?.reasoning)
    const critique = readPerspectiveCritique(perspective?.critique)
    const basisLabel = argument?.supportMode === 'documented' ? '已读事实与边界' : argument?.supportMode === 'conditional' ? '成立前提' : '欠缺什么'
    const mechanisms = perspective?.mechanisms || []
    const companyReasons = perspective && (!speculative || perspective.companyGap)
      ? perspectiveCompanyReasons(id, perspective, companies, rankings, colorScheme) : null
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
        h('span', { className: 'ep-quiet-text' }, evidenceChip(perspective?.confidence)),
        speculative ? h('span', { className: 'ep-badge' }, unverifiedNote) : null,
        !speculative && perspective?.companyImpacts?.length ? h('span', { className: 'ep-quiet-text' }, '公司理由 · ', perspective.companyImpacts.length) : null,
        critique ? h('span', { className: 'ep-critique-preview' }, perspective.narrative?.replace(/^【[^】]{1,28}】\s*/u, '')) : null
      ),
      h('div', { className: 'ep-perspective-body' },
        renderNarrativeContent(h, perspective?.narrative),
        critique ? h('section', { className: 'ep-critique', 'aria-label': '关键争点和验证' },
          h('h3', null, deepMode ? '关键分歧与验真清单' : '关键争点'),
          critique.question ? h('p', { className: 'ep-critique-question' }, critique.question) : null,
          h('div', { className: 'ep-critique-branches' },
            h('div', { className: 'ep-branch ep-branch-yes' }, h('h4', null, deepMode ? '✓ 什么事实证明判断对了' : '什么支持这个判断'),
              renderStructuredClauses(h, critique.ifConfirmed || '待补支持该判断的观察')),
            h('div', { className: 'ep-branch ep-branch-no' }, h('h4', null, deepMode ? '✕ 什么信号说明判断错了' : '什么会改变判断'),
              renderStructuredClauses(h, critique.ifRefuted || '待补能改变判断的观察'))),
          critique.quote ? h('p', { className: 'ep-quiet-text' }, critique.sourceRef
            ? [h('q', { key: 'quote' }, critique.quote), ' · ',
              h('a', { key: 'source', href: critique.sourceRef, target: '_blank', rel: 'noopener noreferrer' }, '打开原文')]
            : ['从原题出发 · ', h('q', { key: 'quote' }, critique.quote)]) : null) : null,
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
      h('p', { className: 'ep-quiet-text' }, '逐项审视前提是否站得住脚：错则指出漏洞并纠偏，对则沿产业链向下游深挖壁垒标的与盈利弹性。'),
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
    const grade = evidenceLevel(summary.confidence)
    return h('details', { className: 'ep-rating', 'data-confidence-explanation': '' },
      h('summary', null,
        h('strong', null, '整体' + EVIDENCE_NAME),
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
      h('p', { className: 'ep-quiet-text' }, '证据支持度评估现有材料对经营判断的支持程度，不是概率或命中率。“高”需要能定位到具体公司的披露、清楚的传导路径和可以推翻判断的条件。市场定价未评估，股价表现和预测命中率需另行验证。'))
  }

  function verificationCard(result) {
    const plan = readVerificationPlan(result.verificationPlan)
    const question = plan?.question ?? result.openQuestions?.[0]
    const overturn = plan?.overturn ?? result.falsifiers?.[0]
    const item = (label, value) => value ? h('div', { key: label }, h('dt', null, label), h('dd', null, value)) : null
    return h('section', { className: 'ep-priority ep-priority-amber', 'data-priority': '', 'aria-label': '优先核验' },
      h('h3', null, '优先核验'),
      question ? h('p', { className: 'ep-verification-question' }, question) : null,
      plan || overturn ? h('details', { className: 'ep-verification-detail' },
        h('summary', null, plan ? '核验来源、时点与反证' : '什么事实会推翻判断'),
        h('dl', { className: 'ep-verification-fields' },
          item('去哪里查', plan?.source), item('何时查', plan?.timing), item('什么事实会推翻判断', overturn))) : null,
      !plan ? h('p', { className: 'ep-tip' }, question || overturn
        ? '这份报告未单列拟查来源与核验时点。' : '这份报告未列出核验问题或推翻条件。') : null)
  }

  function formalRankingsSection(bullish, bearish, perspectives, colorScheme = 'red-up') {
    const bulls = [...(bullish || [])].sort((a, b) => b.score - a.score)
    const bears = [...(bearish || [])].sort((a, b) => a.score - b.score)
    const scrollToCompany = (event, ticker) => {
      const root = event.currentTarget.closest('[data-event-result-view]')
      if (!root) return
      const upper = ticker.toUpperCase()
      const target = root.querySelector('[data-matrix-row="' + upper + '"]') ||
        root.querySelector('[data-synthesis-company="' + upper + '"]') ||
        root.querySelector('[data-company-row="' + upper + '"]')
      if (!target) return
      if (target.tagName === 'DETAILS' || Object.hasOwn(target, 'open')) target.open = true
      target.hidden = false
      target.scrollIntoView({ block: 'start' })
    }
    return h('section', {
      key: 'formal-rankings',
      className: 'ep-summary-companies ep-formal-rankings',
      'data-formal-rankings': '',
      'data-summary-companies': '',
      'aria-label': '正式榜单',
    },
      h('div', { className: 'ep-summary-companies-head' },
        h('h3', null, '正式榜单'),
        h('span', { className: 'ep-quiet-text' },
          '▲ 利好 ' + bulls.length + ' 家 · ▼ 利空 ' + bears.length + ' 家（数字影响分见下方公司详情）')),
      bulls.length || bears.length
        ? h('div', { className: 'ep-summary-pill-wrap' },
            bulls.map(row => renderCompanyTag(h, row, {
              key: 'bull-' + row.ticker,
              isScenario: false,
              perspectives,
              colorScheme,
              onClick: e => scrollToCompany(e, row.ticker),
            })),
            bears.map(row => renderCompanyTag(h, row, {
              key: 'bear-' + row.ticker,
              isScenario: false,
              perspectives,
              colorScheme,
              onClick: e => scrollToCompany(e, row.ticker),
            })))
        : h('p', { className: 'ep-empty' }, '本次正式榜单为空（现有材料不足以支撑公司级净方向排序）')
    )
  }

  function summarizeRegimeMetric(result) {
    const regime = readMacroRegime(result.macroRegime)
    if (!regime) return '—'
    const allRows = [
      ...(result.bullish || []),
      ...(result.bearish || []),
      ...(Array.isArray(result.scenarioCandidates) ? result.scenarioCandidates : []),
    ]
    const alignments = [...new Set(allRows.map(r => r?.regimeAlignment).filter(Boolean))]
    if (alignments.length) {
      return alignments.map(a => REGIME_ALIGNMENT_LABELS[a] || a).join(' / ')
    }
    const primaryChain = result.industryMap?.industries?.[0]?.id
    if (primaryChain) {
      const evaluated = evaluateCompanyRegime({ chainId: primaryChain, direction: 'bull', market: 'CN', regime })
      return REGIME_ALIGNMENT_LABELS[evaluated.regimeAlignment] || evaluated.regimeAlignment
    }
    return '中性'
  }

  function summarizeNetDirection(bullish, bearish, scenarioCandidates, review) {
    if (review?.netDirection && directionLabels[review.netDirection]) {
      return directionLabels[review.netDirection]
    }
    const bCount = bullish?.length || 0
    const sCount = bearish?.length || 0
    if (bCount > 0 && sCount === 0) return '▲ 偏利好（' + bCount + ' 家）'
    if (sCount > 0 && bCount === 0) return '▼ 偏利空（' + sCount + ' 家）'
    if (bCount > 0 && sCount > 0) return '▲' + bCount + ' / ▼' + sCount + ' 分化'
    if (Array.isArray(scenarioCandidates) && scenarioCandidates.length > 0) return '正式榜空 · 情景推演'
    return '净方向未定'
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

  function ResultView({
    result = {},
    colorScheme = 'red-up',
    onCopy,
    premiseDraft = '',
    onPremiseDraftChange,
    onContinueWithThesis,
    busy = false,
  } = {}) {
    const [companyViewMode, setCompanyViewMode] = hasHooks ? React.useState('matrix') : ['matrix', null]
    const [expandedMatrixCell, setExpandedMatrixCell] = hasHooks ? React.useState(null) : [null, null]

    const { summary = {}, perspectives = [], bullish = [], bearish = [], lowConfidence = [] } = result
    const firstCompanyLens = perspectives.find(p => p.companyImpacts?.some(impact => impact.shortTerm || impact.longTerm))?.id
    const expandRichLenses = Boolean(firstCompanyLens || perspectives.some(p => p?.critique || p?.reasoning))
    const rankings = new Map([...bullish, ...bearish].map(row => [row.ticker.toUpperCase(), row]))
    const companies = new Map([...rankings].map(([ticker, row]) => [ticker, { name: row.name, link: row.segment }]))
    for (const chain of result.industryMap?.industries ?? []) {
      for (const node of chain.nodes) for (const row of node.companies) {
        const ticker = row.ticker.toUpperCase()
        if (!companies.has(ticker) || row.role === 'candidate') {
          companies.set(ticker, { name: row.name, link: chain.name + ' / ' + node.name })
        }
      }
    }
    const requestId = result.requestId ?? result.request_id
    const deepMode = result.reasoningProtocol === 'ep-r4' || requiresDeepDeduction(requestId)
    const review = ((result.reasoningProtocol === 'ep-r3' && requiresLogicReview(requestId)) ||
      (result.reasoningProtocol === 'ep-r4' && requiresDeepDeduction(requestId)))
      ? readLogicReview(result.logicReview)
      : null
    const premiseAudit = readPremiseAudit(result.premiseAudit)
    const userThesis = typeof result.userThesis === 'string' ? result.userThesis.trim() : ''
    const calculation = givenCalculation(React, result.event)
    const banner = evaluateEvidenceBanner(result)
    const headline = extractHeadlineSentence(summary.overall, 40)
    const netDirText = summarizeNetDirection(bullish, bearish, result.scenarioCandidates, review)
    const regimeMetricText = summarizeRegimeMetric(result)
    const stocks = collectCompanyImpactEntries(perspectives, companies, rankings)
    const hasMatrixData = stocks.length > 0
    const activeCompanyView = hasMatrixData ? companyViewMode : 'cards'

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

    const switchCompanyView = (event, nextMode) => {
      if (typeof setCompanyViewMode === 'function') setCompanyViewMode(nextMode)
      const root = event?.currentTarget?.closest?.('.ep-companies')
      if (!root) return
      const matrixEl = root.querySelector('[data-company-matrix]')
      const cardsEl = root.querySelector('[data-company-synthesis]')
      if (matrixEl) matrixEl.hidden = nextMode !== 'matrix'
      if (cardsEl) cardsEl.hidden = nextMode !== 'cards'
      for (const btn of root.querySelectorAll('[data-company-view-btn]')) {
        const active = btn.getAttribute('data-company-view-btn') === nextMode
        btn.setAttribute('aria-pressed', active ? 'true' : 'false')
        btn.setAttribute('data-active', active ? 'true' : 'false')
      }
    }

    const crowdedChains = (result.industryMap?.industries ?? [])
      .filter(chain => CHAIN_SW_SECTOR_MAP[chain.id])
      .map(chain => ({ id: chain.id, name: chain.name, sector: CHAIN_SW_SECTOR_MAP[chain.id] }))

    return h('div', { className: 'ep-result', 'data-event-result-view': '', 'data-color-scheme': colorScheme },
      h('section', { className: 'ep-summary', 'data-summary-card': '', 'aria-label': '总体摘要' },
        // F0.3 #1: 证据状态横幅
        banner.triggered
          ? h('aside', {
              key: 'evidence-banner',
              className: 'ep-evidence-banner',
              'data-evidence-banner': 'hypothesis',
              role: 'note',
              'aria-label': '证据状态横幅：假设情景推演',
            },
              h('div', { className: 'ep-evidence-banner-head' },
                h('span', { className: 'ep-evidence-banner-pill' }, '证据等级提示'),
                h('strong', { className: 'ep-evidence-banner-title' }, '假设情景推演')),
              h('p', { className: 'ep-evidence-banner-desc' }, banner.reasons.join('；') + '。以下推演重在梳理因果条件，不构成已证实公司敞口结论。'))
          : null,

        // F0.3 #2: 一句话结论（最多 40 字，其余折叠进「阅读完整判断」）
        h('div', { key: 'headline', className: 'ep-verdict', 'data-headline-conclusion': '' },
          h('span', { className: 'ep-section-label' }, deepMode ? '深度因果推演 · 一句话结论' : review ? '公司经营影响 · 一句话结论' : '总体摘要 · 一句话结论'),
          h('h2', { className: 'ep-summary-event', 'data-headline-text': '' },
            headline || (review ? directionLabels[review.netDirection] : '—')),
          review?.netDirection === 'undetermined' && !summary.overall
            ? h('p', { className: 'ep-verdict-boundary' }, '现有依据未能确定哪一方占优。判断影响大小，还要核对公司的量价、成本及履约情况。')
            : null,
          h('details', { className: 'ep-overall' },
            h('summary', { 'aria-label': '阅读完整判断' },
              calculation ? h('span', { className: 'ep-section-label ep-model-label' }, '模型研究摘要') : null,
              h('span', { className: 'ep-overview-toggle' }, '阅读完整判断')),
            h('p', null, flagText(h, dash(summary.overall))))),

        // F0.3 #3: 四格指标（净方向 / 窗口 / 置信度 / 水位顺逆风）
        h('dl', { key: 'four-metrics', className: 'ep-summary-meta ep-four-metrics', 'data-four-metrics': '' },
          h('div', { key: 'net' }, h('dt', null, '净方向'), h('dd', null, netDirText)),
          h('div', { key: 'win' }, h('dt', null, '窗口'), h('dd', { className: 'ep-mono' }, summary.horizonDays ? summary.horizonDays + ' 天' : '—')),
          h('div', { key: 'conf' }, h('dt', null, EVIDENCE_NAME), h('dd', null, evidenceLevel(summary.confidence))),
          h('div', { key: 'regime' }, h('dt', null, '水位顺逆风'), h('dd', null, regimeMetricText))),
        h('p', { key: 'metric-legend', className: 'ep-quiet-text ep-metric-legend', 'data-metric-legend': '' }, METRIC_LEGEND),

        // F0.3 #4: 宏观水位卡
        renderMacroRegimeCard(h, result.macroRegime),

        // F0.3 #5: 正式榜单
        formalRankingsSection(bullish, bearish, perspectives, colorScheme),

        // F0.3 #6: 情景推演区
        renderScenarioSection(h, result.scenarioCandidates, { perspectives, colorScheme }),

        // F0.3 #7: 优先核验
        verificationCard(result),

        // 补充核查抽屉与背景信息
        h('details', { className: 'ep-source-event' },
          h('summary', null, h('span', null, '事件原文'), h('span', { className: 'ep-event-snippet', 'aria-hidden': true }, dash(result.event))),
          h('p', null, dash(result.event))),
        userThesis ? h('aside', { className: 'ep-user-thesis', 'data-user-thesis': '' },
          h('strong', null, '本轮指定/纠偏判断：'), h('span', null, userThesis)) : null,
        calculation,
        result.publicResearch ? h(PublicResearchView, { research: result.publicResearch, checks: result.factChecks, governance: result.governanceDisclosures, deepMode }) : null,
        result.governanceDisclosures?.length ? h(GovernanceDisclosures, { rows: result.governanceDisclosures, event: result.event, cutoff: result.researchCutoff }) : null,
        confidenceCard(summary, result.dataGaps, result.industryMap),
        h('p', { className: 'ep-quiet-text ep-pricing-note' },
          '市场定价未评估',
          cutoff ? [' · ', result.researchCutoff === cutoff ? '资料截至 ' : '原文指定日期 ', h('time', { key: 'cutoff', dateTime: cutoff }, cutoff)] : null,
          cutoff && Number.isFinite(Date.parse(result.reportedAt))
            ? [' · 报告生成于 ', h('time', { key: 'rep', dateTime: result.reportedAt }, new Date(result.reportedAt).toLocaleDateString('zh-CN'))]
            : null,
          crowdedChains.length ? ' · 申万映射：' + crowdedChains.map(c => c.name + '→' + c.sector).join('、') : null),
        dateNote ? h('p', { className: 'ep-quiet-text', 'data-cutoff-note': '' }, dateNote) : null,
        h(IndustryMap, { graph: result.industryMap }),
        premiseAuditCard(premiseAudit),
        logicCard(result, review),
        typeof onContinueWithThesis === 'function' ? h('section', { className: 'ep-premise-override', 'data-premise-override': '', 'aria-label': '按你的判断继续推演' },
          h('div', { className: 'ep-premise-override-head' },
            h('strong', null, '对结论有不同看法？输入你的判断让团队顺延重构'),
            h('span', { className: 'ep-quiet-text' }, '策略师会先评估你的前提是否成立：若不成立会指出反例并纠偏，若成立则沿你的方向深挖上下游高壁垒标的与盈利弹性。')),
          h('textarea', {
            className: 'ep-premise-input',
            'aria-label': '输入补充或纠偏判断',
            value: premiseDraft,
            maxLength: 1200,
            disabled: busy,
            placeholder: '例如：我认为本土自主可控将更快兑现，顺延推导昇腾链中可替代性最低、提价权最强的配套公司…',
            onChange: e => onPremiseDraftChange?.(e.target.value),
            onKeyDown: e => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy && typeof premiseDraft === 'string' && premiseDraft.trim()) {
                e.preventDefault()
                onContinueWithThesis(premiseDraft.trim())
              }
            },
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
            ? '四位专家先沿多步因果独立推演、反方靶向挑刺，最后由总策略师审查核心前提并划分正式榜单与情景推演区。'
            : '由五位独立视角分别推演（产业与政治先定主论点，反方靶向证伪，最后由主裁决综合定榜）；每期判断附证据支持度（0–100）。')
          : firstCompanyLens
            ? '证据支持度（0–100）衡量材料对该期限经营判断的支持程度，不是概率。'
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
          return perspectiveCard(id, lens, companies, rankings, open, deepMode, colorScheme)
        })
      ),
      h('section', {
        className: 'ep-companies',
        'aria-label': '公司影响排序',
        'data-active-company-view': activeCompanyView,
      },
        h('div', { className: 'ep-companies-head' },
          h('div', null,
            h('h2', { className: 'ep-section-heading' }, '公司影响'),
            h('p', { className: 'ep-quiet-text' }, METRIC_LEGEND)),
          hasMatrixData ? h('div', { className: 'ep-view-switcher', role: 'group', 'aria-label': '公司影响视图切换' },
            h('button', {
              type: 'button',
              'data-action': 'view-company-matrix',
              'data-company-view-btn': 'matrix',
              'data-active': activeCompanyView === 'matrix' ? 'true' : 'false',
              'aria-pressed': activeCompanyView === 'matrix' ? 'true' : 'false',
              onClick: e => switchCompanyView(e, 'matrix'),
            }, '矩阵视图'),
            h('button', {
              type: 'button',
              'data-action': 'view-company-cards',
              'data-company-view-btn': 'cards',
              'data-active': activeCompanyView === 'cards' ? 'true' : 'false',
              'aria-pressed': activeCompanyView === 'cards' ? 'true' : 'false',
              onClick: e => switchCompanyView(e, 'cards'),
            }, '卡片视图')) : null),
        hasMatrixData
          ? companyMatrixSection(stocks, {
              colorScheme,
              expandedCell: expandedMatrixCell,
              onToggleCell: cellKey => {
                if (typeof setExpandedMatrixCell === 'function') {
                  setExpandedMatrixCell(prev => prev === cellKey ? null : cellKey)
                }
              },
              hidden: activeCompanyView !== 'matrix',
            })
          : null,
        companySynthesisSection(stocks, {
          colorScheme,
          hidden: hasMatrixData && activeCompanyView !== 'cards',
          legacyFallbackRows: !hasMatrixData ? [...bullish, ...bearish] : null,
        }),
        companyTable('bullish', '潜在利好', bullish, (a, b) => b.score - a.score, perspectives, deepMode, colorScheme),
        companyTable('bearish', '潜在利空', bearish, (a, b) => a.score - b.score, perspectives, deepMode, colorScheme)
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
