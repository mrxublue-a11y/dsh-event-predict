export function latestResearchDate(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return [now.getFullYear(), month, day].join('-')
}

// Only an explicit instruction about research materials establishes an as-of boundary.
export function researchCutoff(event) {
  if (typeof event !== 'string') return null
  let cutoff = null
  for (const marker of event.matchAll(/资料[ \t　]*截[至止](?:日期|日|时间)?[ \t　]*(?:为[ \t　]*)?(?:[:：][ \t　]*)?/gu)) {
    const value = event.slice(marker.index + marker[0].length)
    const date = /^(\d{4})-(\d{1,2})-(\d{1,2})(?![\d-]|\.\d|T\d)/u.exec(value) ||
      /^(\d{4})年(\d{1,2})月(\d{1,2})日(?!\d)/u.exec(value)
    const canonical = date && [date[1], date[2].padStart(2, '0'), date[3].padStart(2, '0')].join('-')
    const instant = canonical && new Date(canonical + 'T00:00:00Z')
    if (!instant || date[1] === '0000' || !Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== canonical) {
      throw new Error('资料截至日无效，请填写实际存在的完整日期，例如“资料截至日：2024-07-01”。')
    }
    if (canonical > latestResearchDate()) throw new Error('资料截至日不能晚于今天。未来情景可写入事件原文。')
    if (cutoff && canonical !== cutoff) throw new Error('资料截至日冲突：' + cutoff + ' 与 ' + canonical + '，请保留同一个研究日期。')
    cutoff = canonical
  }
  return cutoff
}
