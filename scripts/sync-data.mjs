import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const source = resolve(root, '..', 'stock-lab', 'kb')
const data = resolve(root, 'data')

const rootFiles = ['coverage-manifest.json', 'aliases.json', 'policy.json', 'event-types.json', 'event-precedents.json', 'lenses.json']
const folders = ['chains', 'coverage']
const snapshots = new Map()

// 先完整读取并校验来源，再写插件快照；来源始终只读。
for (const folder of folders) {
  for (const entry of await readdir(resolve(source, folder), { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    if (entry.name.endsWith('.pending.json')) continue
    const relative = folder + '/' + entry.name
    const contents = await readFile(resolve(source, relative))
    JSON.parse(contents.toString('utf8'))
    snapshots.set(relative, contents)
  }
}
for (const name of rootFiles) {
  const contents = await readFile(resolve(source, name))
  JSON.parse(contents.toString('utf8'))
  snapshots.set(name, contents)
}

if (!snapshots.has('chains/index.json') || !snapshots.has('coverage/listing-names.json')) {
  throw new Error('来源缺少 chains/index.json 或 coverage/listing-names.json')
}
const index = JSON.parse(snapshots.get('chains/index.json').toString('utf8'))
if (!Array.isArray(index.industries) || index.industries.length < 27) {
  throw new Error('来源产业链索引不足 27 条')
}
const ids = index.industries.map(industry => industry.id)
const manifest = JSON.parse(snapshots.get('coverage-manifest.json').toString('utf8'))
if (new Set(ids).size !== ids.length || !Array.isArray(manifest.industries) ||
    manifest.industries.length !== ids.length || ids.some((id, i) => id !== manifest.industries[i])) {
  throw new Error('覆盖清单与产业链索引的行业 ID 重复或不一致')
}
for (const id of ids) {
  if (typeof id !== 'string' || !snapshots.has('chains/' + id + '.json') || !snapshots.has('coverage/' + id + '.json')) {
    throw new Error('来源产业链或正式覆盖缺失：' + id)
  }
}

for (const directory of [data, ...folders.map(folder => resolve(data, folder))]) {
  await mkdir(directory, { recursive: true })
  if (!(await lstat(directory)).isDirectory()) throw new Error('快照目录必须是实体目录：' + directory)
}
// 用独立文件替换旧快照，即使旧文件是链接也不会写回来源。
const stage = await mkdtemp(resolve(data, '.sync-'))
try {
  for (const folder of folders) await mkdir(resolve(stage, folder))
  for (const [relative, contents] of snapshots) await writeFile(resolve(stage, relative), contents)
  for (const relative of snapshots.keys()) await rename(resolve(stage, relative), resolve(data, relative))
  for (const folder of folders) {
    for (const entry of await readdir(resolve(data, folder), { withFileTypes: true })) {
      const relative = folder + '/' + entry.name
      if ((entry.isFile() || entry.isSymbolicLink()) && entry.name.endsWith('.json') && !snapshots.has(relative)) {
        await unlink(resolve(data, relative))
      }
    }
  }
} finally {
  await rm(stage, { recursive: true, force: true })
}
const count = folder => [...snapshots.keys()].filter(name => name.startsWith(folder + '/')).length
console.log('清单与索引逐项一致，正式产业链和覆盖各 ' + ids.length + ' 份。')
console.log('已同步 chains/ ' + count('chains') + ' 个 JSON，coverage/ ' + count('coverage') + ' 个 JSON，根元数据 ' + rootFiles.length + ' 个。')
