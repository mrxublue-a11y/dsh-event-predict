export const INDUSTRY_MAP_CSS = `
[data-industry-map] { min-width:0; border-block:1px solid var(--ep-line); color:var(--ep-text); }
[data-industry-map] summary { cursor:pointer; padding:5px 2px; overflow-wrap:anywhere; }
[data-industry-map] summary::marker { color:var(--ep-muted); font-size:.82em; }
[data-industry-map] :is(a,summary):focus-visible { outline:2px solid var(--ep-accent); outline-offset:2px; }
[data-industry-map] > summary { padding:10px 2px; }
[data-industry-map] > summary strong { font-size:16px; }
[data-industry-map] .ep-map-count, [data-industry-map] .ep-map-kind { margin-inline-start:.65em; font-size:12px; font-weight:400; color:var(--ep-muted); }
[data-industry-map] .ep-map-path { display:block; margin:2px 0 0 1.15em; font-size:14px; color:var(--ep-subtle); }
[data-industry-map] .ep-map-body { padding:0 4px 10px; }
[data-industry-map] .ep-map-note { color:var(--ep-muted); margin:3px 0 8px; font-size:13px; }
[data-industry-map] .ep-map-tree { list-style:none; margin:0; padding:0; }
[data-industry-map] .ep-map-tree .ep-map-tree { margin-inline-start:7px; padding-inline-start:13px; border-inline-start:1px solid var(--ep-line); }
[data-industry-map] .ep-map-tree li { position:relative; min-width:0; }
[data-industry-map] .ep-map-tree .ep-map-tree > li::before { content:""; position:absolute; inset-inline-start:-13px; top:1.05em; width:9px; border-top:1px solid var(--ep-line); pointer-events:none; }
[data-industry-map] .ep-map-ticker { font:12px var(--ep-mono); margin-inline-start:.55em; color:var(--ep-subtle); overflow-wrap:anywhere; }
[data-industry-map] .ep-map-evidence { border-inline-start:2px solid var(--ep-line); margin:2px 0 8px 5px; padding:4px 9px; color:var(--ep-subtle); font-size:13px; }
[data-industry-map] .ep-map-evidence p + p { margin-top:3px; }
[data-industry-map] .ep-map-evidence a { color:var(--ep-accent); text-decoration:underline; text-underline-offset:2px; }
[data-industry-map] .ep-map-more > summary { color:var(--ep-subtle); font-size:13px; }
[data-industry-map] .ep-map-more > .ep-map-tree { margin-inline-start:0; border:0; padding:0; }
[data-industry-map] .ep-map-more > .ep-map-tree > li::before { display:none; }
[data-industry-map] .ep-map-relations { margin:6px 0 10px; padding:6px 10px; border-inline-start:2px solid var(--ep-line); background:var(--ep-inset); }
[data-industry-map] .ep-map-relations h3 { font-size:14px; }
[data-industry-map] .ep-map-relations .ep-map-note { margin-bottom:3px; }
[data-industry-map] .ep-map-relations > .ep-map-tree { margin:0; border:0; padding:0; }
[data-industry-map] .ep-map-relations .ep-map-tree > li::before { display:none; }
[data-industry-map] .ep-map-endpoint { display:inline-block; max-width:100%; padding:2px 7px; border:1px solid var(--ep-line); border-radius:4px; background:var(--ep-surface); color:var(--ep-ink); font-weight:600; vertical-align:middle; }
[data-industry-map] .ep-map-verb { display:inline-flex; align-items:center; gap:4px; margin-inline:.4em; color:var(--ep-subtle); font-size:13px; }
[data-industry-map] .ep-map-verb::before { content:""; width:.7em; border-top:1px solid currentColor; }
[data-industry-map] .ep-map-verb::after { content:"→"; font:16px/1 var(--ep-mono); }
[data-industry-map-fallback] { color:var(--ep-muted); font-size:13px; }
@container event-predict (max-width:480px) {
  [data-industry-map] summary { min-height:44px; padding-block:8px; }
  [data-industry-map] > summary .ep-map-count { display:block; margin-inline-start:1.25em; }
}
`

export function createIndustryMap(React) {
  const h = React.createElement
  const matchLabels = { direct: '直接匹配', related: '同环节关联', scenario: '情景线索' }
  const roleLabels = { candidate: '核查候选', 'also-mapped': '候选的其他归属', coverage: '覆盖样本' }
  const marketLabels = { CN: 'A股', HK: '港股', US: '美股', TW: '台股', KR: '韩股' }
  const relationWords = {
    supplies:'供给', enables:'支撑开展', delivers:'交付至', lifecycle:'接续至', connects:'衔接',
    serves:'服务于', informs:'指导', end_of_life:'退役后进入', progresses_to:'进展至', supports:'支持',
    submits_evidence:'提交资料至', permits:'获批后进入', triggers:'触发', influences:'影响',
    components:'提供组件给', design_inputs:'提供设计输入给',
  }

  function safeMapUrl(value) {
    if (typeof value !== 'string' || !/^https?:\/\//iu.test(value)) return null
    try {
      const url = new URL(value)
      return url.username || url.password ? null : url
    } catch {
      return null
    }
  }

  function note(value, key) {
    return h('p', { className: 'ep-map-note', key }, value)
  }

  // Promote just the most specific path, keeping the snapshot order among its peers.
  function previewPath(industries) {
    const rank = { entity: 0, node: 1, scenario: 2, industry: 3 }
    let best = null
    for (const industry of industries) {
      for (const node of industry.nodes) {
        for (const company of node.companies) {
          const score = company.role === 'candidate' ? rank[company.matchKind] ?? 3
            : company.role === 'also-mapped' ? 4 : 5
          if (!best || score < best.score) best = { industry, node, company, score }
        }
        if (!best || best.score > 6) best = { industry, node, score: 6 }
      }
      if (!best) best = { industry, score: 7 }
    }
    return best
  }

  function focusFirst(items, focus) {
    return focus && items.includes(focus) ? [focus, ...items.filter(item => item !== focus)] : items
  }

  // Hidden siblings stay in the same branch and are available without another request.
  function branches(items, visible, unit, render) {
    const drawn = items.slice(0, visible).map(render)
    if (items.length > visible) {
      drawn.push(h('li', { key: 'more' }, h('details', { className: 'ep-map-more' },
        h('summary', null, '另 ' + (items.length - visible) + ' ' + unit),
        h('ul', { className: 'ep-map-tree' }, items.slice(visible).map(render)))))
    }
    return h('ul', { className: 'ep-map-tree' }, drawn)
  }

  function sourceDetails(row) {
    const source = row.source
    const link = safeMapUrl(source?.url)
    const title = source?.document || (link && '打开来源（' + link.hostname + '）')
    const location = [
      source?.publishedAt && '公开日 ' + source.publishedAt,
      source?.page && '第 ' + source.page + ' 页', source?.section,
    ].filter(Boolean).join(' · ')
    const excerpt = source?.locator || (source?.locatorPrefix && source.locatorPrefix + '…')
    const basisLabel = {
      verified: '公司业务归属', classification: '行业分类', 'industry-consensus': '行业归类',
    }[row.basis]
    return h('div', { className: 'ep-map-evidence' },
      row.reason && h('p', null, row.reason),
      h('p', null, source?.kind === 'issuer-disclosure' ? '归属依据 · 公司披露' : '归属依据' + (basisLabel ? ' · ' + basisLabel : '')),
      title && h('p', null, link ? h('a', { href: link.href, target: '_blank', rel: 'noopener noreferrer' }, title) : title),
      source?.standard && h('p', null, source.standard),
      location && h('p', null, location),
      excerpt && h('p', null, '定位片段　', excerpt),
      !title && !excerpt && h('p', null, '缺少可定位的逐公司原文。'))
  }

  function companyRow(row) {
    return h('li', { key: row.ticker, 'data-map-company': row.ticker }, h('details', null,
      h('summary', null, h('strong', null, row.name), h('span', { className: 'ep-map-ticker' }, [marketLabels[row.market], row.ticker].filter(Boolean).join(' ')),
        h('span', { className: 'ep-map-kind' }, roleLabels[row.role], ' · 归属依据')),
      sourceDetails(row)))
  }

  function nodeRow(node, lead) {
    const companies = focusFirst(node.companies, lead?.company)
    const retained = companies.length
    return h('li', { key: node.id, 'data-map-node': node.id }, h('details', { open: node === lead?.node },
      h('summary', null, node.name, h('span', { className: 'ep-map-count' }, node.companyCount + ' 只证券')),
      retained > 0 && branches(companies, 3, '只证券', companyRow),
      retained < node.companyCount && note('本图保留 ' + retained + ' / ' + node.companyCount + ' 只证券。'),
      node.companyCount === 0 && note('本次扫描没有该环节的证券记录。')))
  }

  function relations(industry, focus, cutoff) {
    if (!Array.isArray(industry.edges)) return note('这份图谱未保存环节之间的关系。')
    const names = new Map(industry.nodes.map(node => [node.id, node.name]))
    const edges = industry.edges.filter(edge => names.has(edge.from) && names.has(edge.to))
    const next = edges.find(edge => edge.from === focus?.id)
    const previous = edges.find(edge => edge.to === focus?.id)
    const near = focus ? edges.filter(edge => edge.from === focus.id || edge.to === focus.id) : []
    const ordered = [...new Set([previous, next, ...near, ...edges].filter(Boolean))]

    function edgeRow(edge) {
      const link = safeMapUrl(edge.url)
      const label = edge.source || (link && '打开关系资料（' + link.hostname + '）')
      const status = edge.status === 'template' ? '行业模板' : '行业资料'
      return h('li', { key: [edge.from, edge.to, edge.relation].join('/'), 'data-map-edge': edge.relation }, h('details', null,
        h('summary', null, h('span', { className: 'ep-map-endpoint' }, names.get(edge.from)),
          h('span', { className: 'ep-map-verb' }, relationWords[edge.relation] || edge.relation),
          h('span', { className: 'ep-map-endpoint' }, names.get(edge.to)), h('span', { className: 'ep-map-kind' }, status + ' · 来源')),
        h('div', { className: 'ep-map-evidence' },
          label ? h('p', null, link ? h('a', { href:link.href, target:'_blank', rel:'noopener noreferrer' }, label) : label)
            : h('p', null, '本条关系缺少可定位来源。'),
          h('p', null, edge.publishedAt ? '公开日 ' + edge.publishedAt : '来源公开日未记录。'),
          edge.needsCalibration && h('p', null, '传导时间和幅度仍待核验。'))))
    }
    if (industry.edgeCount === 0) return note(cutoff
      ? '截至 ' + cutoff + '，这条产业链没有留存可核对公开日的环节关系。'
      : '这条产业链未收录环节之间的关系。')
    return h('section', { className:'ep-map-relations', 'aria-label': industry.name + '的环节关系' },
      h('h3', null, '环节之间的关系'),
      note('关系描述行业环节，具体公司的客户和订单仍需另查。'),
      ordered.length > 0 && branches(ordered, 2, '条环节关系', edgeRow),
      ordered.length < industry.edgeCount && note('本图保留 ' + ordered.length + ' / ' + industry.edgeCount + ' 条环节关系。'))
  }

  function industryRow(industry, lead, cutoff) {
    const nodes = focusFirst(industry.nodes, lead?.node)
    const keywordText = industry.matchedKeywords?.join('、')
    return h('li', { key: industry.id, 'data-map-industry': industry.id }, h('details', { open: industry === lead?.industry },
      h('summary', null, h('strong', null, industry.name),
        h('span', { className: 'ep-map-kind' }, [matchLabels[industry.matchType], industry.nodeCount + ' 个环节'].filter(Boolean).join(' · '))),
      keywordText && note('命中词　' + keywordText),
      industry.reasons?.length > 0 && note(industry.reasons.join('。')),
      relations(industry, industry === lead?.industry ? lead.node : nodes.find(node => node.companies.some(row => row.role === 'candidate')), cutoff),
      nodes.length > 0 && branches(nodes, 3, '个环节', node => nodeRow(node, lead)),
      nodes.length < industry.nodeCount && note('本图保留 ' + nodes.length + ' / ' + industry.nodeCount + ' 个环节。'),
      industry.nodeCount === 0 && note('本次扫描没有该产业链的环节记录。')))
  }

  return function IndustryMap({ graph }) {
    if (!graph || graph.version !== 1) {
      return h('p', { 'data-industry-map-fallback': true }, graph ? '此版本的产业链图谱暂时无法显示。' : '这份报告未保存产业链图谱。')
    }
    const { industries, totals } = graph
    const lead = previewPath(industries)
    const orderedChains = focusFirst(industries, lead?.industry)
    const chainSummary = orderedChains.map(item =>
      item.name + (matchLabels[item.matchType] ? '（' + matchLabels[item.matchType] + '）' : '')
    ).join('、')
    const nodeLabel = lead?.node?.name ? lead.node.name.replace(/\s*\/\s*/gu, '·') : ''
    const path = [lead?.industry?.name, nodeLabel, lead?.company?.name].filter(Boolean).join(' / ')
    const rows = industries.flatMap(industry => industry.nodes.flatMap(node => node.companies))
    const candidates = new Set(rows.filter(row => row.role === 'candidate').map(row => row.ticker)).size
    const retainedEdges = industries.reduce((n, industry) => n + (industry.edges?.length || 0), 0)
    const count = totals.industries + ' 条链 · ' + totals.nodes + ' 个环节 · ' + totals.companies + ' 只证券 · ' + totals.candidates + ' 个核查候选'
    const missing = graph.missing || []
    return h('details', { 'data-industry-map': true },
      h('summary', null, h('strong', null, '本次产业链图谱'), h('span', { className: 'ep-map-count' }, count),
        chainSummary && h('span', { className: 'ep-map-path' }, '命中链：', chainSummary),
        path && h('span', { className: 'ep-map-path' }, '焦点示例（链 / 环节 / 公司）：', path)),
      h('div', { className: 'ep-map-body' },
        totals.industries === 0 ? note('本次扫描未匹配到覆盖范围内的产业链。') :
          note('枝线表示业务归属。同一证券可列在多个环节，事件的实际影响仍需核验。'),
        graph.researchCutoff && note('公司来源按 ' + graph.researchCutoff + '（含）筛选，行业与环节沿用现行分类。'),
        candidates < totals.candidates && note('图内保留 ' + candidates + ' / ' + totals.candidates + ' 个核查候选。'),
        rows.length < totals.memberships && note('本图保留 ' + rows.length + ' / ' + totals.memberships + ' 条证券归属，证券总数按代码去重。'),
        retainedEdges < totals.edges && note('全图保留 ' + retainedEdges + ' / ' + totals.edges + ' 条环节关系。'),
        industries.length < totals.industries && note('本图保留 ' + industries.length + ' / ' + totals.industries + ' 条产业链。'),
        industries.length > 0 && branches(focusFirst(industries, lead?.industry), 3, '条产业链', industry => industryRow(industry, lead, graph.researchCutoff)),
        missing.length > 0 && h('details', { className: 'ep-map-more' }, h('summary', null, '扫描资料缺口（' + missing.length + '）'),
          h('ul', null, missing.map((entry, i) => h('li', { key: i }, entry))))))
  }
}
