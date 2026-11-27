import { readFile, stat } from 'node:fs/promises'
import { extname, isAbsolute, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SlError } from '../host/errors.js'

const packageDataDir = fileURLToPath(new URL('../../data/', import.meta.url))
const cache = new Map()

export function createDataStore(dataDir = packageDataDir) {
  const root = resolve(dataDir)
  async function readJSON(rel) {
    if (typeof rel !== 'string' || isAbsolute(rel) || extname(rel) !== '.json') {
      throw new SlError('SL_ARGS', '需要数据目录内的 JSON 相对路径')
    }
    const path = resolve(root, rel)
    if (!path.startsWith(root + sep)) throw new SlError('SL_ARGS', '非法数据路径：' + rel)
    try {
      const info = await stat(path, { bigint: true })
      const version = [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
      let entry = cache.get(path)
      if (entry?.version !== version) {
        entry = { version, value: readFile(path, 'utf8').then(JSON.parse) }
        cache.set(path, entry)
      }
      return await entry.value
    } catch (error) {
      cache.delete(path)
      if (error?.code === 'ENOENT') return null
      throw new SlError('SL_IO', '数据文件无法读取或解析：' + rel, { cause: error })
    }
  }
  return { root, readJSON }
}
