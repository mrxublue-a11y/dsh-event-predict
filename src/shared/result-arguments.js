import { readLogicReview, requiresLogicReview } from './logic-review.js'

const maxChars = 768 * 1024
const maxDepth = 48
const expected = '请只提交 {"result":{…}}，保留原事件和 request_id；参数须为单个完整 JSON 对象。'
const invalid = (hint = '') => { throw new Error(hint ? expected + '（' + hint + '）' : expected) }

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}

// JSON.parse reports syntax errors but silently discards earlier duplicate keys.
// Scan the accepted JSON tokens before using the parsed value. Quoted contents
// (including braces or escaped property names) never act as structural tokens.
const whitespace = char => char === ' ' || char === '\t' || char === '\r' || char === '\n'

// Recovering text must not turn 69.999999999999999 into the integer 70.
function decimal(value) {
  const [mantissa, exponent = '0'] = value.toLowerCase().split('e')
  const [whole, fraction = ''] = mantissa.replace(/^-/, '').split('.')
  const digits = (whole + fraction).replace(/^0+/, '')
  if (!digits) return '0'
  const significant = digits.replace(/0+$/, '')
  return (mantissa.startsWith('-') ? '-' : '') + significant + 'e' +
    (Number(exponent) - fraction.length + digits.length - significant.length)
}

function checkTokens(raw) {
  const stack = []
  const number = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i]
    if (char === '{' || char === '[') {
      if (stack.length >= maxDepth) invalid()
      stack.push(char === '{' ? new Set() : null)
    } else if (char === '}' || char === ']') stack.pop()
    else if (char === '-' || (char >= '0' && char <= '9')) {
      number.lastIndex = i
      const token = number.exec(raw)[0]
      const numeric = Number(token)
      if (token.length > 256 || !Number.isFinite(numeric) || decimal(token) !== decimal(String(numeric))) invalid()
      i = number.lastIndex - 1
    } else if (char === '"') {
      const start = i
      while (++i < raw.length && raw[i] !== '"') if (raw[i] === '\\') i++
      let next = i + 1
      while (whitespace(raw[next])) next++
      if (raw[next] === ':') {
        const names = stack.at(-1)
        const name = JSON.parse(raw.slice(start, i + 1))
        if (!names || names.has(name)) invalid('存在重复字段名 "' + name + '"，请删除重复项')
        names.add(name)
      }
    }
  }
}

function onlyKey(value, field) {
  return Object.hasOwn(value, field) && Reflect.ownKeys(value).length === 1
}

function mayCloseContainer(value, field) {
  if (!isObject(value)) return false
  if (field === 'arguments') {
    // The one-key tool envelope is closed by definition. The complete report
    // object is already present, and ordinary Host validation owns its fields.
    return onlyKey(value, 'result') && isObject(value.result) &&
      typeof value.result.request_id === 'string' && typeof value.result.event === 'string'
  }
  if (field !== 'result' || Object.keys(value).length !== 3 ||
      !['request_id', 'event', 'logicReview'].every(key => Object.hasOwn(value, key)) ||
      !requiresLogicReview(value.request_id) || !/^[A-Za-z0-9_-]{1,96}$/u.test(value.request_id) ||
      typeof value.event !== 'string' || !value.event.trim() || value.event.length > 4000) return false
  const review = value.logicReview
  // An ordinary draft could have further fields. Only the defined compact
  // final has exactly this closed content, including all review edits.
  if (!isObject(review) || typeof review.ticket !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(review.ticket)) return false
  if (!readLogicReview(review)) {
    if (!Object.hasOwn(review, 'recoveryBasis')) {
      throw new Error('复核对象缺少 logicReview.recoveryBasis。请填写 unknown 或 sourced 并重新提交完整的 {"result":{…}} 对象。')
    }
    throw new Error('复核内容尚不完整，不能补齐外层闭括号。请核对 logicReview 各项后以 {"result":{…}} 对象重交。')
  }
  return true
}

export function unpackResultArguments(input) {
  let fixedClose = false
  function object(value, field) {
    if (typeof value === 'string') {
      if (!value || value.length > maxChars) invalid('内容为空或超过体积上限')
      // Only trim the four JSON whitespace characters. Other suffixes must fail.
      let end = value.length
      while (end && whitespace(value[end - 1])) end--
      let raw = value.slice(0, end)
      try { value = JSON.parse(raw) } catch {
        if (fixedClose || !raw.endsWith('}')) invalid('JSON 语法未闭合或疑似输出过长被截断，请精简字段长度后直接传 {"result":{...}} 对象')
        // Removing an extra closing brace and closing an already complete
        // protocol container cannot both yield valid JSON for the same text.
        const shorter = raw.slice(0, -1)
        try {
          value = JSON.parse(shorter)
          raw = shorter
        } catch {
          if (!field || raw.length >= maxChars) invalid('JSON 语法解析失败或被截断，请精简文字并确认直接传 {"result":{...}} 对象')
          raw += '}'
          try { value = JSON.parse(raw) } catch { invalid('JSON 解析失败，请精简文字长度并确认引号与括号配对') }
          checkTokens(raw)
          if (!mayCloseContainer(value, field)) invalid()
          fixedClose = true
          return value
        }
        fixedClose = true
      }
      if (!isObject(value)) invalid()
      checkTokens(raw)
    }
    if (!isObject(value)) invalid()
    return value
  }
  let envelope = object(input)
  if (onlyKey(envelope, 'arguments')) envelope = object(envelope.arguments, 'arguments')
  if (!onlyKey(envelope, 'result')) {
    if (Object.hasOwn(envelope, 'result')) {
      const extras = Reflect.ownKeys(envelope).filter(k => k !== 'result' && typeof k === 'string')
      invalid('检测到与 result 平级的多余键 [' + extras.join(', ') + ']：请把所有报告字段放入 result 对象内部')
    }
    if (typeof envelope.request_id === 'string' && typeof envelope.event === 'string') {
      invalid('缺少外层 {"result":{...}} 包裹：请把报告对象放入 result 字段内，勿把 arguments 当作纯报告传参')
    }
    invalid()
  }
  const result = object(envelope.result, 'result')
  if (onlyKey(result, 'arguments') || onlyKey(result, 'result')) invalid('请勿双层嵌套 result 或 arguments，直接传 {"result":{...}}')
  let size = 0
  const visiting = new Set()
  function verify(value, level) {
    if (level > maxDepth || size > maxChars) invalid()
    // Already decoded JavaScript callers can carry an explicit undefined. Keep
    // it intact for the ordinary field validator and its actionable error.
    if (value === undefined) { size++; return }
    if (value === null || typeof value === 'boolean') { size += 5; return }
    if (typeof value === 'string') { size += value.length + 2; return }
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) invalid()
      size += String(value).length
      return
    }
    if ((!Array.isArray(value) && !isObject(value)) || visiting.has(value)) invalid()
    visiting.add(value)
    size += 2
    if (Array.isArray(value)) {
      if (value.length > maxChars) invalid()
      for (const item of value) { size++; verify(item, level + 1) }
    } else {
      for (const key of Object.keys(value)) {
        size += key.length + 4
        verify(value[key], level + 1)
      }
    }
    visiting.delete(value)
  }
  verify(result, 1)
  if (size > maxChars) invalid()
  return { result }
}
