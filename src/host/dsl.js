import { SlError } from './errors.js'

export function assertLossless(value, path = '$', ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number' && Number.isFinite(value)) return
  if (typeof value !== 'object' || ancestors.has(value)) throw new SlError('SL_OUTPUT', '非法 JSON 值：' + path)
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    throw new SlError('SL_OUTPUT', '非 JSON 对象：' + path)
  }
  if (Reflect.ownKeys(value).some((key) => typeof key === 'symbol')) throw new SlError('SL_OUTPUT', 'Symbol 键：' + path)
  ancestors.add(value)
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) assertLossless(value[i], path + '[' + i + ']', ancestors)
  } else {
    for (const [key, v] of Object.entries(value)) assertLossless(v, path + '.' + key, ancestors)
  }
  ancestors.delete(value)
}

// DSH 编译器只支持有限的 JSON Schema 关键字；这里在产物上会剔除其余关键字，
// 运行时校验仍由 execute 内显式代码或 shared contract 承担。
const SCHEMA_KEYS = new Set(['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'description'])

export function sanitizeSchema(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
  const out = {}
  for (const [key, value] of Object.entries(schema)) {
    if (!SCHEMA_KEYS.has(key)) continue
    if (key === 'properties') {
      out[key] = Object.fromEntries(Object.entries(value ?? {}).map(([k, v]) => [k, sanitizeSchema(v)]))
    } else if (key === 'items') {
      out[key] = sanitizeSchema(value)
    } else if (key === 'oneOf') {
      out[key] = (value ?? []).map(sanitizeSchema)
    } else if (key === 'required') {
      out[key] = Array.isArray(value) ? [...value] : value
    } else {
      out[key] = value
    }
  }
  return out
}

export function toJsonSchema(spec) {
  const properties = {}, required = []
  for (const [key, { required: needed, ...schema }] of Object.entries(spec ?? {})) {
    properties[key] = sanitizeSchema(schema)
    if (needed) required.push(key)
  }
  return { type: 'object', properties, required, additionalProperties: false }
}

export function validate(schema, value, path = '$', code = 'SL_ARGS') {
  const fail = (why) => { throw new SlError(code, '参数 ' + path + ' ' + why) }
  if (schema.oneOf) {
    let matched = 0
    for (const branch of schema.oneOf) {
      try { validate(branch, value, path, code); matched++ } catch (error) { if (!(error instanceof SlError)) throw error }
    }
    if (matched !== 1) fail('需要恰好匹配一个 oneOf 分支')
  }
  const types = [schema.type]
  const matches = (type) => type === undefined || (type === 'null' ? value === null
    : type === 'array' ? Array.isArray(value)
    : type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value)
    : type === 'integer' ? Number.isInteger(value)
    : type === 'number' ? typeof value === 'number' && Number.isFinite(value)
    : typeof value === type)
  if (!types.some(matches)) fail('需要 ' + types.join('/'))
  if (schema.enum && !schema.enum.includes(value)) fail('必须是 ' + schema.enum.join(' / ') + ' 之一')
  if (Array.isArray(value) && schema.items) value.forEach((v, i) => validate(schema.items, v, path + '[' + i + ']', code))
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) if (value[key] === undefined) fail('缺少必填字段 ' + key)
    for (const [key, v] of Object.entries(value)) {
      if (Object.hasOwn(schema.properties ?? {}, key)) validate(schema.properties[key], v, path + '.' + key, code)
      else if (schema.additionalProperties === false) fail('包含未知字段 ' + key)
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') validate(schema.additionalProperties, v, path + '.' + key, code)
    }
  }
}

export function defineTool(def) {
  if (!/^[a-z0-9_]+$/.test(def.name)) throw new SlError('SL_ARGS', '工具名不合法')
  const parameters = toJsonSchema(def.parameters)
  const outputSchema = sanitizeSchema(def.output.schema)
  return {
    name: def.name,
    description: def.description,
    parameters,
    output: {
      ...def.output,
      schema: outputSchema,
      render(args, value) {
        const content = def.output.render(def.normalizeArguments ? def.normalizeArguments(args) : args, value)
        assertLossless(content)
        return content
      },
      ...(def.output.presentationMeta ? { presentationMeta(args, value) {
        const meta = def.output.presentationMeta(def.normalizeArguments ? def.normalizeArguments(args) : args, value)
        assertLossless(meta)
        return meta
      } } : {}),
    },
    async execute(args, exec) {
      try {
        const normalized = def.normalizeArguments ? def.normalizeArguments(args) : (args ?? {})
        validate(parameters, normalized)
        const value = await def.execute(normalized, exec)
        assertLossless(value)
        validate(outputSchema, value, '$result', 'SL_OUTPUT')
        return value
      } catch (error) {
        if (error instanceof SlError) throw error
        throw new SlError('SL_ARGS', error.message, { cause: error })
      }
    },
  }
}
