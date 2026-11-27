// Durations in the event and the period the user wants to study can differ.
const amount = '[0-9零〇一二两三四五六七八九十百]+'
const unit = '(?:个\\s*)?(?:月|星期|周|天|日|年)'
const join = '(?:至|到|[-–—~～/、]|与|及|和|或)'
const single = amount + '\\s*' + unit
const multiple = amount + '\\s*(?:' + unit + ')?\\s*' + join + '\\s*(?:未来\\s*)?' + single
const label = '(?:研究|预测|分析|评估|观察)(?:窗口|期限|周期|区间|时长|时间范围)'
const windowPattern = new RegExp('(' + label + '\\s*(?:(?:设|定)?为|是)?\\s*[:：]?\\s*(?:未来\\s*)?|未来\\s*(?:的\\s*)?)(' + multiple + '|' + single + ')', 'gu')
const singlePattern = new RegExp('^(' + amount + ')\\s*(?:个\\s*)?(月|星期|周|天|日|年)$', 'u')
const metric = '(?:经营|业绩|利润|盈利|营收|收入|销量|毛利率|现金流|基本面|估值|股价|价格|市场表现|影响|风险|走势|表现)'
const directMetric = new RegExp('^(?:的|有何|会有什么|会有哪些)?' + metric, 'u')
const targetImpact = /^对[^，。；？！]{1,32}?(?:的|有何|有何种|有多大|会有何|会有什么)?(?:影响|冲击|风险)/u
// The second horizon may omit “未来” or express an endpoint as “半年”.
const extraPeriod = '(?:' + single + '|半(?:个?月|年))'
const openRange = new RegExp('^\\s*' + join + '\\s*(?:未来\\s*)?' + extraPeriod, 'u')
const otherMetricWindow = new RegExp('^[^。！？?!；;\\n]*?(?:以及|和|与|及|或|、)\\s*' + extraPeriod +
  '\\s*(?:之?内)?(?:的)?(?:' + metric + '|对)', 'u')

function readInteger(value) {
  if (/^\d+$/.test(value)) return Number(value)
  const chars = value.replaceAll('两', '二').replaceAll('〇', '零')
  const digits = '零一二三四五六七八九'
  if (chars.length === 1 && digits.includes(chars)) return digits.indexOf(chars)
  const parts = /^(?:([一二三四五六七八九])百)?(?:([一二三四五六七八九]?)十([一二三四五六七八九])?|零([一二三四五六七八九]))?$/u.exec(chars)
  if (!parts || (!parts[1] && parts[4])) return null
  // Keep abbreviated hundreds such as “一百二” ambiguous.
  return (parts[1] ? digits.indexOf(parts[1]) * 100 : 0) +
    (parts[2] === undefined ? 0 : (parts[2] ? digits.indexOf(parts[2]) : 1) * 10) +
    digits.indexOf(parts[3] ?? parts[4] ?? '零')
}

function isResearchWindow(text, match) {
  const before = text.slice(0, match.index).split(/[，,。！？?!；;\n]/u).pop().trim()
  const after = text.slice(match.index + match[0].length).trimStart()
  if (/^(?:左右|上下|以上|以下|前后|多|余)/u.test(after)) return false
  // A reported forecast, a negated window, and a scenario condition are not instructions.
  const request = before.split(/请(?:你)?|本次(?:要|需)?/u).pop()
  if (/(?:过去|此前|去年|当时|曾经|曾预测|曾判断|原先|(?:报告|研报|公告)(?:称|写道|预计|预测)|假设|假如|如果|若|并非|不是|不要|不看|不考虑)/u.test(request)) return false
  if (!match[1].startsWith('未来')) return true
  const tail = after.replace(/^(?:之?内)?\s*/u, '')
  const clause = tail.split(/[，,。！？?!；;\n]/u)[0]
  const asks = /(?:判断|分析|预测|评估|研判|研究|展望|跟踪|请问)/u.test(before) ||
    /如何|怎样|有何|是否|会不会|吗|哪些|[？?]/u.test(tail.slice(0, clause.length + 1))
  if (!asks && /(?:将|预计|持续|维持|下降|下滑|上涨|下跌|增长|中断|受限)/u.test(clause)) return false
  if (directMetric.test(tail) || targetImpact.test(tail)) return true
  // “判断未来三个月牧原股份的经营影响” puts the target after the time phrase.
  if (/(?:判断|分析|预测|评估|研判|研究|展望|跟踪)(?:其|在)?$/u.test(before) &&
      /^[^，。；？！\s]{1,16}?(?:股份|集团|公司|行业|板块)的?(?:经营|业绩|盈利|营收|估值|表现|影响)/u.test(tail) &&
      !/(?:中断|受阻|停产|限产|短缺|上涨|下跌|持续|导致|造成|如果|假设|若)/u.test(tail.split(/[，。；？！]/u)[0])) return true
  return before === '' && tail === ''
}

export function explicitResearchHorizonDays(event) {
  if (typeof event !== 'string') return null
  let horizon = null
  for (const match of event.matchAll(windowPattern)) {
    if (!isResearchWindow(event, match)) continue
    const duration = singlePattern.exec(match[2])
    if (!duration) return null
    const remainder = event.slice(match.index + match[0].length)
    if (openRange.test(remainder) || otherMetricWindow.test(remainder)) return null
    const count = readInteger(duration[1])
    const days = count * ({ 天: 1, 日: 1, 周: 7, 星期: 7, 月: 30, 年: 365 }[duration[2]])
    if (!Number.isInteger(days) || days < 30 || days > 183 || (horizon !== null && horizon !== days)) return null
    horizon = days
  }
  return horizon
}
