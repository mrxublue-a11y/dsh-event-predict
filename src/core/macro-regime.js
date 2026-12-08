import { latestResearchDate } from '../shared/cutoff.js'
import { createDataStore } from './repository.js'

export const MACRO_REGIME_STALE_DAYS = 10

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000-')) return false
  const parsed = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value
}

export function daysBetweenIsoDates(earlier, later) {
  const start = Date.parse(earlier + 'T00:00:00Z')
  const end = Date.parse(later + 'T00:00:00Z')
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0
  return Math.floor((end - start) / 86400000)
}

export function isMacroRegimeStale(asOf, referenceDate = latestResearchDate()) {
  if (!isValidIsoDate(asOf) || !isValidIsoDate(referenceDate)) return false
  return daysBetweenIsoDates(asOf, referenceDate) > MACRO_REGIME_STALE_DAYS
}

export async function loadMacroRegime(dataDir, options = {}) {
  if (dataDir && typeof dataDir === 'object' && !Array.isArray(dataDir)) {
    options = dataDir
    dataDir = undefined
  } else if (typeof options === 'string') {
    options = { cutoff: options }
  }
  const cutoff = options?.cutoff ?? null
  const referenceDate = cutoff || options?.referenceDate || options?.today || latestResearchDate()
  const store = createDataStore(dataDir)
  const index = await store.readJSON('macro-regime/index.json')
  if (!Array.isArray(index?.snapshots) || !index.snapshots.length) return null

  const eligible = index.snapshots
    .filter(item => item && typeof item.snapshotId === 'string' && typeof item.file === 'string' && isValidIsoDate(item.asOf))
    .filter(item => !cutoff || item.asOf <= cutoff)
    .sort((a, b) => b.asOf.localeCompare(a.asOf) || b.snapshotId.localeCompare(a.snapshotId))

  if (!eligible.length) return null
  const chosen = eligible[0]
  const snapshot = await store.readJSON('macro-regime/' + chosen.file)
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null

  const asOf = isValidIsoDate(snapshot.asOf) ? snapshot.asOf : chosen.asOf
  const stale = isMacroRegimeStale(asOf, referenceDate)
  return {
    ...structuredClone(snapshot),
    snapshotId: snapshot.snapshotId || chosen.snapshotId,
    asOf,
    stale,
  }
}

export function macroRegimeGapMessage(cutoff = null) {
  return cutoff
    ? '截至 ' + cutoff + ' 暂无可用的宏观流动性水位快照，宏观顺逆风按中性处理。'
    : '本地暂无可用的宏观流动性水位快照，宏观顺逆风按中性处理。'
}
