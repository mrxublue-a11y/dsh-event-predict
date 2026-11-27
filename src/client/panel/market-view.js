import { latestResearchDate, researchCutoff } from '../../shared/cutoff.js'
import { marketCases } from './market-cases.js'
import { compareMarketWindow, formatMarketMove } from './market-returns.js'

const basisNames = { price: '价格涨跌', 'total-return': '税前含息再投资', 'net-total-return': '税后含息再投资', 'vendor-adjusted': '供应商复权' }
const emptySeries = () => ({ ticker: '', name: '', start: '', end: '', currency: '', basis: '', source: '' })

function describeSpread(stats, name) {
  const stock = formatMarketMove(stats.stockPct)
  const direction = stock === '0.00' ? '个股涨跌约为零' : stats.stockPct > 0 ? '个股上涨' : '个股下跌'
  const spread = formatMarketMove(stats.spreadPp)
  if (spread === '0.00') return direction + '，与' + name + '的涨跌差按两位小数为零。'
  const reversal = (stock.startsWith('+') && stats.spreadPp < 0) || (stock.startsWith('-') && stats.spreadPp > 0)
  return direction + '，' + (reversal ? '仍' : '') + (stats.spreadPp > 0 ? '跑赢' : '跑输') + name + ' ' + spread.slice(1) + ' 个百分点。'
}

export function createMarketView(React) {
  const h = React.createElement
  const option = (value, label) => h('option', { key: value, value }, label)
  const action = (text, fn, attrs = {}) => h('button', { type: 'button', onClick: fn, ...attrs }, text)
  const field = (label, element, wide = false) => h('label', { className: wide ? 'ep-market-wide' : undefined }, h('span', null, label), element)
  const select = (label, value, change, options) => field(label, h('select', { 'aria-label': label, value, onChange: e => change(e.target.value) }, options))
  const input = (value, change, props = {}) => h('input', { value, onChange: e => change(e.target.value), required: true, ...props })

  function sourceLabel(source) {
    if (typeof source === 'string' && /^https?:\/\//i.test(source)) {
      try {
        const url = new URL(source)
        if (!url.username && !url.password) return h('a', { href: url.href, target: '_blank', rel: 'noopener noreferrer' }, url.hostname)
      } catch { /* A plain-text reference remains available. */ }
    }
    return source
  }

  function WindowResult({ item, cutoff }) {
    let stats
    try { stats = compareMarketWindow(item, { cutoff }) }
    catch { return h('p', { className: 'ep-input-error' }, '这条记录的收盘或口径不完整，无法核对。') }
    const seriesLine = (series, pct) => h('div', null,
      h('dt', null, series.name, ' ', h('span', { className: 'ep-tip' }, series.ticker)),
      h('dd', { className: 'ep-mono' }, formatMarketMove(pct), '%'))
    const detail = (label, series) => h('p', null, label + ' · ', series.start + ' → ' + series.end,
      ' · ', series.currency, ' · ', basisNames[series.basis], ' · ', sourceLabel(series.source),
      series.dataAsOf ? (item.origin === 'archive' ? ' · 版本最迟在案于 ' : ' · 版本公开于 ') + series.dataAsOf : null)
    return h('div', { className: 'ep-market-result' },
      h('p', null, h('strong', null, item.origin === 'archive' ? '历史案例 · ' + item.title : '本报告手录'), 
        stats.afterCutoff ? h('span', { className: 'ep-badge' }, '事后行情') : null,
        cutoff && !stats.marketDataAsOf ? h('span', { className: 'ep-badge' }, '资料时点未核验') : null),
      h('p', { className: 'ep-tip' }, item.startDate, ' 至 ', item.endDate, ' · 实际收盘日'),
      item.origin === 'archive' && item.archiveAsOf && item.archiveAsOf !== item.endDate
        ? h('p', { className: 'ep-tip' }, '案例复核节点 ', item.archiveAsOf) : null,
      stats.marketDataAsOf ? h('p', { className: 'ep-tip' }, item.origin === 'archive' ? '该行情版本最迟在案日 ' : '所用行情版本最晚公开于 ', stats.marketDataAsOf) : null,
      item.origin === 'archive' && !stats.marketDataAsOf
        ? h('p', { className: 'ep-tip' }, '此档案未记录供应商行情版本的公开日。') : null,
      stats.spreadPp !== null ? h('p', { className: 'ep-interpretation' }, describeSpread(stats, item.benchmark.name)) : null,
      h('dl', { className: 'ep-market-moves' },
        seriesLine(item.stock, stats.stockPct), seriesLine(item.benchmark, stats.benchmarkPct),
        h('div', null, h('dt', null, '个股减基准'), h('dd', { className: 'ep-mono' },
          stats.spreadPp === null ? '不可比' : formatMarketMove(stats.spreadPp) + ' 个百分点'))),
      stats.limitation ? h('p', { className: 'ep-tip' }, stats.limitation) : null,
      h('details', null, h('summary', null, '核对收盘值与来源'), detail('个股', item.stock), detail('基准', item.benchmark)))
  }

  function ArchiveWindow({ visibleCases, onAdd, cutoff, saving }) {
    const [caseId, setCase] = React.useState('')
    const [ticker, setTicker] = React.useState('')
    const [end, setEnd] = React.useState('')
    const cases = new Map(visibleCases.map(item => [item.caseId, item.title]))
    const byCase = visibleCases.filter(item => item.caseId === caseId)
    const companies = new Map(byCase.map(item => [item.stock.ticker, item.stock.name]))
    const windows = byCase.filter(item => item.stock.ticker === ticker)
    const item = windows.find(entry => entry.endDate === end)
    const observation = item && { ...item, origin: 'archive' }
    if (!cases.size) return h('p', { className: 'ep-tip' }, '这个日期范围内没有可选的历史行情窗口。')
    return h('div', { className: 'ep-market-editor' },
      select('历史案例', caseId, id => { setCase(id); setTicker(''); setEnd('') },
        [option('', '选择已归档事件'), ...[...cases].map(([id, title]) => option(id, title))]),
      caseId ? select('案例证券', ticker, code => { setTicker(code); setEnd('') },
        [option('', '选择证券'), ...[...companies].map(([id, name]) => option(id, name + ' ' + id))]) : null,
      ticker ? select('实际交易窗口', end, setEnd, [option('', '选择窗口'),
        ...windows.map(w => option(w.endDate, w.startDate + ' 至 ' + w.endDate + '（' + w.label + '）'))]) : null,
      observation ? h(WindowResult, { item: observation, cutoff }) : null,
      observation ? action('存入本机历史', () => onAdd(observation), { disabled: saving }) : null
    )
  }

  function ManualWindow({ result, cutoff, allowAfter, onAdd, saving }) {
    const companies = [...(result.bullish || []), ...(result.bearish || [])]
    const [choice, setChoice] = React.useState(companies[0]?.ticker || '')
    const [stock, setStock] = React.useState(emptySeries)
    const [benchmark, setBenchmark] = React.useState(emptySeries)
    const [startDate, setStart] = React.useState('')
    const [endDate, setEnd] = React.useState('')
    const [sameUnits, setSameUnits] = React.useState(false)
    const [versionMode, setVersionMode] = React.useState('common')
    const [dataDate, setDataDate] = React.useState('')
    const [stockDate, setStockDate] = React.useState('')
    const [benchmarkDate, setBenchmarkDate] = React.useState('')
    const [error, setError] = React.useState('')
    const [preview, setPreview] = React.useState(null)
    const today = latestResearchDate()
    const maxDate = cutoff && !allowAfter ? cutoff : today
    const chosen = companies.find(row => row.ticker === choice)
    const change = fn => value => { fn(value); setError(''); setPreview(null) }
    const bound = (obj, put, key, props) => input(obj[key], change(value => put({ ...obj, [key]: value })), props)
    const seriesFields = (name, obj, put, withIdentity, linked) => h('fieldset', { className: 'ep-market-grid' },
      h('legend', null, name),
      withIdentity ? field('代码', bound(obj, put, 'ticker', { maxLength: 40 })) : null,
      withIdentity ? field('名称', bound(obj, put, 'name', { maxLength: 80 })) : null,
      field('期初收盘', bound(obj, put, 'start', { type: 'number', step: 'any', min: '0', inputMode: 'decimal' })),
      field('期末收盘', bound(obj, put, 'end', { type: 'number', step: 'any', min: '0', inputMode: 'decimal' })),
      name === '对照基准' ? h('label', { className: 'ep-check ep-market-wide' },
        h('input', { type: 'checkbox', checked: sameUnits, onChange: e => change(setSameUnits)(e.target.checked) }), '两组行情币种和收盘口径相同') : null,
      !linked ? field('币种', bound(obj, put, 'currency', { maxLength: 3, placeholder: '如 CNY' })) : null,
      !linked ? select('收盘口径', obj.basis, change(basis => put({ ...obj, basis })),
        [option('', '选择口径'), ...Object.entries(basisNames).map(([id, label]) => option(id, label))]) : null,
      field('行情来源', bound(obj, put, 'source', { placeholder: '原文网址或数据表名称', maxLength: 2048 }), true)
    )
    function compute(e) {
      e.preventDefault()
      const stockRow = chosen ? { ...stock, ticker: chosen.ticker, name: chosen.name } : stock
      const indexRow = sameUnits ? { ...benchmark, basis: stock.basis, currency: stock.currency } : benchmark
      const observed = { title: result.event, origin: 'manual', label: '手录窗口', startDate, endDate,
        stock: { ...stockRow }, benchmark: { ...indexRow } }
      if (versionMode === 'common' && dataDate) observed.marketDataAsOf = dataDate
      if (versionMode === 'separate') {
        if (stockDate) observed.stock.dataAsOf = stockDate
        if (benchmarkDate) observed.benchmark.dataAsOf = benchmarkDate
      }
      try {
        const stats = compareMarketWindow(observed, { cutoff })
        if (stats.afterCutoff && !allowAfter) throw new Error('请先开启「查看事后行情」。')
        if (stats.timingStatus === 'unknown' && !allowAfter) throw new Error('资料时点未核验。请填写所用行情版本的公开日，或开启「查看事后行情」。')
        for (const row of [observed.stock, observed.benchmark]) {
          row.start = Number(row.start)
          row.end = Number(row.end)
          row.currency = row.currency.trim().toUpperCase()
        }
        setError(''); setPreview(observed)
      } catch (reason) { setError(reason.message); setPreview(null) }
    }
    return h('form', { className: 'ep-market-editor', onSubmit: compute },
      h('p', { className: 'ep-tip' }, '请核对两边当日均有实际收盘，个股价格已处理拆股转增。'),
      select('本报告证券', choice, change(setChoice),
        [...companies.map(row => option(row.ticker, row.name + ' ' + row.ticker)), option('', '自行指定证券')]),
      h('div', { className: 'ep-market-grid' },
        field('共同起点交易日', input(startDate, change(setStart), { type: 'date', max: maxDate })),
        field('共同终点交易日', input(endDate, change(setEnd), { type: 'date', min: startDate || undefined, max: maxDate }))),
      seriesFields('研究证券', stock, setStock, !chosen, false), seriesFields('对照基准', benchmark, setBenchmark, true, sameUnits),
      h('details', { open: cutoff ? true : undefined },
        h('summary', null, '行情版本公开日'),
        h('div', { className: 'ep-market-editor' },
          h('p', { className: 'ep-tip' }, '填写所用版本实际公开的日期。若行情后来修订，以修订版公开日为准。'),
          select('版本日期填写方式', versionMode, change(setVersionMode), [option('common', '确认两组数据中最晚的公开日'), option('separate', '分别填写两组公开日')]),
          versionMode === 'common' ? field('我确认两组版本最晚公开于', input(dataDate, change(setDataDate), { type: 'date', min: endDate || undefined, max: today, required: false })) :
            h('div', { className: 'ep-market-grid' },
              field('证券版本公开日', input(stockDate, change(setStockDate), { type: 'date', min: endDate || undefined, max: today, required: false })),
              field('基准版本公开日', input(benchmarkDate, change(setBenchmarkDate), { type: 'date', min: endDate || undefined, max: today, required: false }))))),
      h('button', { type: 'submit' }, '计算市场表现'),
      error ? h('p', { role: 'alert', className: 'ep-input-error' }, error) : null,
      preview ? h(WindowResult, { item: preview, cutoff }) : null,
      preview ? action('存入本机历史', () => onAdd(preview), { disabled: saving }) : null
    )
  }

  function MarketPanel({ result, observations, onAdd, onRemove, onCopy, saving }) {
    const [mode, setMode] = React.useState('archive')
    const [allowAfter, setAllowAfter] = React.useState(false)
    const [revision, setRevision] = React.useState(0)
    let cutoff
    try {
      const written = researchCutoff(result.event)
      if (result.researchCutoff && written !== result.researchCutoff) throw Error()
      cutoff = written
    } catch {
      return h('details', { className: 'ep-market-view' }, h('summary', null, '核对市场表现'),
        h('p', null, '本记录的资料截至日不明确，请核实日期后再核对行情。'))
    }
    const visible = item => {
      if (!cutoff) return true
      try { return compareMarketWindow(item, { cutoff }).timingStatus === 'within-cutoff' || allowAfter }
      catch { return false }
    }
    const visibleCases = marketCases.filter(visible)
    const editorKey = mode + revision
    const save = observation => onAdd(observation, { allowUnverified: allowAfter })
    return h('details', { className: 'ep-market-view', 'data-market-view': '' },
      h('summary', null, '核对市场表现'),
      h('p', { className: 'ep-tip' }, '同窗涨跌差只描述相对表现。单一窗口无法判定市场是否已定价，也无法确认事件是涨跌原因。'),
      cutoff ? h('label', { className: 'ep-check' }, h('input', { type: 'checkbox', checked: allowAfter,
        onChange: e => { if (!e.target.checked) setRevision(revision + 1); setAllowAfter(e.target.checked) } }), '查看事后行情（含资料时点未核验的记录）') : null,
      observations.map((item, index) => visible(item) ? h('article', { key: item.id ?? index, className: 'ep-market-saved' },
        h(WindowResult, { item, cutoff }),
        onRemove ? action('移除这条核对', () => onRemove(index, item.id), { disabled: saving }) : null) : null),
      onCopy && observations.some(visible) ? action('复制预测与所示核对', () => onCopy(observations.filter(visible), { allowUnverified: allowAfter })) : null,
      select('数据来自', mode, setMode, [option('archive', '包内历史案例'), option('manual', '为本报告手录行情')]),
      mode === 'archive' ? h(ArchiveWindow, { key: editorKey, visibleCases, onAdd: save, cutoff, saving }) :
        h(ManualWindow, { key: editorKey, result, onAdd: save, cutoff, allowAfter, saving })
    )
  }
  return function MarketView({ result, observations = [], onAdd, onRemove, onCopy, saving }) {
    if (!result) return null
    return h(MarketPanel, { key: result.requestId || result.request_id || result.event, result, observations, onAdd, onRemove, onCopy, saving })
  }
}
