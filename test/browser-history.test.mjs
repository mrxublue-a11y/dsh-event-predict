import test from 'node:test'
import assert from 'node:assert/strict'
import { createBrowserHistoryStore } from '../src/client/panel/browser-history.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES } from '../src/shared/contract.js'

// Only the IDB methods used by the adapter. Every transaction sees the previous
// commit and can fail after put(), just as a real transaction can abort at commit.
function environment(initial = null) {
  const state = { legacy: initial, raw: undefined, imports: 0, failCommit: false }
  let tail = Promise.resolve(), made = false
  const db = {
    close() {}, createObjectStore() {},
    transaction() {
      const read = {}
      let value, aborted = false, changed = false
      const tx = {
        objectStore: () => ({ get: () => read, put: next => { value = next; changed = true } }),
        abort: () => { aborted = true },
      }
      tail = tail.then(() => {
        read.result = state.raw
        read.onsuccess()
        if (state.failCommit && changed) { state.failCommit = false; aborted = true; tx.error = new Error('quota') }
        if (aborted) tx.onabort()
        else { if (changed) state.raw = value; tx.oncomplete() }
      })
      return tx
    },
  }
  const runtime = {
    indexedDB: { open() {
      const request = { result: db }
      queueMicrotask(() => { if (!made) { made = true; request.onupgradeneeded() } request.onsuccess() })
      return request
    } },
    localStorage: { getItem() { state.imports++; return state.legacy } },
  }
  return { state, runtime, store: () => createBrowserHistoryStore({ runtime }) }
}

function sampleReport() {
  return { requestId: 'demo-review', event: '假设公司供应受阻。', summary: { overall: '演示冲击', horizonDays: 90, confidence: 'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({ id, title: PERSPECTIVE_TITLES[id], narrative: '示例', confidence: 'low' })),
    bullish: [], bearish: [], lowConfidence: [], falsifiers: ['情景反证'], openQuestions: ['待核实'], dataGaps: ['无可靠数据'], disclaimers: ['测试'] }
}

test('首读原子导入；清空并重开不再导入旧快照', async () => {
  const legacy = JSON.stringify([{ id: 'old', event: '既有报告', createdAt: '2024-01-01T13:00:00Z' }])
  const env = environment(legacy)
  const [a,b] = [env.store(),env.store()]
  assert.deepEqual((await Promise.all([a.list(),b.read()])).map(rows=>rows[0].id), ['old','old'])
  assert.equal(env.state.imports, 1)
  assert.equal(env.state.raw, legacy)
  await a.clear()
  assert.deepEqual(await b.list(), [])
  assert.deepEqual(await env.store().list(), [])
  assert.equal(env.state.legacy, legacy)
  assert.equal(env.state.imports, 1)
})

test('并发保存同一报告幂等，两窗口两次追加都进入权威快照', async () => {
  const env = environment()
  const [a,b] = [env.store(),env.store()]
  const report = sampleReport()
  const [first, second] = await Promise.all([a.add({fullResult:report}), b.add({fullResult:report})])
  assert.equal(first.id, second.id)
  const note = { date:'2024-07-01', source:'样例公司经营简报', verdict:'insufficient' }
  await Promise.all([a.appendReview(report, first.id, {...note, fact:'产线恢复'}), b.appendReview(report, first.id, {...note, fact:'公布新订单'})])
  const persisted = await env.store().list()
  assert.equal(persisted.length, 1)
  assert.deepEqual(persisted[0].reviews.map(row=>row.fact).sort(), ['产线恢复','公布新订单'].sort())
})

test('导入无效/失败可重试；写事务在提交失败时不返回成功或发通知', async () => {
  const env = environment('{bad')
  const store = env.store()
  await assert.rejects(store.list(), /旧历史导入失败/)
  assert.equal(env.state.raw, undefined)
  assert.equal(env.state.legacy, '{bad')
  env.state.legacy = '[]'
  env.state.failCommit = true
  await assert.rejects(store.list(), /未完成/)
  assert.equal(env.state.raw, undefined)
  await store.list()
  let changes=0
  store.subscribe(()=>changes++)
  env.state.failCommit = true
  await assert.rejects(store.add({event:'示例'}), /未完成/)
  assert.equal(changes, 0)
  assert.deepEqual(await store.list(), [])
  await store.add({event:'再试'})
  assert.equal(changes, 1)
  assert.equal((await store.list())[0].event, '再试')
})

test('拒绝损坏的权威数据、禁用数据库和已关闭的连接', async () => {
  const env = environment()
  const store = env.store()
  await store.list()
  env.state.raw = '{}'
  await assert.rejects(store.add({event:'测试'}), /历史数据无法读取/)
  assert.equal(env.state.raw, '{}')
  assert.equal(env.state.imports, 1)
  store.close()
  await assert.rejects(store.list(), /已关闭/)
  await assert.rejects(createBrowserHistoryStore({runtime:{}}).list(), /无法打开/)
})
