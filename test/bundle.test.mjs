import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'

const source = readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8')
assert.doesNotMatch(source, /^\s*(?:import|export)\s/m)
assert.match(source, /dsh-event-predict/)

const modules = []
new Script(source, { filename: 'dist/client.js' }).runInNewContext({
  window: { __ModuleLoader__: { load: definition => modules.push(definition) } },
})
assert.equal(modules.length, 1)
assert.equal(modules[0].id, 'dsh-event-predict')
const client = modules[0].factory(name => {
  assert.equal(name, 'react')
  return { createElement: (type, props) => ({ type, props }) }
})
assert.deepEqual([...client.inject], ['slots', 'sessions'])
console.log('✓ 经典脚本加载 dsh-event-predict，注入 slots 和 sessions')

const catalogListeners = new Set()
const cleanups = []
const slotHooks = new Map()
const registrations = new Map()
client.apply({
  effect: setup => cleanups.push(setup()),
  sessions: {
    create() {},
    retain() {},
    list: {
      getSnapshot: () => ({ phase: 'ready', ids: [] }),
      subscribe(listener) {
        catalogListeners.add(listener)
        return () => catalogListeners.delete(listener)
      },
    },
  },
  slots: {
    inject(name, setup) {
      assert.ok(!slotHooks.has(name), '重复注入 ' + name)
      slotHooks.set(name, setup)
    },
    register(slot, component) {
      assert.ok(!registrations.has(slot.name), '重复注册 ' + slot.name)
      registrations.set(slot.name, { slot, component })
    },
  },
})

for (const name of ['sidebar.panellist', 'main']) {
  assert.ok(slotHooks.has(name), '缺少插槽 ' + name)
  slotHooks.get(name)()
  assert.equal(typeof registrations.get(name)?.component, 'function', '缺少组件 ' + name)
}
const sidebar = registrations.get('sidebar.panellist')
assert.equal(sidebar.slot.id, 'event-predict')
assert.equal(sidebar.slot.label, '事件预测')
const main = registrations.get('main')
assert.equal(main.slot.key, 'event-predict')
const panel = main.component({})
assert.equal(typeof panel.type, 'function')
assert.equal(panel.props.session.getSnapshot().available, true)
console.log('✓ sidebar.panellist 注册 event-predict「事件预测」，main 注册 event-predict')

assert.equal(catalogListeners.size, 1, '会话应订阅目录')
for (const cleanup of cleanups) cleanup()
assert.equal(catalogListeners.size, 0, '卸载应解除会话订阅')
assert.equal(panel.props.session.reset(), false, '卸载后面板的会话应已释放')
console.log('✓ 卸载释放面板会话并解除订阅')
