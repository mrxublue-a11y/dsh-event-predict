import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../src/host/index.js'
import { candidateSource } from '../src/core/scan-evidence.js'
import { issuerListings } from '../src/core/scan-entities.js'
import { scanEvent } from '../src/core/scan.js'
import { SCAN_META_KIND, SCAN_TOOL } from '../src/shared/contract.js'

const registered = new Map()
apply({ tools: { register(tool) { registered.set(tool.name, tool) } } })
const tool = registered.get(SCAN_TOOL)
const event = '美国加征半导体出口管制'

async function readData(file) {
  return JSON.parse(await readFile(new URL('../data/' + file, import.meta.url), 'utf8'))
}

test('半导体出口管制命中半导体与 AI 算力，并生成扫描回执', async () => {
  const args = { event, request_id: 'scan_001' }
  const scan = await tool.execute(args)
  assert.equal(scan.kind, SCAN_META_KIND)
  const matched = scan.industries.find(row => row.id === 'semiconductor')
  assert.ok(matched?.matchedKeywords.includes('半导体'))
  assert.ok(scan.industries.some(row => row.id === 'ai-compute'))
  assert.ok(scan.nodes.length > 0 && scan.companies.length > 0)
  assert.deepEqual(scan.totals, {
    industries: scan.industries.length, nodes: scan.nodes.length, companies: scan.companies.length,
  })
  assert.deepEqual(await tool.execute({ event }), scan)

  const meta = tool.output.presentationMeta(args, scan)
  assert.equal(meta.kind, SCAN_META_KIND)
  assert.equal(meta.request_id, args.request_id)
  assert.deepEqual(meta.totals, scan.totals)
  assert.equal(meta.candidateCount, scan.candidates.length)
  const rendered = tool.output.render(args, scan)
  assert.equal(rendered.length, 1)
  assert.equal(rendered[0].type, 'text')
  assert.ok(rendered[0].text.includes(String(scan.companies.length)))
})

test('无关事件返回零行业、零环节、零公司', async () => {
  const scan = await tool.execute({ event: '小区合唱团周日排练新曲' })
  assert.deepEqual(scan.industries, [])
  assert.deepEqual(scan.nodes, [])
  assert.deepEqual(scan.companies, [])
  assert.deepEqual(scan.totals, { industries: 0, nodes: 0, companies: 0 })
  assert.ok(scan.missing.length > 0)
})

test('事件中的实体别名可关联本地公司与产业链', async () => {
  const scan = await tool.execute({ event: '黄仁勋发表讲话' })
  assert.ok(scan.industries.some(industry => industry.id === 'ai-compute'))
  assert.ok(scan.companies.some(company => company.ticker === 'NVDA'))
})

test('多链覆盖中的公司合并后，每个代码仅出现一次且记录可逐项回查', async () => {
  const scan = await tool.execute({ event })
  const snapshots = new Map()
  const tickers = new Set()
  let sourceRows = 0
  for (const { id } of scan.industries) {
    const [chain, coverage] = await Promise.all([
      readData('chains/' + id + '.json'), readData('coverage/' + id + '.json'),
    ])
    snapshots.set(id, { chain, coverage })
    for (const segment of coverage.segments) {
      for (const row of segment.tickers) tickers.add(row.ticker.toUpperCase())
      sourceRows += segment.tickers.length
    }
  }
  assert.ok(sourceRows > tickers.size, '样本中应存在重复代码')
  assert.deepEqual(new Set(scan.companies.map(row => row.ticker.toUpperCase())), tickers)
  assert.equal(scan.companies.length, tickers.size)

  for (const company of scan.companies) {
    const { chain, coverage } = snapshots.get(company.industry)
    const node = chain.nodes.find(row => row.id === company.nodeId)
    assert.ok(node, company.ticker + ' 的环节无来源')
    assert.equal(company.segment, node.segment)
    const segment = coverage.segments.find(row => row.nodeId === company.nodeId)
    const source = segment?.tickers.find(row => row.ticker === company.ticker)
    assert.ok(source, company.ticker + ' 未出现在对应环节的正式覆盖中')
    for (const field of ['name', 'market', 'level', 'basis']) {
      assert.equal(company[field], source[field], company.ticker + ' 的 ' + field + ' 与来源不符')
    }
  }
})

test('正式覆盖决定新能源车公司集合，已移出的链内示例不会回流', async () => {
  const scan = await tool.execute({ event: '新能源车' })
  const coverage = await readData('coverage/ev-battery.json')
  const expected = new Set(coverage.segments.flatMap(segment => segment.tickers.map(row => row.ticker)))
  const companies = scan.companies.filter(company => company.industry === 'ev-battery')
  assert.deepEqual(new Set(companies.map(row => row.ticker)), expected)
})

test('事件原文接受 1 至 4000 个字符，拒绝缺失和越界参数', async () => {
  for (const value of ['甲', '甲'.repeat(4000)]) {
    assert.equal((await tool.execute({ event: value })).kind, SCAN_META_KIND)
  }
  for (const args of [{}, { event: '' }, { event: '甲'.repeat(4001) }]) {
    await assert.rejects(tool.execute(args), { code: 'SL_ARGS' })
  }
})

test('生猪外运的同义改写返回同一批带可核查环节依据的候选', async () => {
  const scans = []
  for (const term of ['生猪', '活猪', '待出栏的猪']) {
    const output = await tool.execute({ event: '主产区持续暴雨，' + term + '外运受阻。' })
    assert.deepEqual(output.industries.map(row => row.id), ['pork'])
    assert.ok(output.candidates.length)
    assert.ok(output.candidates.every(row => row.nodeId === 'farming' && row.reason.includes(term)))
    scans.push(output.candidates.map(row => row.ticker))
  }
  assert.deepEqual(scans[1], scans[0])
  assert.deepEqual(scans[2], scans[0])
  const control = await tool.execute({ event: '暴雨过后小区家长讨论小猪佩奇动画。' })
  assert.deepEqual(control.candidates, [])
})

test('央行利率情景只给待检验的渠道；个人借款和央行无关事件不触发', async () => {
  for (const action of ['降息', '加息', '暂不降息', '下调基准利率']) {
    const args = { event: '假设美联储' + action + '，哪些行业先受到影响？' }
    const scan = await tool.execute(args)
    assert.deepEqual(new Set(scan.industries.map(row => row.id)), new Set(['gold', 'nonbank-finance']))
    assert.ok(scan.industries.every(row => row.matchType === 'scenario' && !row.matchedKeywords.length))
    assert.ok(scan.candidates.length > 0 && scan.candidates.every(row => row.kind === 'scenario'))
    assert.deepEqual(new Set(scan.candidates.map(row => row.industry)), new Set(['gold', 'nonbank-finance']))
    assert.match(tool.output.render(args, scan)[0].text, /情景假设/)
  }
  for (const event of ['小额借款平台给个人降息', '央行举行文化展览', '央行开会。另一家平台下调利率。']) {
    assert.equal((await tool.execute({ event })).totals.industries, 0)
  }
})

test('面向模型的文本展示有限的实名环节候选、原文限定词和未命中说明', async () => {
  const args = { event: '假设某国暂不对半导体设备与材料新增出口管制。' }
  const scan = await tool.execute(args)
  const rows = scan.candidates
  assert.ok(rows.length > 0 && rows.length <= 24 && rows.length < scan.companies.length)
  assert.equal(new Set(rows.map(row => row.ticker)).size, rows.length)
  assert.ok(rows.every(row => ['semicap', 'silicon-wafer', 'fab-chemicals'].includes(row.nodeId)))
  const text = tool.output.render(args, scan)[0].text
  assert.match(text, /原文条件或状态措辞：假设、暂不/)
  assert.doesNotMatch(text, /南天信息/)
  for (const row of rows) {
    assert.ok(text.includes(row.ticker) && text.includes(row.name) && text.includes(row.nodeName))
    assert.ok(text.includes('L' + row.level) && text.includes(row.basis))
    assert.ok(scan.companies.some(company => company.ticker === row.ticker))
  }
  const noHits = { event: '临时调整到场时间' }
  const empty = await tool.execute(noHits)
  assert.match(tool.output.render(noHits, empty)[0].text, /未命中本地产业/)
  const entity = await tool.execute({ event: '黄仁勋发表讲话' })
  assert.deepEqual(entity.candidates.map(row => row.ticker), ['NVDA'])
})

test('模型可见的候选使用同一行业、环节与证券对应的披露标题、日期、页或章节及链接', async () => {
  for (const event of ['半导体设备与材料出口管制', '黄仁勋发表讲话']) {
    const args = { event }
    const scan = await tool.execute(args)
    const rendered = tool.output.render(args, scan)[0].text
    for (const row of scan.candidates) {
      const coverage = await readData('coverage/' + row.industry + '.json')
      const segment = coverage.segments.find(item => item.nodeId === row.nodeId)
      const original = segment.tickers.find(item => item.ticker === row.ticker).source
      assert.equal(row.source.kind, 'issuer-disclosure')
      for (const key of ['companyTicker', 'document', 'publishedAt', 'url', 'page', 'section']) {
        assert.equal(row.source[key], original[key])
        if (original[key]) assert.ok(rendered.includes(String(original[key])))
      }
      if (row.source.locator) assert.equal(row.source.locator, original.locator)
      if (row.source.locatorPrefix) assert.ok(original.locator.startsWith(row.source.locatorPrefix))
    }
    assert.match(rendered, /快照所引公司披露/)
  }
})

test('归类、入库日期和不匹配的发行人均不能被升级成公司披露事实', () => {
  const row = { ticker: '111111.SZ', level: 1, basis: 'classification' }
  assert.equal(candidateSource(row, undefined), null)
  const record = { standard: '行业分类', asof: '2026-11-20', admittedAt: '2026-11-22', locator: '长'.repeat(400) }
  const source = candidateSource(row, record)
  assert.equal(source.kind, 'coverage-reference')
  assert.equal(source.document, undefined)
  assert.equal(source.publishedAt, undefined)
  assert.equal(source.locator, undefined)
  assert.equal(source.locatorPrefix, '长'.repeat(160))
  assert.equal(candidateSource(row, { ...record, companyTicker: '222222.SZ' }), null)
})

test('代码或有公告语境的正式名称仅提取对应证券，不把名称内的行业词误作同行线索', async () => {
  for (const [event, ticker] of [
    ['601919.SH披露了新安排', '601919.SH'], ['中远海控发布公告', '601919.SH'], ['中远海控调整航线', '601919.SH'],
    ['首创环保公布了业绩', '600008.SH'], ['股票代码 600008', '600008.SH'],
    ['秋乐种业发布公告', '920087.BJ'], ['NYSE:F 披露财报', 'F'],
  ]) {
    const result = await tool.execute({ event })
    assert.deepEqual(result.candidates.map(row => row.ticker), [ticker], event)
    assert.equal(result.candidates[0].kind, 'entity')
  }
  for (const event of ['快递编号 601919 已到货', 'A601919.SHX发布公告', '老百姓到青岛港散步', '社区学校组织秋游活动']) {
    assert.deepEqual((await tool.execute({ event })).candidates, [], event)
  }
})

test('供给中断的分离表述定位到受冲击环节', async () => {
  for (const [event, industry, node] of [
    ['某铜矿因罢工暂停生产', 'copper', 'mining'], ['集装箱码头因罢工停摆', 'container-shipping', 'terminal'],
  ]) {
    const scan = await tool.execute({ event })
    assert.ok(scan.candidates.length)
    assert.ok(scan.candidates.every(row => row.industry === industry && row.nodeId === node))
  }
})

test('跨市场同一发行人只列一份经营敞口，保留原证券清单和指定股份', async () => {
  const event = '假设美联储降息'
  const args = { event }
  const result = await tool.execute(args)
  const codes = new Set(['600547.SH', '01787.HK'])
  assert.equal(result.companies.filter(row => codes.has(row.ticker)).length, 2)
  const issuer = result.candidates.filter(row => codes.has(row.ticker))
  assert.equal(issuer.length, 1)
  assert.equal(issuer[0].ticker, '600547.SH')
  assert.deepEqual(issuer[0].otherListings, [{ name: '山东黄金（H股）', ticker: '01787.HK', market: 'HK' }])
  const text = tool.output.render(args, result)[0].text
  assert.match(text, /同一发行人、共同经营敞口：01787.HK 山东黄金/)
  assert.match(text, /分开评分需要可核查的股份类别或市场特异证据/)
  for (const input of ['01787.HK发布公告', '山东黄金（H股）发布公告', '山东黄金H股公布业绩', '只看港股，山东黄金发布公告']) {
    const hits = (await tool.execute({ event: input })).candidates
    assert.deepEqual(hits.map(row => row.ticker), ['01787.HK'], input)
    assert.equal(hits[0].otherListings[0].ticker, '600547.SH')
  }
  const hk = await tool.execute({ event: event + '，只看港股' })
  assert.ok(hk.candidates.length && hk.candidates.every(row => row.market === 'HK'))
})

test('不同主体、近似名称、同市场多个同名发行人不凭字面合并', () => {
  const home = { ticker: '1.SH', name: '示例制药', market: 'CN' }
  const share = { ticker: '1.HK', name: '示例制药（H股）', market: 'HK' }
  const subsidiary = { ticker: '2.HK', name: '示例制药生物', market: 'HK' }
  const other = { ticker: '2.SH', name: '示例制药集团', market: 'CN' }
  const map = issuerListings([home, share, subsidiary, other])
  assert.deepEqual([...map.keys()].sort(), ['1.HK', '1.SH'])
  assert.equal(issuerListings([share, other, subsidiary]).size, 0)
  assert.equal(issuerListings([home, { ...home, ticker: '3.SH' }, share]).size, 0)
})

test('覆盖文件缺失时仍可按模板证券查询，新增正式覆盖后立即切换证券集合', async t => {
  const root = await mkdtemp(join(tmpdir(), 'event-predict-coverage-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const write = (file, value) => writeFile(join(root, file), JSON.stringify(value))
  await Promise.all([mkdir(join(root, 'chains')), mkdir(join(root, 'coverage'))])
  const old = { ticker: '111111.SH', name: '旧测试股份', market: 'CN', node: 'plant' }
  const fresh = { ticker: '222222.SH', name: '新测试股份', market: 'CN', level: 2, basis: 'classification' }
  await Promise.all([
    write('chains/index.json', { industries: [{ id: 'fixture', name: '样本产业', keywords: ['样本产业'] }] }),
    write('chains/fixture.json', { industry: 'fixture', nodes: [{ id: 'plant', name: '样本工厂', segment: 'factory' }], instruments: [old] }),
  ])
  const fallback = await scanEvent(root, old.ticker)
  assert.deepEqual(fallback.candidates.map(row => row.ticker), [old.ticker])
  assert.ok(fallback.missing.includes('coverage/fixture.json 缺失'))
  await write('coverage/fixture.json', { industry: 'fixture', segments: [{ nodeId: 'plant', tickers: [fresh] }] })
  assert.deepEqual((await scanEvent(root, old.ticker)).candidates, [])
  assert.deepEqual((await scanEvent(root, fresh.ticker)).candidates.map(row => row.ticker), [fresh.ticker])
})

test('真实库按披露当日包含证券，前一天及更早的回放不泄露尚未披露的证券或节点资料', async () => {
  const args = date => ({ event: '资料截至日：' + date + '\n黄仁勋发表讲话' })
  const before = await tool.execute(args('2026-02-24'))
  assert.ok(before.companies.every(row => row.ticker !== 'NVDA'))
  assert.ok(before.candidates.every(row => row.ticker !== 'NVDA'))
  assert.doesNotMatch(tool.output.render(args('2026-02-24'), before)[0].text, /NVDA/)
  const day = await tool.execute(args('2026-02-25'))
  assert.equal(day.researchCutoff, '2026-02-25')
  assert.equal(day.candidates.find(row => row.ticker === 'NVDA').source.publishedAt, '2026-02-25')
  assert.ok(day.nodes.length && day.nodes.every(row => Object.keys(row).sort().join() === 'id,industry,name,segment'))
  assert.equal(tool.output.presentationMeta(args('2026-02-25'), day).researchCutoff, '2026-02-25')
  const historicalArgs = { event: '资料截至日：2024-07-01\n假设美联储降息' }
  const historical = await tool.execute(historicalArgs)
  assert.equal(historical.totals.companies, 0)
  assert.deepEqual(historical.candidates, [])
  const rendered = tool.output.render(historicalArgs, historical)[0].text
  assert.match(rendered, /现行快照/)
  assert.match(rendered, /历史市场实际覆盖情况仍待核实/)
  const normal = await tool.execute({ event: '黄仁勋发表讲话' })
  assert.equal(Object.hasOwn(normal, 'researchCutoff'), false)
  assert.equal(normal.candidates[0].ticker, 'NVDA')
})

test('逐行截止先于去重、候选截断、别名匹配和跨市场关联，模板与入库日期不能替代披露日', async t => {
  const root = await mkdtemp(join(tmpdir(), 'event-predict-cutoff-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await Promise.all([mkdir(join(root, 'chains')), mkdir(join(root, 'coverage'))])
  const write = (file, value) => writeFile(join(root, file), JSON.stringify(value))
  const node = id => ({ id, name: '受测环节' + id, segment: 'testing', aliases: ['截止后内部别名'], basis: '不应外泄的图谱事实' })
  const row = (ticker, name, publishedAt, market = 'CN') => ({ ticker, name, market, level: 1, basis: 'verified',
    admittedAt: '2018-01-01', source: { companyTicker: ticker, document: '测试归属文件', publishedAt } })
  const admissible = { ...row('111111.SH', '试验股份', '2024-06-30'), level: 2 }
  const hShare = row('00001.HK', '试验股份（H股）', '2024-07-01', 'HK')
  const templateRow = { ...row('999999.SH', '模板公司', undefined), node: 'a' }
  const event = term => '资料截至日：2024-06-30\n' + term
  const future = Array.from({ length: 27 }, (_, i) => row(String(100000 + i) + '.SH', '未来公司' + i, '2024-07-01'))
  await Promise.all([
    write('chains/index.json', { industries: [{ id: 'fixture', name: '受测行业', keywords: ['受测行业'] }] }),
    write('aliases.json', { aliases: [{ id: hShare.ticker, kind: 'instrument', alias: '隐去的别名' }] }),
    write('chains/fixture.json', { industry: 'fixture', nodes: [node('a'), node('b')], instruments: [templateRow] }),
  ])
  assert.deepEqual((await scanEvent(root, event('受测行业'))).companies, [])
  await write('coverage/fixture.json', { asof: '2024-01-01', industry: 'fixture', segments: [
    { nodeId: 'a', tickers: [...future, hShare, row(admissible.ticker, admissible.name, '2024-07-02'),
      row('888888.SH', '日期缺失', undefined), row('777777.SH', '无效日期', '2024-02-30'), row('444444.SH', '无效年份', '0000-01-01'),
      { ...admissible, ticker: '666666.SH', name: '错误归属' }] },
    { nodeId: 'b', tickers: [admissible] },
  ] })
  const scan = await scanEvent(root, event('受测行业'))
  assert.deepEqual(scan.candidates.map(({ ticker, nodeId, level }) => [ticker, nodeId, level]), [[admissible.ticker, 'b', 2]])
  assert.deepEqual(scan.companies.map(row => row.ticker), [admissible.ticker])
  assert.equal(scan.candidates[0].otherListings, undefined)
  assert.doesNotMatch(JSON.stringify(scan), /00001\.HK|截止后内部别名|不应外泄|日期缺失|错误归属|未来公司/)
  const hidden = await scanEvent(root, event('隐去的别名发布公告'))
  assert.deepEqual(hidden.industries, [])
  assert.deepEqual(hidden.candidates, [])
})

test('普通合同陈述可识别交易任一方和重复出现的发行人，仍拒街道、短码与无关句子', async () => {
  const question = '假设宁德时代与外部客户签订了一份新增电池销售合同，不挤占其他订单。如在未来90天内按期交付、客户验收并满足收入确认条件，不含税收入为300万元，新增营业成本为200万元。集团同期其他业务、费用和税项均未知。请判断这笔合同对毛利和集团净利润的影响，并说明如何核验。'
  const candidates = async (event) => (await tool.execute({event})).candidates
  const names = async (event) => (await candidates(event)).map(row => row.ticker).sort()
  const real = await candidates(question)
  assert.deepEqual(real.map(row => [row.ticker,row.kind,row.industry]), [['300750.SZ','entity','ev-battery']])
  for (const text of [
    '外部客户同宁德时代签署了供货协议。', '参观宁德时代路，随后宁德时代与一家客户续签销售合同。',
    '到访宁德时代路之前，请判断宁德时代未来三个月的订单情况。', '假设公司将与宁德时代共同签约。',
  ]) assert.deepEqual(await names(text), ['300750.SZ'], text)
  assert.deepEqual(await names('宁德时代与中远海控共同签署长期运输协议。'), ['300750.SZ','601919.SH'])
  assert.deepEqual(await names('只看港股，山东黄金与当地客户签订合同。'), ['01787.HK'])
  assert.deepEqual(await names('只看A股，山东黄金与当地客户签订合同。'), ['600547.SH'])
  for (const text of [
    '快递编号300750与订单编号600008签订合同。','F与当地供应商签署供货协议。','老百姓与街坊签订购销协议。',
    '参观宁德时代路，随后外部客户签订销售合同。','走到牧原股份路口与商家签订合同。',
    '沿宁德时代与中远海控之间的步道散步。另有公司签订购销合同。','到宁德时代路口与外部客户签约。',
  ]) assert.deepEqual(await names(text), [], text)
  assert.deepEqual(await names('资料截至日：2026-03-09\n' + question), [])
  assert.deepEqual(await names('资料截至日：2026-03-10\n' + question), ['300750.SZ'])
})

test('人事披露给出离任和复任原文，公开日与生效日分开，同一公司或其他任期单独判断', async () => {
  const run = event => tool.execute({event})
  const event = '最近黄仁勋被董事会辞去了CEO职务，然后前几天才恢复CEO重返公司的。'
  const scan = await run(event)
  const rows = scan.governanceDisclosures
  assert.deepEqual(rows.map(r => [r.ticker, r.action, r.effectiveDate, r.publishedAt]), [
    ['NVDA', 'resignation', '2026-11-11', '2026-11-12'],
    ['NVDA', 'reinstatement', '2026-11-22', '2026-11-23'],
  ])
  assert.deepEqual(tool.output.presentationMeta({event}, scan).governanceDisclosures, rows)
  assert.match(rows[0].detail, /接受.*辞呈/)
  for (const row of rows) {
    const text = tool.output.render({event}, scan)[0].text
    assert.ok(text.includes(row.quote) && text.includes(row.url))
    assert.match(text, /经营影响另行判断/)
  }
  for (const event of ['英伟达CEO变更', 'Jensen Huang was reinstated as CEO',
    '黄仁勋重新担任CEO', '如果黄仁勋返任CEO，经营会怎样？']) {
    assert.equal((await run(event)).governanceDisclosures.length, 2, event)
  }
  for (const event of ['如果2030年黄仁勋重返英伟达', '2024年3月英伟达CEO离职',
    '2026-10-22 黄仁勋返任', '9月黄仁勋复职', 'AMD董事会恢复苏姿丰CEO职务',
    '英伟达CEO谈论AMD领导层变更', '黄仁勋回归中国市场', '英伟达董事长复职',
    '黄仁勋表示欢迎代理CEO王某复职', '黄仁勋发表讲话。另一位CEO离职。',
    '黄仁勋辞去微软CEO职务', '黄仁勋返任苹果CEO', 'Jensen Huang reinstated as CEO of AMD',
    '英伟达CEO变更定价政策', '黄仁勋重返英伟达开发者大会', '如果明年黄仁勋复职']) {
    assert.ok(!(await run(event)).governanceDisclosures?.length, event)
  }
  const empty = await run('英伟达CEO谈论AMD领导层变更')
  assert.ok(empty.missing.some(gap => gap.includes('本次没有联网检索')))
})

test('人事变动按8-K公开日回看，11月22日不能提前读到当日生效但尚未公开的复任', async () => {
  const run = async date => (await tool.execute({event: '资料截至日：' + date + '\n黄仁勋返任CEO'})).governanceDisclosures
  assert.deepEqual(await run('2026-11-11'), [])
  assert.deepEqual((await run('2026-11-12')).map(r => r.action), ['resignation'])
  const eve = await run('2026-11-22')
  assert.deepEqual(eve.map(r => r.action), ['resignation'])
  assert.doesNotMatch(JSON.stringify(eve), /000104581026000090|2026-11-23/)
  assert.equal((await run('2026-11-23')).length, 2)
})

test('扫描文本附带产业链传导路径、环节定义与按截至日过滤的历史先例', async () => {
  const h200Event = '美国对H200芯片对华出口许可调整引发算力供应链讨论。'
  const scan = await tool.execute({ event: h200Event, request_id: 'ep-r3-local-scan-context' }, { agent: { id: 'session-event-predict-ep-r3-local-scan-context' } })
  const text = tool.output.render({ event: h200Event, request_id: 'ep-r3-local-scan-context' }, scan)[0].text
  assert.match(text, /产业链传导结构与环节特征/)
  assert.match(text, /模板传导路径/)
  assert.match(text, /可参考历史先例/)
  assert.match(text, /H200 对华出口许可调整/)
  assert.match(text, /90天后/)
  assert.match(text, /180天后/)
  assert.ok(!text.includes('industryMap'))

  const beforeEvent = '资料截至日：2026-01-12\n' + h200Event
  const beforeScan = await tool.execute({ event: beforeEvent })
  assert.doesNotMatch(tool.output.render({ event: beforeEvent }, beforeScan)[0].text, /H200 对华出口许可调整（2026-01-13）/)

  const midEvent = '资料截至日：2026-04-20\n' + h200Event
  const midScan = await tool.execute({ event: midEvent })
  const midText = tool.output.render({ event: midEvent }, midScan)[0].text
  assert.match(midText, /H200 对华出口许可调整（2026-01-13）/)
  assert.match(midText, /90天后/)
  assert.doesNotMatch(midText, /180天后/)
})
