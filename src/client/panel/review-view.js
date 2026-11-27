import { evidenceReference } from '../../shared/contract.js'
import { latestResearchDate, researchCutoff } from '../../shared/cutoff.js'
import { reviewWindow } from './review.js'

const verdictLabels = {
  supports: '支持原判断', weakens: '削弱原判断', refutes: '推翻原判断', insufficient: '事实仍不足',
}
const statusLabels = { unknown: '期限待定', open: '尚未到期', due: '已到期，待复核', reviewed: '已登记到期复核' }
const anchorLabels = { reported: '报告确认日', cutoff: '历史资料截至日', saved: '首次本机保存日' }
const newReview = () => ({ date: '', fact: '', source: '', verdict: '', kind: 'followup' })

export function reviewWindowLabel(record, period = reviewWindow(record)) {
  return statusLabels[period.status] + (period.dueDate ? ' · 观察期至 ' + period.dueDate : '')
}

export function createReviewView(React) {
  const h = React.createElement
  const option = (value, label, props = {}) => h('option', { key: value, value, ...props }, label)
  const field = (label, control) => h('label', null, h('span', null, label), control)

  function citation(source) {
    const { url, title, locator } = evidenceReference({ source })
    if (!url) return source
    return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' },
      [title, locator].filter(Boolean).join(' · ') || url)
  }

  function ReviewView({ result, record, onAdd, saving = false }) {
    const [open, setOpen] = React.useState(false)
    const [draft, setDraft] = React.useState(newReview)
    const [feedback, setFeedback] = React.useState('')
    const [error, setError] = React.useState('')
    const submitting = React.useRef(false)
    const period = reviewWindow(record ?? { fullResult: result })
    const today = latestResearchDate()
    const reviews = record?.reviews ?? []
    const corrected = new Set(reviews.map(entry => entry.correctsId).filter(Boolean))
    const correcting = draft.correctsId && reviews.find(entry => entry.id === draft.correctsId)
    const canSettle = Boolean(period.dueDate && today >= period.dueDate)
    let writtenCutoff = null
    try { writtenCutoff = researchCutoff(result.event) } catch { /* The original report displays the date conflict. */ }
    function edit(key, value) {
      setDraft({ ...draft, [key]: value })
      setFeedback('')
      setError('')
    }
    function startCorrection(entry) {
      setDraft({ date: entry.date, fact: entry.fact, source: entry.source, kind: entry.kind, verdict: entry.verdict,
        observedThrough: entry.observedThrough || '', correctsId: entry.id })
      setError('')
      setFeedback('')
    }
    async function submit(event) {
      event.preventDefault()
      if (submitting.current || saving) return
      submitting.current = true
      setFeedback('')
      setError('')
      try {
        const { observedThrough, ...input } = draft
        if (input.kind === 'maturity' && observedThrough) input.observedThrough = observedThrough
        await onAdd(input)
        setFeedback(correcting ? '更正已存入本机历史，原记录保留。' : '经营事实和原预测已存入本机历史。')
        setError('')
        setDraft(newReview())
      } catch (failure) {
        setFeedback('')
        setError(failure?.message || '保存失败，请检查本机存储。')
      } finally {
        submitting.current = false
      }
    }
    const recordView = entry => h('article', { key: entry.id, className: 'ep-review-entry' },
      h('h3', null, entry.kind === 'maturity' ? '到期复核' : '跟踪记录', ' · ', verdictLabels[entry.verdict]),
      h('p', { className: 'ep-tip' }, '资料公开日 ', h('time', { dateTime: entry.date }, entry.date),
        writtenCutoff && entry.date > writtenCutoff ? ' · 截至日后披露' : '',
        corrected.has(entry.id) ? ' · 已有更正' : entry.correctsId ? ' · 更正记录' : ''),
      entry.kind === 'maturity' ? h('p', { className: 'ep-tip' }, entry.observedThrough
        ? '经营事实核至 ' + entry.observedThrough : '经营事实覆盖日未记录') : null,
      h('p', null, entry.fact),
      h('p', { className: 'ep-review-citation' }, '来源 · ', citation(entry.source)),
      corrected.has(entry.id) ? null : h('button', { type: 'button', disabled: saving, onClick: () => startCorrection(entry) }, '更正这条记录'))

    return h('details', { className: 'ep-review-view', 'data-review-view': '',
      onToggle: event => setOpen(event.currentTarget.open) },
      h('summary', null, h('strong', null, '经营事实复核'), h('span', { className: 'ep-tip' }, statusLabels[period.status], ' · 查看事后资料')),
      open ? h('div', { className: 'ep-review-body' },
        period.dueDate ? h('p', { className: 'ep-tip' }, anchorLabels[period.anchor], ' ', period.startDate,
          ' · 观察期至 ', h('time', { dateTime: period.dueDate }, period.dueDate),
          period.anchor === 'cutoff' ? '（历史重建）' : '') :
          h('p', { className: 'ep-tip' }, '观察起点或期限待核实，仍可登记跟踪事实。'),
        reviews.length ? h('div', { className: 'ep-review-list', 'aria-label': '已存经营记录' }, reviews.slice().reverse().map(recordView)) : null,
        h('form', { className: 'ep-review-form', onSubmit: submit, 'aria-busy': saving && submitting.current },
          h('h3', null, correcting ? '更正资料公开于 ' + correcting.date + ' 的记录' : '登记经营事实'),
          h('div', { className: 'ep-review-grid' },
            field('复核类型', h('select', { value: draft.kind, disabled: saving, onChange: e => edit('kind', e.target.value) },
              option('followup', '日常跟踪'), option('maturity', '到期复核', { disabled: !canSettle }))),
            field('资料公开日', h('input', { type: 'date', required: true, disabled: saving, value: draft.date, max: today,
              min: draft.kind === 'maturity' ? period.dueDate : undefined, onChange: e => edit('date', e.target.value) }))),
          field('查到的经营事实', h('textarea', { required: true, disabled: saving, value: draft.fact,
            maxLength: 4000, onChange: e => edit('fact', e.target.value), placeholder: '记录公告、经营数据或官方通报中的具体事实。' })),
          field('公开来源', h('input', { required: true, disabled: saving, value: draft.source,
            maxLength: 2048, onChange: e => edit('source', e.target.value), placeholder: '原文链接，或文件名与页码、章节' })),
          field('这项事实对原判断的影响', h('select', { required: true, disabled: saving, value: draft.verdict, onChange: e => edit('verdict', e.target.value) },
            option('', '请选择', { disabled: true }), Object.entries(verdictLabels).map(([value, label]) => option(value, label)))),
          draft.kind === 'maturity' ? h('div', null,
            field('经营事实核至日', h('input', { type: 'date', disabled: saving, value: draft.observedThrough || '',
              required: draft.verdict !== 'insufficient', min: draft.verdict === 'insufficient' ? undefined : period.dueDate,
              max: draft.date || today, onChange: e => edit('observedThrough', e.target.value) })),
            h('p', { className: 'ep-tip' }, '填写材料实际覆盖的最后一天。资料仍不足时可留空，报告继续待复核。')) : null,
          h('div', { className: 'ep-actions' },
            h('button', { type: 'submit', disabled: saving }, saving && submitting.current ? '正在保存…' : correcting ? '存入更正记录' : '存入本机历史'),
            correcting ? h('button', { type: 'button', disabled: saving, onClick: () => { setDraft(newReview()); setError('') } }, '取消更正') : null),
          error ? h('p', { role: 'alert', className: 'ep-input-error' }, error) : null,
          feedback ? h('p', { role: 'status', className: 'ep-tip' }, feedback) : null)) : null)
  }
  return ReviewView
}
