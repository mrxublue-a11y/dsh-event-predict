/** 将共享契约和客户端模块按依赖顺序拼成 DSH 可加载的经典脚本。 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const clientDir = 'src/client'
const entry = 'src/client/index.js'
const sharedFiles = ['src/shared/industry-map.js', 'src/shared/contract-gross-profit.js', 'src/shared/regime-rules.js', 'src/shared/earnings-bridge.js', 'src/shared/metric-labels.js', 'src/shared/price-claims.js', 'src/shared/result-arguments.js', 'src/shared/cutoff.js', 'src/shared/horizon.js', 'src/shared/impact-periods.js', 'src/shared/perspective-critique.js', 'src/shared/perspective-reasoning.js', 'src/shared/exposure-statement.js', 'src/shared/operating-inference.js', 'src/shared/logic-review.js', 'src/shared/contract.js', 'src/shared/multi-agent.js']
const clientFiles = readdirSync(join(root, clientDir), { recursive: true })
  .filter(file => file.endsWith('.js'))
  .map(file => posix.join(clientDir, file.split(sep).join('/')))
  .sort()
const inputs = new Set([...sharedFiles, ...clientFiles])
const modules = new Map()
const visiting = new Set()
const chunks = []

// 源文件使用具名导入与声明导出。每个模块保留自己的局部作用域。
function compile(file) {
  if (modules.has(file)) return modules.get(file)
  if (visiting.has(file)) throw new Error(`客户端模块循环引用：${file}`)
  visiting.add(file)

  const source = readFileSync(join(root, file), 'utf8')
  const namedImport = /^import\s*\{([\w$,\s]+)\}\s*from\s*(['"])([^'"\r\n]+)\2[ \t]*;?[ \t]*$/gm
  const linked = source.replace(namedImport, (_, names, quote, specifier) => {
    const target = posix.join(posix.dirname(file), specifier)
    if (!/^\.{1,2}\//.test(specifier) || !inputs.has(target)) {
      throw new Error(`${file}：无法打包依赖 ${specifier}`)
    }
    const dependency = compile(target)
    const bindings = names.split(',').map(name => name.trim()).filter(Boolean)
    for (const name of bindings) {
      if (!dependency.exports.includes(name)) throw new Error(`${target} 未导出 ${name}`)
    }
    return `const { ${bindings.join(', ')} } = ${dependency.id};`
  })

  const names = []
  const declaration = /^export\s+((?:async\s+function|function|const|class)\s+([\w$]+))/gm
  const body = linked.replace(declaration, (_, definition, name) => {
    names.push(name)
    return definition
  })
  if (/^\s*(?:import|export)\b/m.test(body) || /\bimport\s*[(.]/.test(body)) {
    throw new Error(`${file}：含有无法拼接的 ESM 语法`)
  }

  const id = `clientModule${modules.size}`
  const wrapper = file === entry ? '' : `const ${id} = `
  const result = names.length ? `\nreturn { ${names.join(', ')} };\n` : '\n'
  chunks.push(`/* ${file} */\n${wrapper}(() => {\n${body}${result}})();`)
  const compiled = { id, exports: names }
  modules.set(file, compiled)
  visiting.delete(file)
  return compiled
}

compile(entry)

const banner = '// 自动生成。修改源码后运行 npm run build:client。'
const output = `${banner}\n(function () {\n'use strict';\n\n${chunks.join('\n\n')}\n})();\n`
// 仅编译检查，在替换发布文件前发现语法错误，无需执行插件。
new Function(output)
mkdirSync(join(root, 'dist'), { recursive: true })
writeFileSync(join(root, 'dist/client.js'), output, 'utf8')
console.log(`✓ dist/client.js ${Buffer.byteLength(output)} bytes（${modules.size} 个模块）`)
