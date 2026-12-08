// 盈利桥（最小可用版）：由代码从有出处的结构化假设确定性计算营收与毛利变动区间，不计算股价或净利润。

export const DEFAULT_SEGMENT_MARGIN_BAND = [0.15, 0.4]
const REQUIRED_BRIDGE_KEYS = ['exposureShare', 'volumeChangePct', 'priceChangePct', 'passThrough']

function roundPct(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function makeRangeError(message) {
  const err = new RangeError(message)
  err.code = 'EP_EARNINGS_BRIDGE_RANGE'
  return err
}

function readCitationText(raw) {
  if (typeof raw === 'string') return raw.trim()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ''
  const parts = [raw.source, raw.sourceId, raw.sourceRef, raw.url, raw.locator, raw.quote]
    .filter(v => typeof v === 'string' && v.trim())
    .map(v => v.trim())
  return parts.join(' · ')
}

function parseNumericBand(raw, field, minAllowed, maxAllowed, strictLower = false) {
  if (raw === undefined || raw === null || raw === 'unknown' || raw === '') return null
  let low, high
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) throw makeRangeError(field + ' 必须是有限数值')
    low = raw
    high = raw
  } else if (Array.isArray(raw)) {
    if (raw.length !== 2 || typeof raw[0] !== 'number' || typeof raw[1] !== 'number' ||
        !Number.isFinite(raw[0]) || !Number.isFinite(raw[1])) {
      throw makeRangeError(field + ' 区间必须是包含两个有限数值的 [min, max]')
    }
    low = raw[0]
    high = raw[1]
  } else if (typeof raw === 'object') {
    if (raw.value !== undefined) {
      return parseNumericBand(raw.value, field, minAllowed, maxAllowed, strictLower)
    }
    if (raw.min === undefined && raw.max === undefined) return null
    if (typeof raw.min !== 'number' || typeof raw.max !== 'number' ||
        !Number.isFinite(raw.min) || !Number.isFinite(raw.max)) {
      throw makeRangeError(field + ' 的 min/max 必须是有限数值')
    }
    low = raw.min
    high = raw.max
  } else {
    throw makeRangeError(field + ' 类型不合法')
  }

  if (low > high) {
    throw makeRangeError(field + ' 区间下界不能大于上界（' + low + ' > ' + high + '）')
  }
  const lowerFail = strictLower ? (low <= minAllowed || high <= minAllowed) : (low < minAllowed || high < minAllowed)
  if (lowerFail || low > maxAllowed || high > maxAllowed) {
    const bracket = strictLower ? '(' : '['
    throw makeRangeError(field + ' 超出合法范围 ' + bracket + minAllowed + ', ' + maxAllowed + ']：[' + low + ', ' + high + ']')
  }
  return { min: low, max: high }
}

function extractFieldInput(input, field, minAllowed, maxAllowed, { strictLower = false, allowSharedCitation = false } = {}) {
  const raw = input[field]
  const isObj = raw !== null && typeof raw === 'object' && !Array.isArray(raw)
  const band = parseNumericBand(raw, field, minAllowed, maxAllowed, strictLower)
  const directCitation = isObj ? readCitationText(raw.citation ?? raw.source ?? raw.basisSource) : ''
  const namedCitation = readCitationText(input[field + 'Citation'] ?? input.citations?.[field])
  const sharedCitation = !isObj && allowSharedCitation
    ? readCitationText(field === 'exposureShare' ? input.citation : (input.assumptionCitation ?? input.assumptionsCitation ?? input.citation))
    : ''
  const citation = directCitation || namedCitation || sharedCitation
  return { band, citation }
}

export function computeEarningsBridge(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw makeRangeError('earningsBridge 必须是对象')
  }
  // If re-evaluating an already-incomplete receipt without raw input fields, preserve incomplete status cleanly.
  if (input.status === 'incomplete' && Array.isArray(input.missing) &&
      REQUIRED_BRIDGE_KEYS.every(k => input[k] === undefined)) {
    return {
      status: 'incomplete',
      missing: input.missing.filter(x => typeof x === 'string' && x.trim()).slice(0, 10),
    }
  }

  const exposure = extractFieldInput(input, 'exposureShare', 0, 1, { allowSharedCitation: true })
  const volume = extractFieldInput(input, 'volumeChangePct', -100, 500, { allowSharedCitation: true })
  const price = extractFieldInput(input, 'priceChangePct', -100, 500, { allowSharedCitation: true })
  const pass = extractFieldInput(input, 'passThrough', 0, 1, { allowSharedCitation: true })
  const margin = extractFieldInput(input, 'segmentMargin', 0, 1, { strictLower: true, allowSharedCitation: true })

  const missing = []
  if (!exposure.band) missing.push('exposureShare')
  else if (!exposure.citation) missing.push('exposureShare（缺出处，按 unknown 处理）')

  if (!volume.band) missing.push('volumeChangePct')
  else if (!volume.citation) missing.push('volumeChangePct（缺出处）')

  if (!price.band) missing.push('priceChangePct')
  else if (!price.citation) missing.push('priceChangePct（缺出处）')

  if (!pass.band) missing.push('passThrough')
  else if (!pass.citation) missing.push('passThrough（缺出处）')

  if (margin.band && !margin.citation && input.segmentMargin !== undefined &&
      typeof input.segmentMargin === 'object' && input.segmentMargin !== null &&
      !Array.isArray(input.segmentMargin) && input.segmentMargin.min === undefined) {
    // Optional segmentMargin provided without citation: use default sensitivity band rather than unverified single point.
    margin.band = null
  }

  if (missing.length > 0) {
    return {
      status: 'incomplete',
      missing,
    }
  }

  const sVals = [exposure.band.min, exposure.band.max]
  const vVals = [volume.band.min / 100, volume.band.max / 100]
  const pVals = [price.band.min / 100, price.band.max / 100]
  const kVals = [pass.band.min, pass.band.max]
  const marginBand = margin.band ?? { min: DEFAULT_SEGMENT_MARGIN_BAND[0], max: DEFAULT_SEGMENT_MARGIN_BAND[1] }
  const mVals = [marginBand.min, marginBand.max]

  const revOutcomes = []
  const gpOutcomes = []
  for (const s of sVals) {
    for (const v of vVals) {
      for (const p of pVals) {
        for (const k of kVals) {
          const effPrice = p * k
          const deltaRev = s * ((1 + v) * (1 + effPrice) - 1) * 100
          revOutcomes.push(deltaRev)
          for (const m of mVals) {
            const deltaGp = s * (v + ((1 + v) * effPrice) / m) * 100
            gpOutcomes.push(deltaGp)
          }
        }
      }
    }
  }

  const deltaRevenuePct = {
    min: roundPct(Math.min(...revOutcomes)),
    max: roundPct(Math.max(...revOutcomes)),
  }
  const deltaGrossProfitPct = {
    min: roundPct(Math.min(...gpOutcomes)),
    max: roundPct(Math.max(...gpOutcomes)),
  }

  return {
    status: 'complete',
    exposureShare: { ...exposure.band, citation: exposure.citation },
    volumeChangePct: { ...volume.band, citation: volume.citation },
    priceChangePct: { ...price.band, citation: price.citation },
    passThrough: { ...pass.band, citation: pass.citation },
    ...(margin.band ? { segmentMargin: { ...margin.band, ...(margin.citation ? { citation: margin.citation } : {}) } } : {}),
    deltaRevenuePct,
    deltaGrossProfitPct,
    missing: [],
    ...(!margin.band ? { note: '未提供分部毛利率，毛利区间按 15%–40% 基准毛利率敏感度估算' } : {}),
  }
}

export function readEarningsBridge(value) {
  if (value === undefined || value === null) return undefined
  try {
    return computeEarningsBridge(value)
  } catch {
    return null
  }
}

export function formatPctInterval(interval) {
  if (!interval || typeof interval.min !== 'number' || typeof interval.max !== 'number') return '—'
  const fmt = n => (n > 0 ? '+' + n : String(n)) + '%'
  return interval.min === interval.max ? fmt(interval.min) : fmt(interval.min) + ' ~ ' + fmt(interval.max)
}

// 由结构化强度档、证据等级、视角共识与盈利桥完整度确定性计算公司影响分（-100..100），替代模型手填数字。
export function computeImpactScore(row) {
  if (!row || typeof row !== 'object') return 0
  const direction = row.direction === 'bear' ? -1 : 1
  const tier = ['strong', 'medium', 'weak'].includes(row.impactTier) ? row.impactTier : 'medium'
  const ranges = {
    strong: { base: 78, min: 70, max: 96 },
    medium: { base: 52, min: 40, max: 69 },
    weak: { base: 24, min: 8, max: 39 },
  }
  const band = ranges[tier]
  const confAdj = row.confidence === 'high' ? 6 : row.confidence === 'low' ? -5 : 0
  const bridgeAdj = row.earningsBridge?.status === 'complete' ? 4 : 0
  const lensAdj = Array.isArray(row.perspectives) ? Math.min(4, row.perspectives.length) : 1
  const verifyAdj = row.needsVerify ? -4 : 0
  const rawMag = Math.round(band.base + confAdj + bridgeAdj + lensAdj + verifyAdj)
  const clamped = Math.max(band.min, Math.min(band.max, rawMag))
  return direction * clamped
}
