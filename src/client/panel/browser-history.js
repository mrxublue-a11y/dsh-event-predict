import { HISTORY_STORAGE_KEY } from '../../shared/contract.js'
import { createHistoryStore } from './history.js'

const records = 'history'

function validSnapshot(raw) {
  if (typeof raw !== 'string' || !Array.isArray(JSON.parse(raw))) throw new Error('历史格式无效。')
  return raw
}

function transaction(db, mode, apply) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(records, mode)
    const store = tx.objectStore(records)
    let result, failure
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(failure ?? new Error('本机历史事务未完成。' + (tx.error?.message ?? '')))
    const read = store.get(HISTORY_STORAGE_KEY)
    read.onsuccess = () => {
      try {
        result = apply(read.result, value => store.put(value, HISTORY_STORAGE_KEY))
      } catch (error) {
        failure = error
        tx.abort()
      }
    }
  })
}

// The first writer imports the unmodified v1 string. All later reads and writes
// use the committed IndexedDB row, including an explicitly cleared empty array.
function initialize(db, runtime) {
  return transaction(db, 'readwrite', (raw, put) => {
    if (raw !== undefined) return
    try {
      const legacy = runtime.localStorage.getItem(HISTORY_STORAGE_KEY)
      put(legacy === null ? '[]' : validSnapshot(legacy))
    } catch (error) {
      throw new Error('本机旧历史导入失败，原记录已保留。' + error.message)
    }
  })
}

export function createBrowserHistoryStore({ runtime = globalThis, databaseName = 'event-predict.local-history' } = {}) {
  let opening = null, connection = null, channel = null, closed = false
  const listeners = new Set()

  function broadcast() {
    for (const listener of listeners) {
      try { listener() } catch { /* An observer cannot undo a committed write. */ }
    }
  }

  function notifications() {
    if (!channel && !closed) {
      try {
        channel = new runtime.BroadcastChannel(databaseName + '.changes')
        channel.onmessage = event => { if (event.data === 'committed') broadcast() }
      } catch { /* Persistence is independent of optional cross-window notifications. */ }
    }
    return channel
  }

  function open() {
    if (closed) return Promise.reject(new Error('本机历史连接已关闭。'))
    if (opening) return opening
    const attempt = new Promise((resolve, reject) => {
      let request
      try { request = runtime.indexedDB.open(databaseName, 1) }
      catch { reject(new Error('当前浏览器无法打开本机历史数据库。')); return }
      let blocked = false
      request.onblocked = () => {
        blocked = true
        reject(new Error('其他窗口正在占用本机历史数据库，请关闭旧版窗口后再试。'))
      }
      request.onerror = () => reject(new Error('打开本机历史数据库失败。' + (request.error?.message ?? '')))
      request.onupgradeneeded = () => { request.result.createObjectStore(records) }
      request.onsuccess = () => {
        const db = request.result
        if (blocked || closed) { db.close(); reject(new Error('本机历史连接已关闭。')); return }
        connection = db
        db.onclose = () => {
          if (connection === db) { connection = null; opening = null }
        }
        db.onversionchange = () => { db.close(); db.onclose() }
        initialize(db, runtime).then(() => resolve(db), error => {
          db.close()
          if (connection === db) connection = null
          reject(error)
        })
      }
    })
    opening = attempt
    attempt.catch(() => { if (opening === attempt) opening = null })
    return attempt
  }

  async function run(method, args, write) {
    const db = await open()
    if (closed) throw new Error('本机历史连接已关闭。')
    let changed = false
    const result = await transaction(db, write ? 'readwrite' : 'readonly', (stored, put) => {
      let raw
      try { raw = validSnapshot(stored) } catch { throw new Error('本机历史数据无法读取，本次未保存更改。') }
      const memory = {
        getItem: () => raw,
        setItem: (_key, value) => { raw = value },
        removeItem: () => { raw = '[]' },
      }
      const value = createHistoryStore(memory)[method](...args)
      if (write && raw !== stored) { put(raw); changed = true }
      return value
    })
    if (changed) {
      try { notifications()?.postMessage('committed') } catch { /* Notification is best effort. */ }
      broadcast()
    }
    return result
  }

  const api = {
    subscribe(listener) {
      if (!closed) { listeners.add(listener); notifications() }
      return () => listeners.delete(listener)
    },
    close() {
      closed = true
      channel?.close()
      connection?.close()
      listeners.clear()
    },
  }
  for (const method of ['list', 'read', 'get']) api[method] = (...args) => run(method, args, false)
  for (const method of ['add', 'appendReview', 'appendObservation', 'removeObservation', 'remove', 'clear']) {
    api[method] = (...args) => run(method, args, true)
  }
  return api
}
