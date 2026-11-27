import assert from 'node:assert/strict'
import test from 'node:test'
import { createIndustryMap } from '../src/client/panel/industry-map.js'

const view = createIndustryMap({
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity) }
  },
})
const all = (node, predicate) => node && typeof node === 'object'
  ? [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))] : []
const text = node => node == null || typeof node === 'boolean' ? ''
  : typeof node === 'object' ? node.children.map(text).join('') : String(node)
const company = (ticker, extra = {}) => ({ ticker, name: '设备公司', market: 'CN', basis: 'classification', role: 'coverage', ...extra })
const node = (id, name, companies, companyCount = companies.length) => ({ id, name, companies, companyCount })
const industry = (id, name, nodes, extra = {}) => ({
  id, name, matchType: 'direct', matchedKeywords: [], reasons: [], nodeCount: nodes.length, nodes, ...extra,
})
function graph(industries, totals = {}, extra = {}) {
  const nodes = industries.flatMap(group => group.nodes)
  const rows = nodes.flatMap(branch => branch.companies)
  return {
    version: 1, industries, missing: [], researchCutoff: null,
    totals: { industries: industries.length, nodes: nodes.length, companies: new Set(rows.map(row => row.ticker)).size,
      candidates: rows.filter(row => row.role === 'candidate').length, memberships: rows.length, ...totals }, ...extra,
  }
}

test('折叠条预览真实候选路径，多重归属各自保留来源及匹配理由', () => {
  const ticker = '688012.SH'
  const first = company(ticker, { role: 'also-mapped', source: { kind: 'classification', document: '原分类表' } })
  const second = company(ticker, { role: 'candidate', matchKind: 'entity', reason: '命中公司名称',
    source: { kind: 'issuer-disclosure', document: '原始年报', publishedAt: '2026-03-31', page: 3,
      url: 'https://example.org/ann.pdf', locatorPrefix: '该公司从事前道设备' } })
  const frozen = graph([industry('one', '甲链', [node('equipment', '甲环节', [first])], { matchType: 'related' }),
    industry('two', '乙链', [node('equipment', '乙环节', [second])])], {}, { researchCutoff: '2026-08-21' })
  const original = JSON.stringify(frozen)
  const tree = view({ graph: frozen })
  assert.equal(tree.type, 'details')
  assert.ok(!tree.props.open)
  assert.match(text(tree.children[0]), /本次产业链图谱.*2 条链 · 2 个环节 · 1 只证券.*命中链：乙链（直接匹配）、甲链（同环节关联）.*焦点示例（链 \/ 环节 \/ 公司）：乙链 \/ 乙环节 \/ 设备公司/u)
  const slashNodeTree = view({ graph: graph([industry('ai', 'AI 算力', [node('mem', '存储 / HBM', [company('HBM1', { name: 'SK海力士', role: 'candidate' })])])]) })
  assert.match(text(slashNodeTree.children[0]), /命中链：AI 算力（直接匹配）.*焦点示例（链 \/ 环节 \/ 公司）：AI 算力 \/ 存储·HBM \/ SK海力士/u)
  assert.match(text(tree), /公司来源按 2026-08-21（含）筛选，行业与环节沿用现行分类/u)
  const chains = all(tree, entry => entry.props['data-map-industry'])
  assert.deepEqual(chains.map(entry => entry.props['data-map-industry']), ['two', 'one'])
  const [primary, alternate] = chains.map(chain => all(chain, entry => entry.props['data-map-company'] === ticker)[0])
  assert.match(text(primary), /核查候选.*命中公司名称.*原始年报.*2026-03-31.*第 3 页.*该公司从事前道设备…/u)
  assert.match(text(alternate), /候选的其他归属.*原分类表/u)
  assert.doesNotMatch(text(alternate), /原始年报|第 3 页/u)
  assert.ok(chains[0].children[0].props.open)
  assert.ok(!chains[1].children[0].props.open)
  assert.equal(all(primary, entry => entry.type === 'a')[0].props.rel, 'noopener noreferrer')
  assert.equal(JSON.stringify(frozen), original)
})

test('图内逐层展开与快照舍去的记录各自标明，所有保留行可访问', () => {
  const rows = Array.from({ length: 6 }, (_, i) => company('A' + i, { name: '样例' + i, role: i === 0 ? 'candidate' : 'coverage' }))
  const nodes = [node('n1', '首环节', rows, 12), ...[2,3,4].map(i => node('n' + i, '其他环节' + i, []))]
  const tree = view({ graph: graph([industry('a', '甲链', nodes, { nodeCount: 9 })],
    { industries: 2, nodes: 15, companies: 34, memberships: 40, candidates: 8 }) })
  const words = text(tree)
  assert.match(words, /本图保留 6 \/ 40 条证券归属/u)
  assert.match(words, /图内保留 1 \/ 8 个核查候选/u)
  assert.match(words, /本图保留 1 \/ 2 条产业链/u)
  assert.match(words, /本图保留 4 \/ 9 个环节/u)
  assert.match(words, /本图保留 6 \/ 12 只证券/u)
  assert.match(words, /本次扫描没有该环节的证券记录/u)
  const more = all(tree, entry => entry.type === 'details' && entry.props.className === 'ep-map-more')
  const moreRows = more.find(detail => text(detail.children[0]) === '另 3 只证券')
  assert.ok(!moreRows.props.open)
  assert.deepEqual(all(moreRows, entry => entry.props['data-map-company']).map(row => row.props['data-map-company']), ['A3','A4','A5'])
  assert.ok(more.some(detail => text(detail.children[0]) === '另 1 个环节'))
})

test('旧档、无匹配、未保留和没有可定位原文各自交代，不推断新归属', () => {
  assert.match(text(view({})), /未保存产业链图谱/u)
  assert.doesNotMatch(text(view({})), /0 只证券/u)
  assert.match(text(view({graph: graph([])})), /未匹配到覆盖范围内的产业链/u)
  assert.match(text(view({graph: graph([industry('a', '甲链', [node('n', '甲环节', [], 12)])],
    { companies: 12, memberships: 12 })})), /本图保留 0 \/ 12 只证券/u)
  const tree = view({graph: graph([industry('a', '甲链', [node('n', '甲环节', [company('A')])])],
    {}, { missing:['局部数据缺失'] })})
  assert.match(text(tree), /缺少可定位的逐公司原文/u)
  assert.match(text(tree), /扫描资料缺口（1）局部数据缺失/u)
})

test('来源保留题名和页码，只将安全的 HTTP(S) 地址渲染为链接', () => {
  for (const url of ['javascript:alert(1)', 'file:///tmp/private.pdf', 'https://user:password@example.org/ann.pdf']) {
    const row = company('A', { source: { kind: 'issuer-disclosure', document: '原文件', page: 4, url } })
    const tree = view({graph: graph([industry('a', '甲链', [node('n', '甲环节', [row])])])})
    assert.match(text(tree), /原文件第 4 页/u)
    assert.deepEqual(all(tree, entry => entry.type === 'a'), [])
  }
})

test('候选前后的真实模板边优先呈现，方向、关系种类和资料逐边独立', () => {
  const next = { from:'focus', to:'buyer', relation:'serves', source:'下游应用报告', url:'https://example.org/down', status:'template' }
  const before = { from:'input', to:'focus', relation:'enables', source:'设备标准', url:'https://example.org/up',
    publishedAt:'2026-03-01', status:'template', needsCalibration:true }
  const other = { from:'elsewhere', to:'buyer', relation:'supplies', source:'采购说明', url:'javascript:alert(1)', status:'template' }
  const chain = industry('one', '设备链', [node('focus','设备制造',[company('A',{role:'candidate',matchKind:'entity'})]),
    node('buyer','整机应用',[]), node('input','设计工具',[]), node('elsewhere','原材料',[])],
    {edges:[other,next,before],edgeCount:4})
  const tree = view({graph:graph([chain],{edges:4})})
  assert.match(text(tree.children[0]), /1 个核查候选/u)
  assert.match(text(tree), /全图保留 3 \/ 4 条环节关系/u)
  const edges = all(tree, el => el.props['data-map-edge'])
  assert.deepEqual(edges.map(edge => edge.props['data-map-edge']), ['enables','serves','supplies'])
  assert.match(text(edges[0]), /设计工具支撑开展设备制造行业模板 · 来源设备标准公开日 2026-03-01/u)
  assert.match(text(edges[1]), /设备制造服务于整机应用行业模板 · 来源下游应用报告/u)
  assert.ok(!text(edges[0]).includes('下游应用报告'))
  assert.match(text(edges[2]), /原材料供给整机应用/u)
  assert.equal(all(edges[2], el => el.type === 'a').length, 0)
  const nested = all(tree, el => el.type === 'details')
  assert.ok(nested.some(detail => text(detail.children[0]) === '另 1 条环节关系'))
})

test('历史留空的边说明资料公开日边界，有未保存关系的旧档也不补画', () => {
  const chain = industry('pork','生猪与猪肉',[node('farm','商品猪养殖',[company('A')])])
  const old = view({graph:graph([chain])})
  assert.match(text(old), /这份图谱未保存环节之间的关系/u)
  const history = view({graph:graph([{...chain,edgeCount:0,edges:[]}],{edges:0},{researchCutoff:'2026-08-21'})})
  assert.match(text(history), /截至 2026-08-21，这条产业链没有留存可核对公开日的环节关系/u)
  assert.deepEqual(all(history, el=>el.props['data-map-edge']), [])
})
