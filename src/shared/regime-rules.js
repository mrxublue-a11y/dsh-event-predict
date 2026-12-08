// 宏观流动性水位确定性规则引擎（纯函数，不调用 LLM，仅消费 provenance === 'real' 的冻结字段）。

// 以下阈值常量均为经验先验，待回测校准。
export const COMPOSITE_TIGHT_THRESHOLD = -5 // 待回测校准：综合流动性分收紧阈值
export const COMPOSITE_LOOSE_THRESHOLD = 5 // 待回测校准：综合流动性分宽松阈值
export const CNY_TAILWIND_THRESHOLD = 3 // 待回测校准：人民币流动性分充裕阈值
export const CNY_NEUTRAL_THRESHOLD = 0 // 待回测校准：人民币流动性分中性阈值
export const DEFENSIVE_RISK_OFF_THRESHOLD = -5 // 待回测校准：风险偏好避险阈值
export const CROWDED_RETURN_1W_THRESHOLD = 8 // 待回测校准：申万一级行业 1 周涨幅拥挤阈值（%）
export const CROWDED_PCT5Y_THRESHOLD = 80 // 待回测校准：申万一级行业 5 年分位拥挤阈值

export const CHAIN_STYLES = ['long_duration_growth', 'value_dividend', 'commodity', 'defensive_consumer', 'other']

// 28 条产业链风格映射表。参考列表外的 8 条链均在注释中说明分类依据。
export const CHAIN_STYLE_MAP = {
  // 久期成长类（对全球/市场风险偏好与折现率敏感）
  'ai-compute': 'long_duration_growth',
  semiconductor: 'long_duration_growth',
  ascend: 'long_duration_growth',
  'innovative-drug': 'long_duration_growth',
  'brain-computer-interface': 'long_duration_growth',
  robotics: 'long_duration_growth',
  'solid-state-battery': 'long_duration_growth',
  'commercial-aerospace': 'long_duration_growth',
  gaming: 'long_duration_growth',
  cybersecurity: 'long_duration_growth',
  // 补充归入成长：消费电子由终端 AI 硬件升级与换机弹性驱动，估值久期偏长
  'consumer-electronics': 'long_duration_growth',
  // 补充归入成长：民用无人机属低空经济新兴场景，远期商业化预期权重高
  'civil-drones': 'long_duration_growth',
  // 补充归入成长：数字货币与稳定币基础设施对全球风险偏好及科技主题流动性高度敏感
  'digital-currency': 'long_duration_growth',

  // 大宗商品与资源周期类（受实物库存供需与美元/全球流动性双重定价）
  copper: 'commodity',
  gold: 'commodity',
  'oil-gas': 'commodity',
  'industrial-gases': 'commodity',

  // 价值与红利类（现金流稳定、对境内无风险利率与配置资金敏感）
  'electric-power': 'value_dividend',
  'water-utilities': 'value_dividend',
  'nonbank-finance': 'value_dividend',

  // 防御与必选消费类（内需民生刚需，避险轮动期具相对防御属性）
  pork: 'defensive_consumer',
  agriculture: 'defensive_consumer',
  'prepared-food': 'defensive_consumer',

  // 其他独立周期/计划驱动类（不宜简单归入纯久期成长或纯大宗商品）
  // 补充归入 other：新能源车与动力电池兼具制造业产能周期、锂盐成本传导与可选消费特征
  'ev-battery': 'other',
  // 补充归入 other：光伏与储能主要受硅料组件产能出清周期与装机消纳政策驱动
  'pv-storage': 'other',
  // 补充归入 other：风电兼具上游装备招标制造周期与下游重资产风场运营特征
  'wind-power': 'other',
  // 补充归入 other：军工航空装备主要由国防采购计划与型号批产节奏驱动，与商业流动性相关性弱
  defense: 'other',
  // 补充归入 other：集装箱航运与港口受地缘航线运价周期与高股息港口现金流混合驱动
  'container-shipping': 'other',
}

// 产业链到申万一级行业映射常量（仅映射快照可核对或明确对应的申万一级行业，未命中或无快照行业返回 null）。
export const CHAIN_SW_SECTOR_MAP = {
  'ai-compute': '通信',
  'commercial-aerospace': '通信',
  semiconductor: '电子',
  'consumer-electronics': '电子',
  ascend: '计算机',
  cybersecurity: '计算机',
  'digital-currency': '计算机',
  'prepared-food': '食品饮料',
  'ev-battery': '电力设备',
  'pv-storage': '电力设备',
  'solid-state-battery': '电力设备',
  'wind-power': '电力设备',
  'nonbank-finance': '非银金融',
}

export const CHAIN_COMMODITY_MAP = {
  copper: 'copper',
  gold: 'gold',
  'oil-gas': 'crude',
}

export const REGIME_ALIGNMENT_LABELS = {
  tailwind: '顺风',
  headwind: '逆风',
  neutral: '中性',
  liquidity_suppressed: '流动性压制',
}

export const SHOCK_TYPE_LABELS = {
  S: '供给/基本面 (S)',
  P: '风格偏好 (P)',
  L: '总流动性 (L)',
}

export function realMetric(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  if (entry.provenance !== 'real') return null
  if (entry.value === null || entry.value === undefined) return null
  return entry
}

export function realNumber(entry) {
  const m = realMetric(entry)
  return m && typeof m.value === 'number' && Number.isFinite(m.value) ? m.value : null
}

export function realString(entry) {
  const m = realMetric(entry)
  return m && typeof m.value === 'string' && m.value.trim() ? m.value.trim() : null
}

export function resolveChainStyle(chainOrStyle) {
  if (typeof chainOrStyle !== 'string') return 'other'
  if (Object.hasOwn(CHAIN_STYLE_MAP, chainOrStyle)) return CHAIN_STYLE_MAP[chainOrStyle]
  if (CHAIN_STYLES.includes(chainOrStyle)) return chainOrStyle
  return 'other'
}

export function regimeAlignment(chainOrStyle, direction, regime, options = {}) {
  if (!regime || typeof regime !== 'object') {
    return { alignment: 'neutral', reason: '无可用宏观流动性水位快照，按中性处理' }
  }
  const chainId = Object.hasOwn(CHAIN_STYLE_MAP, chainOrStyle) ? chainOrStyle : (options.chainId ?? null)
  const style = resolveChainStyle(chainOrStyle)
  const market = options.market ?? 'CN'
  const comp = realNumber(regime.scores?.compositeLiquidityScore)
  const cny = realNumber(regime.scores?.cnyLiquidityScore)
  const risk = realNumber(regime.scores?.riskAppetiteScore)

  if (direction !== 'bull' && direction !== 'bear') {
    return { alignment: 'neutral', reason: '方向未定，宏观水位按中性处理' }
  }

  if (style === 'commodity') {
    const commodityKey = options.commodityKey ?? (chainId ? CHAIN_COMMODITY_MAP[chainId] : null)
    const commodity = commodityKey ? regime.commodities?.[commodityKey] : null
    const supplyState = realString(commodity?.supplyState)
    const priceChange4w = realNumber(commodity?.priceChange4w)

    if (direction === 'bull' && supplyState === 'tight' && priceChange4w !== null && priceChange4w < 0 &&
        comp !== null && comp <= COMPOSITE_TIGHT_THRESHOLD) {
      return {
        alignment: 'liquidity_suppressed',
        reason: '供给逻辑成立但价格受流动性压制（供给状态 tight，4周价格变化 ' + priceChange4w + '%，综合流动性分 ' + comp + ' ≤ ' + COMPOSITE_TIGHT_THRESHOLD + '）',
      }
    }
    if (commodityKey === 'gold') {
      const goldMapping = realString(regime.macroMapping?.['黄金'])
      if (goldMapping === 'headwind') {
        return direction === 'bull'
          ? { alignment: 'headwind', reason: '跨资产水位映射黄金为逆风（水源收紧与避险轮动并存）' }
          : { alignment: 'tailwind', reason: '跨资产水位映射黄金为逆风，对空头方向构成顺风' }
      }
      if (goldMapping === 'tailwind') {
        return direction === 'bull'
          ? { alignment: 'tailwind', reason: '跨资产水位映射黄金为顺风' }
          : { alignment: 'headwind', reason: '跨资产水位映射黄金为顺风，对空头方向构成逆风' }
      }
    }
    if (supplyState === 'loose' && priceChange4w !== null && priceChange4w < 0 && comp !== null && comp <= COMPOSITE_TIGHT_THRESHOLD) {
      return direction === 'bull'
        ? { alignment: 'headwind', reason: '商品库存宽松且4周价格下行，叠加综合流动性收紧构成逆风' }
        : { alignment: 'tailwind', reason: '商品库存宽松且流动性收紧，对空头方向构成顺风' }
    }
    if (comp === null) {
      return { alignment: 'neutral', reason: '缺少实测综合流动性分（或字段为 simulated），按中性处理' }
    }
    return { alignment: 'neutral', reason: '商品供需与当前流动性水位未触发单边顺逆风阈值' }
  }

  if (style === 'long_duration_growth') {
    if (comp === null) {
      return { alignment: 'neutral', reason: '缺少实测综合流动性分（或字段为 simulated），按中性处理' }
    }
    if (comp <= COMPOSITE_TIGHT_THRESHOLD) {
      return direction === 'bull'
        ? { alignment: 'headwind', reason: '综合流动性分 ' + comp + ' ≤ ' + COMPOSITE_TIGHT_THRESHOLD + '，久期成长类多头面临流动性与估值逆风' }
        : { alignment: 'tailwind', reason: '综合流动性分 ' + comp + ' ≤ ' + COMPOSITE_TIGHT_THRESHOLD + '，流动性收紧对高估值成长空头构成顺风' }
    }
    if (comp >= COMPOSITE_LOOSE_THRESHOLD) {
      return direction === 'bull'
        ? { alignment: 'tailwind', reason: '综合流动性分 ' + comp + ' ≥ +' + COMPOSITE_LOOSE_THRESHOLD + '，流动性宽松对久期成长多头构成顺风' }
        : { alignment: 'headwind', reason: '综合流动性分 ' + comp + ' ≥ +' + COMPOSITE_LOOSE_THRESHOLD + '，流动性宽松对成长空头构成逆风' }
    }
    return { alignment: 'neutral', reason: '综合流动性分处于中性区间，未触发成长类顺逆风阈值' }
  }

  if (style === 'value_dividend') {
    if (market === 'CN' || !market) {
      if (cny === null) {
        return { alignment: 'neutral', reason: '缺少实测人民币流动性分（或字段为 simulated），按中性处理' }
      }
      if (cny >= CNY_TAILWIND_THRESHOLD) {
        return direction === 'bull'
          ? { alignment: 'tailwind', reason: '人民币流动性分 +' + cny + ' ≥ +' + CNY_TAILWIND_THRESHOLD + '，境内资金充裕对A股价值/红利类多头构成顺风' }
          : { alignment: 'headwind', reason: '人民币流动性分 +' + cny + ' ≥ +' + CNY_TAILWIND_THRESHOLD + '，境内资金充裕对A股价值/红利类空头构成逆风' }
      }
    }
    if (comp === null && cny === null) {
      return { alignment: 'neutral', reason: '缺少实测流动性打分，按中性处理' }
    }
    return { alignment: 'neutral', reason: '当前流动性水位对价值/红利类未触发顺逆风阈值' }
  }

  if (style === 'defensive_consumer') {
    if ((market === 'CN' || !market) && risk !== null && risk <= DEFENSIVE_RISK_OFF_THRESHOLD &&
        cny !== null && cny >= CNY_TAILWIND_THRESHOLD) {
      return direction === 'bull'
        ? { alignment: 'tailwind', reason: '风险偏好分 ' + risk + ' ≤ ' + DEFENSIVE_RISK_OFF_THRESHOLD + ' 且人民币流动性充裕，避险轮动对防御消费多头构成顺风' }
        : { alignment: 'headwind', reason: '避险轮动与人民币流动性充裕对防御消费空头构成逆风' }
    }
    if (risk === null && cny === null) {
      return { alignment: 'neutral', reason: '缺少实测风险偏好或人民币流动性分，按中性处理' }
    }
    return { alignment: 'neutral', reason: '当前水位对防御消费类呈中性影响' }
  }

  if (comp === null && cny === null) {
    return { alignment: 'neutral', reason: '缺少实测流动性水位字段，按中性处理' }
  }
  return { alignment: 'neutral', reason: '该链条属混合周期/独立驱动（other），宏观水位按中性处理' }
}

export function multipleExpansionCap(chainOrStyle, regime) {
  if (!regime || typeof regime !== 'object') return null
  const style = resolveChainStyle(chainOrStyle)
  const comp = realNumber(regime.scores?.compositeLiquidityScore)
  const cny = realNumber(regime.scores?.cnyLiquidityScore)
  if (comp === null) return null

  if (comp <= COMPOSITE_TIGHT_THRESHOLD) {
    if (style === 'long_duration_growth') return 0
    if ((style === 'value_dividend' || style === 'defensive_consumer') && cny !== null && cny >= CNY_TAILWIND_THRESHOLD) {
      return 'p60'
    }
    return 0
  }
  if (comp >= COMPOSITE_LOOSE_THRESHOLD) return 'p80'
  if (cny !== null && cny >= CNY_NEUTRAL_THRESHOLD) return 'p60'
  return 0
}

export function checkCrowdedBeforeEvent(chainId, regime) {
  if (!chainId || typeof chainId !== 'string' || !regime || typeof regime !== 'object') return null
  const sectorName = Object.hasOwn(CHAIN_SW_SECTOR_MAP, chainId) ? CHAIN_SW_SECTOR_MAP[chainId] : null
  if (!sectorName) return null
  const sector = regime.swSectors?.[sectorName]
  if (!sector || typeof sector !== 'object') return null

  const ret1wMetric = realMetric(sector.return1w)
  const ret4wMetric = realMetric(sector.return4w)
  const pctMetric = realMetric(sector.pct5y)
  const ret1w = ret1wMetric && typeof ret1wMetric.value === 'number' ? ret1wMetric.value : null
  const pct5y = typeof ret1wMetric?.pct5y === 'number'
    ? ret1wMetric.pct5y
    : typeof pctMetric?.value === 'number'
      ? pctMetric.value
      : typeof ret4wMetric?.pct5y === 'number'
        ? ret4wMetric.pct5y
        : null

  if (ret1w === null && pct5y === null) return null
  return (ret1w !== null && ret1w >= CROWDED_RETURN_1W_THRESHOLD) ||
    (pct5y !== null && pct5y >= CROWDED_PCT5Y_THRESHOLD)
}

export function evaluateCompanyRegime({ chainId, direction, market = 'CN', regime }) {
  const { alignment, reason } = regimeAlignment(chainId || 'other', direction, regime, { chainId, market })
  const multipleCap = multipleExpansionCap(chainId || 'other', regime)
  const crowdedBeforeEvent = checkCrowdedBeforeEvent(chainId, regime)
  return {
    regimeAlignment: alignment,
    regimeReason: reason,
    multipleCap,
    crowdedBeforeEvent,
  }
}

export function formatMacroRegimeDigest(regime, industryEntries = []) {
  if (!regime || typeof regime !== 'object') {
    return '【冻结宏观流动性水位】：当前截至日下无可用宏观水位快照，顺逆风按中性处理。'
  }
  const fmt = m => {
    const n = realNumber(m)
    if (n === null) return '缺失'
    return (n > 0 ? '+' + n : String(n))
  }
  const s = regime.scores || {}
  const shock = realMetric(regime.shock?.dominantShock)
  const shockText = shock ? (shock.label ? shock.label + ' (' + shock.value + ')' : String(shock.value)) : '未知'
  const lines = [
    '【冻结宏观流动性水位快照】期次：' + (regime.snapshotId || '—') + '（截至 ' + (regime.asOf || '—') +
      (regime.stale ? '，距本次研究日已超 10 天 [stale]' : '') + '，来源：' + (regime.source || '周报快照') + '）',
    '- 五项水位打分（-10~+10）：水源=' + fmt(s.waterSourceScore) +
      '，抵押品压力=' + fmt(s.collateralStressScore) +
      '，风险偏好=' + fmt(s.riskAppetiteScore) +
      '，综合流动性=' + fmt(s.compositeLiquidityScore) +
      '，人民币流动性=' + fmt(s.cnyLiquidityScore),
    '- 主导冲击：' + shockText,
  ]
  const chains = Array.isArray(industryEntries) ? industryEntries : []
  const chainNotes = []
  for (const item of chains) {
    const id = typeof item === 'string' ? item : item?.id
    const name = typeof item === 'object' && item?.name ? item.name : id
    if (!id) continue
    const bullEval = evaluateCompanyRegime({ chainId: id, direction: 'bull', market: 'CN', regime })
    const sector = CHAIN_SW_SECTOR_MAP[id]
    const crowdText = bullEval.crowdedBeforeEvent === true
      ? '事件前拥挤（申万' + sector + '触发拥挤阈值）'
      : bullEval.crowdedBeforeEvent === false
        ? '未拥挤（申万' + sector + '）'
        : '无申万拥挤映射'
    chainNotes.push(name + '（' + id + '）：多头水位=' + (REGIME_ALIGNMENT_LABELS[bullEval.regimeAlignment] || bullEval.regimeAlignment) +
      '（' + bullEval.regimeReason + '），估值扩张上限=' + (bullEval.multipleCap ?? '—') + '，' + crowdText)
  }
  if (chainNotes.length) {
    lines.push('- 本次命中链条确定性水位判定：\n  ' + chainNotes.join('\n  '))
  }
  lines.push('- 推演约束：模型只需填写每家标的的 shockType（"S" 供给/基本面 | "P" 风格偏好 | "L" 总流动性）与 regimeNote（一句解释），切勿手写顺逆风或估值上限（宿主会自动计算并覆盖）。若标的处于逆风（headwind）或流动性压制（liquidity_suppressed），须在 regimeNote 与机制中说明为何逆风下个体逻辑仍成立，或将该标的降入 scenarioCandidates（情景推演区）。')
  return lines.join('\n')
}

export function readMacroRegime(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (typeof value.snapshotId !== 'string' || !value.snapshotId.trim() ||
      typeof value.asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value.asOf)) return null
  return {
    ...value,
    snapshotId: value.snapshotId.trim(),
    asOf: value.asOf,
    stale: Boolean(value.stale),
  }
}
