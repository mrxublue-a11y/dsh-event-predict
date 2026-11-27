import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarketView } from '../src/client/panel/market-view.js'
import { marketCases } from '../src/client/panel/market-cases.js'

function mount(result, observations = []) {
  let active
  const states = new Map()
  const React = {
    createElement(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity) } },
    useState(initial) {
      const { slots } = active
      const i = active.next++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], value => { slots[i] = value }]
    },
  }
  const View = createMarketView(React)
  const added = [], removed = [], copied = []
  function resolve(node, path, mounted) {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') {
      const id = path + '-' + node.type.name + '-' + (node.props.key || '')
      if (!states.has(id)) states.set(id, [])
      active = { slots: states.get(id), next: 0 }
      mounted.add(id)
      return resolve(node.type(node.props), id, mounted)
    }
    return { ...node, children: node.children.map((child, i) => resolve(child, path + '/' + i, mounted)) }
  }
  function render() {
    const mounted = new Set()
    const props = { result, observations, onAdd: v => added.push(v), onRemove: i => removed.push(i), onCopy: v => copied.push(v) }
    const tree = resolve(React.createElement(View, props), '', mounted)
    for (const key of states.keys()) if (!mounted.has(key)) states.delete(key)
    return tree
  }
  return { render, added, removed, copied }
}
const text = n => n == null || typeof n === 'boolean' ? '' : typeof n === 'object' ? n.children.map(text).join('') : String(n)
function all(n, type) {
  if (!n || typeof n !== 'object') return []
  return [...(n.type === type ? [n] : []), ...n.children.flatMap(c => all(c, type))]
}
function field(tree, label) {
  const node = all(tree, 'label').find(l => text(l.children[0]) === label)
  assert.ok(node, label)
  return node.children[1]
}
function set(tree, name, value) { field(tree, name).props.onChange({ target: { value } }) }
function trigger(tree, title) {
  const target = all(tree, 'button').find(b => text(b) === title)
  assert.ok(target, title)
  target.props.onClick()
}

test('归档行情按事件、证券、实际窗口选择，截止日之后的案例只在主动开启后出现', () => {
  const report = { requestId: 'test-archive', event: '资料截至日：2020-01-01\n本次事件' }
  const m = mount(report)
  const tree = m.render()
  assert.equal(tree.type, 'details')
  assert.ok(!tree.props.open)
  assert.ok(!text(tree).includes(marketCases[0].title))
  const toggle = all(tree, 'input').find(el => el.props.type === 'checkbox')
  toggle.props.onChange({ target: { checked: true } })
  const candidate = marketCases[0]
  set(m.render(), '历史案例', candidate.caseId)
  set(m.render(), '案例证券', candidate.stock.ticker)
  set(m.render(), '实际交易窗口', candidate.endDate)
  const filled = m.render()
  assert.ok(text(filled).includes('历史案例 · ' + candidate.title))
  assert.ok(text(filled).includes(candidate.startDate + ' 至 ' + candidate.endDate))
  assert.ok(text(filled).includes('事后行情'))
  trigger(filled, '存入本机历史')
  assert.deepEqual(m.added, [{ ...candidate, origin: 'archive' }])
})

test('手录当前证券的同窗行情、显式共享口径、核对百分比与百分点，并保留行情来源', () => {
  const m = mount({ requestId: 'test-manual', event: '样本研究', bullish: [{ ticker: 'ABC', name: '甲公司' }], bearish: [] })
  set(m.render(), '数据来自', 'manual')
  set(m.render(), '共同起点交易日', '2024-01-02')
  set(m.render(), '共同终点交易日', '2024-02-02')
  const inSeries = (i, name, val) => set(all(m.render(), 'fieldset')[i], name, val)
  for (const [key, value] of Object.entries({ '期初收盘': '20', '期末收盘': '20', '币种': 'cny', '收盘口径': 'price', '行情来源': '测试交易所行情表，证券列' })) inSeries(0, key, value)
  for (const [key, value] of Object.entries({ '代码': 'IDX', '名称': '样本指数', '期初收盘': '100', '期末收盘': '99', '行情来源': '测试交易所行情表，指数列' })) inSeries(1, key, value)
  const submit = () => all(m.render(), 'form')[0].props.onSubmit({ preventDefault() {} })
  submit()
  assert.equal(all(m.render(), 'button').some(el => text(el) === '存入本机历史'), false)
  all(all(m.render(), 'fieldset')[1], 'input').find(el => el.props.type === 'checkbox').props.onChange({ target: { checked: true } })
  submit()
  const preview = m.render()
  assert.ok(text(preview).includes('0.00%') && text(preview).includes('-1.00%') && text(preview).includes('+1.00 个百分点'))
  trigger(preview, '存入本机历史')
  const [item] = m.added
  assert.deepEqual(item.stock, { ticker: 'ABC', name: '甲公司', start: 20, end: 20, basis: 'price', currency: 'CNY', source: '测试交易所行情表，证券列' })
  assert.equal(item.origin, 'manual')
  assert.equal(item.title, '样本研究')
  assert.equal(item.benchmark.source, '测试交易所行情表，指数列')
  inSeries(0, '期末收盘', '21')
  assert.equal(all(m.render(), 'button').some(el => text(el) === '存入本机历史'), false)
})

test('拒绝未主动开启的事后手录，并按原数组索引删除可见的行情附件', () => {
  const cutoff = '2020-02-01'
  const template = { origin: 'archive', caseId: 'case-asof', title: '测试复核', label: '区间观察',
    stock: { ticker: 'TEST', name: '样本甲', start: 10, end: 12, currency: 'CNY', basis: 'price', source: '测试证券收盘表' },
    benchmark: { ticker: 'BASE', name: '样本基准', start: 100, end: 101, currency: 'CNY', basis: 'price', source: '测试指数收盘表' },
  }
  const hidden = { ...template, startDate: '2020-01-02', endDate: cutoff, archiveAsOf: '2020-02-03' }
  const visible = { ...template, startDate: '2020-01-02', endDate: cutoff, archiveAsOf: cutoff, marketDataAsOf: cutoff }
  const old = { ...template, startDate: '2020-01-02', endDate: cutoff, archiveAsOf: cutoff }
  const m = mount({ event: '资料截至日：' + cutoff + '\n有明确截止日', bullish: [], bearish: [] }, [hidden, visible, old])
  const summary = m.render()
  assert.equal(all(summary, 'article').length, 1)
  trigger(summary, '复制预测与所示核对')
  assert.deepEqual(m.copied, [[visible]])
  trigger(summary, '移除这条核对')
  assert.deepEqual(m.removed, [1])
  set(m.render(), '数据来自', 'manual')
  assert.equal(field(m.render(), '共同终点交易日').props.max, cutoff)
  assert.ok(field(all(m.render(), 'fieldset')[0], '代码'))
  set(m.render(), '共同起点交易日', '2020-01-02')
  set(m.render(), '共同终点交易日', '2020-02-03')
  for (const i of [0, 1]) for (const [key, val] of Object.entries({
    '代码': 'TEST' + i, '名称': '样本' + i, '期初收盘': '1', '期末收盘': '2', '币种': 'CNY', '收盘口径': 'price', '行情来源': '测试交易所行情表',
  })) set(all(m.render(), 'fieldset')[i], key, val)
  all(m.render(), 'form')[0].props.onSubmit({ preventDefault() {} })
  assert.ok(text(m.render()).includes('请先开启「查看事后行情」'))
  assert.equal(m.added.length, 0)
  set(m.render(), '共同终点交易日', cutoff)
  all(m.render(), 'form')[0].props.onSubmit({ preventDefault() {} })
  assert.ok(text(m.render()).includes('资料时点未核验。请填写'))
  assert.equal(all(m.render(), 'button').some(b => text(b) === '存入本机历史'), false)
  set(m.render(), '我确认两组版本最晚公开于', '2020-02-03')
  all(m.render(), 'form')[0].props.onSubmit({ preventDefault() {} })
  assert.ok(text(m.render()).includes('请先开启「查看事后行情」'))
  all(m.render(), 'input').find(el => el.props.type === 'checkbox').props.onChange({ target: { checked: true } })
  assert.equal(all(m.render(), 'article').length, 3)
  assert.ok(text(all(m.render(), 'article')[2]).includes('资料时点未核验'))
  all(m.render(), 'form')[0].props.onSubmit({ preventDefault() {} })
  trigger(m.render(), '存入本机历史')
  assert.equal(m.added[0].marketDataAsOf, '2020-02-03')
})

test('解释绝对涨跌和相对表现，可以涨而跑输、跌而跑赢，微差不声称输赢', () => {
  const original = marketCases[0]
  const returns = [[100.45, 101], [99, 98], [100.001, 100]]
  const observations = returns.map(([stockEnd, indexEnd]) => ({
    ...original, origin: 'archive',
    stock: { ...original.stock, start: 100, end: stockEnd, basis: 'price' },
    benchmark: { ...original.benchmark, name: '参照指数', start: 100, end: indexEnd, basis: 'price' },
  }))
  const rows = all(mount({ event: '测试方向' }, observations).render(), 'article').map(text)
  assert.ok(rows[0].includes('个股上涨，仍跑输参照指数 0.55 个百分点'))
  assert.ok(rows[1].includes('个股下跌，仍跑赢参照指数 1.00 个百分点'))
  assert.ok(rows[2].includes('涨跌差按两位小数为零'))
  assert.ok(!/跑赢|跑输/.test(rows[2]))
})
