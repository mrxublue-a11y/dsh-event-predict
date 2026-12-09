import {
  HISTORY_STORAGE_KEY,
  PANEL_TITLE,
  PERSPECTIVE_TITLES,
  evaluateEvidenceBanner,
} from '../../shared/contract.js'
import { researchCutoff } from '../../shared/cutoff.js'
import { requiresDeepDeduction } from '../../shared/logic-review.js'
import { reasoningModes, readPerspectiveReasoning } from '../../shared/perspective-reasoning.js'
import { createBrowserHistoryStore } from './browser-history.js'
import { inferHistoryTier, isUnresolvedResult } from './history.js'
import {
  createResultView,
  extractHeadlineSentence,
  givenCalculation,
  renderCompanyTag,
  renderScenarioSection,
} from './result-view.js'
import { PANEL_CSS } from './styles.js'
import { explainError } from './error-copy.js'
import { evidenceChip } from '../../shared/metric-labels.js'
import { createIndustryMap, INDUSTRY_MAP_CSS } from './industry-map.js'
import { createPublicResearchView } from './public-research.js'
import { createGovernanceDisclosures } from './governance-disclosures.js'

export const SETTINGS_STORAGE_KEY = 'event-predict.settings.v1'

export function readPanelSettings(storage = globalThis.localStorage) {
  const defaults = { skipConfirmation: false, colorScheme: 'red-up' }
  try {
    const raw = storage?.getItem?.(SETTINGS_STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw)
    return {
      skipConfirmation: parsed?.skipConfirmation === true,
      colorScheme: parsed?.colorScheme === 'green-up' ? 'green-up' : 'red-up',
    }
  } catch {
    return defaults
  }
}

export function writePanelSettings(settings, storage = globalThis.localStorage) {
  const normalized = {
    skipConfirmation: settings?.skipConfirmation === true,
    colorScheme: settings?.colorScheme === 'green-up' ? 'green-up' : 'red-up',
  }
  try {
    storage?.setItem?.(SETTINGS_STORAGE_KEY, JSON.stringify(normalized))
  } catch { /* Local preference persistence is best-effort. */ }
  return normalized
}

export const EXAMPLES = [
  { id: 'bis-cloud', label: 'BIS云算力新规', text: '2026年11月，美国商务部（BIS）发布《应对先进半导体远程访问》临时最终规则，管控向海外数据中心出口AI算力芯片及向中国主体提供远程GPU云算力租用，并将部分东南亚与南美国家纳入转运许可范围，给予90天过渡期。请评估未来三个月对AI算力、半导体及国产昇腾产业链的影响。' },
  { id: 'hbm-cycle', label: 'HBM存储超级周期', text: '2026年下半年全球AI资本开支重心加快转向大规模推理，HBM与DRAM先进产能高度紧缺，带动存储芯片价格、先进封装及液冷AI服务器需求同步走高。请分析未来三个月对半导体及AI算力产业链各环节的影响。' },
  { id: 'aidc-storage', label: '长时储能与AIDC备电', text: '2026年下半年新型储能加速向市场化独立储能与4–8小时长时储能转型，同时AIDC智算中心高可靠备电需求放量，电池企业密集推出长时储能专用大电芯。请分析未来三个月对动力电池与储能电池、光伏逆变器及电力系统产业链的影响。' },
  { id: 'copper-cut', label: '铜精矿紧缺减产', text: '2026年下半年全球铜精矿加工费（TC）持续恶化、铜价创历史高位，叠加国内废铜税务监管趋严与副产品硫酸价格走弱，多家国内铜冶炼厂在四季度安排检修减产。请分析未来三个月对铜矿采选、冶炼与下游铜材加工产业链的影响。' },
  { id: 'mideast-shipping', label: '中东局势与航运绕行', text: '2026年下半年中东局势及红海通行持续受阻迫使大量船只绕行好望角，推高国际油价与远洋运价及保费。请分析未来三个月对油气勘采与炼销、集装箱航运与港口产业链的影响。' },
]

const phaseLabels = {
  idle: '等待输入事件。',
  creating: '正在创建预测会话…',
  opening: '正在连接预测会话…',
  sending: '正在提交事件…',
  queued: '已排队，等待执行…',
  confirming: '阶段 1 扫描已完成，请确认题意后开始五视角推演。',
  running: '正在生成预测结果…',
  success: '预测已完成。',
  error: '预测失败，请重试。',
  canceled: '已取消等待。已提交的任务可能仍在运行。',
}
const busyPhases = new Set(['creating', 'opening', 'sending', 'queued', 'confirming', 'running'])

function prepareDraft(draft) {
  const text = draft.trim()
  try {
    const cutoff = researchCutoff(text)
    return { text, cutoff, error: text.length > 4000 ? '提交文本超过 4000 字，请缩短事件原文。' : '' }
  } catch (error) {
    return { text, error: error.message }
  }
}

export function createPanel(React, createStore = createBrowserHistoryStore) {
  const h = React.createElement
  const ResultView = createResultView(React)
  const IndustryMap = createIndustryMap(React)
  const PublicResearchView = createPublicResearchView(React)
  const GovernanceDisclosures = createGovernanceDisclosures(React)

  function PanelIcon({ size = 16, active } = {}) {
    return h('svg', {
      width: size, height: size, viewBox: '0 0 64 64', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      style: { display: 'block', opacity: active ? 1 : 0.7 }, 'aria-hidden': true,
    }, [
      h('rect', { key: 'frame', x: 2, y: 2, width: 60, height: 60, rx: 14, opacity: 0.55, strokeWidth: 2.5 }),
      ...[[18, 18], [46, 18], [18, 46], [46, 46]].map(([cx, cy]) =>
        h('circle', { key: cx + '-' + cy, cx, cy, r: 4, fill: 'currentColor' })),
      h('path', { key: 'links', d: 'M22 22 L42 42 M42 22 L22 42', strokeWidth: 2.5 }),
      h('path', { key: 'mid', d: 'M18 32 H46', opacity: 0.55, strokeWidth: 2 }),
    ])
  }

  function button(action, label, onClick, props = {}) {
    return h('button', { key: action, type: 'button', 'data-action': action, onClick, ...props }, label)
  }

  function EventPredictPanel({ session, historyStore } = {}) {
    const access = React.useRef(null)
    const writing = React.useRef(false)
    const [saving, setSaving] = React.useState(false)
    const [history, setHistory] = React.useState({ items: [], error: '', loading: true })
    const [selection, setSelection] = React.useState(null)
    const selectedId = selection?.id
    const [draft, setDraft] = React.useState('')
    const [premiseDraft, setPremiseDraft] = React.useState('')
    const [liveDetailOpen, setLiveDetailOpen] = React.useState(false)
    const [settings, setSettings] = React.useState(() => readPanelSettings())
    const autoSavedKey = React.useRef('')
    const [snapshot, setSnapshot] = React.useState(() => session?.getSnapshot() || {})
    const [tip, setTip] = React.useState('')
    const [manualCopy, setManualCopy] = React.useState(null)
    const copyArea = React.useRef(null)
    const copyGeneration = React.useRef(0)
    const detailHeading = React.useRef(null)

    const { skipConfirmation, colorScheme } = settings

    function updateSettings(patch) {
      setSettings(prev => writePanelSettings({ ...prev, ...patch }))
    }

    function toggleSkipConfirmation() {
      updateSettings({ skipConfirmation: !skipConfirmation })
    }

    function toggleColorScheme() {
      updateSettings({ colorScheme: colorScheme === 'green-up' ? 'red-up' : 'green-up' })
    }

    React.useEffect(() => {
      const refresh = () => setSnapshot(session?.getSnapshot() || {})
      const unsubscribe = session?.subscribe(refresh)
      refresh()
      return unsubscribe
    }, [session])

    React.useEffect(() => {
      if (selectedId) detailHeading.current?.focus()
    }, [selectedId])

    React.useEffect(() => {
      const store = historyStore ?? createStore()
      const host = globalThis.window
      let active = true
      let revision = 0
      async function refresh() {
        const read = ++revision
        try {
          const items = await store.list()
          if (!active || read !== revision) return
          setHistory({ items, error: '', loading: false })
          setSelection(previous => previous && (items.find(item => item.id === previous.id) ?? previous))
        } catch (error) {
          if (active && read === revision) setHistory(previous => ({
            ...previous, loading: false, error: '无法读取本机历史。' + (error?.message || '请检查存储权限。'),
          }))
        }
      }
      const storageChanged = event => { if (event.key === HISTORY_STORAGE_KEY || event.key === null) refresh() }
      access.current = { store, refresh }
      const unsubscribe = store.subscribe?.(refresh)
      refresh()
      if (host?.addEventListener) {
        host.addEventListener('focus', refresh)
        if (!store.subscribe) host.addEventListener('storage', storageChanged)
      }
      return () => {
        active = false
        access.current = null
        unsubscribe?.()
        if (host?.removeEventListener) {
          host.removeEventListener('focus', refresh)
          if (!store.subscribe) host.removeEventListener('storage', storageChanged)
        }
        if (!historyStore) store.close()
      }
    }, [historyStore])

    React.useEffect(() => {
      if (!manualCopy || !copyArea.current) return
      copyArea.current.focus()
      copyArea.current.select()
      try {
        if (globalThis.document?.execCommand?.('copy')) {
          setManualCopy(null)
          setTip('已复制。')
        }
      } catch { /* Keep the selected text available for keyboard copying. */ }
    }, [manualCopy])

    const phase = snapshot.phase || 'idle'
    const busy = busyPhases.has(phase)
    const confirming = phase === 'confirming' && Boolean(snapshot.scanConfirmation)
    const available = Boolean(session?.send) && snapshot.available !== false
    const submission = prepareDraft(draft)
    const canSubmit = available && !busy && !!draft.trim() && !submission.error
    const selected = selection
    const removedElsewhere = selected && !history.loading && !history.error && !history.items.some(item => item.id === selected.id)
    const result = selected ? selected.fullResult : snapshot.result
    const isCardModeResult = value => Boolean(value && (
      value.pipelineMode === 'multi-agent-4+1' ||
      value.reasoningProtocol === 'ep-r4' ||
      requiresDeepDeduction(value.requestId ?? value.request_id)
    ))
    const cardMode = isCardModeResult(result)
    const liveResultReqId = snapshot.result?.requestId ?? snapshot.result?.request_id ?? ''
    const liveHasFormalRankings = Boolean(snapshot.result &&
      ((snapshot.result.bullish?.length || 0) + (snapshot.result.bearish?.length || 0) > 0) &&
      !isUnresolvedResult(snapshot.result))
    const resultAutoKey = snapshot.result && isCardModeResult(snapshot.result) && liveHasFormalRankings
      ? (liveResultReqId || snapshot.result.event || '') + '|' + (snapshot.result.reportedAt || '')
      : ''
    const liveAlreadySaved = Boolean(snapshot.result && history.items.some(item => {
      const savedReqId = item.fullResult?.requestId ?? item.fullResult?.request_id ?? ''
      return liveResultReqId ? savedReqId === liveResultReqId : item.event === snapshot.result.event &&
        item.fullResult?.summary?.overall === snapshot.result.summary?.overall
    }))
    const inCardHome = Boolean(cardMode && !selected && !liveDetailOpen)
    const viewingDetailPage = Boolean(selected || (cardMode && liveDetailOpen && result))

    // F0.9: 只有正式榜单非空时才自动存入历史；空正式榜单（情景结果）仅在用户手动点击存入历史时保存。
    React.useEffect(() => {
      if (busy || phase !== 'success' || selected || !resultAutoKey || !liveHasFormalRankings) return
      if (autoSavedKey.current === resultAutoKey || liveAlreadySaved) {
        autoSavedKey.current = resultAutoKey
        return
      }
      if (!access.current || history.loading || writing.current) return
      autoSavedKey.current = resultAutoKey
      void handleWrite(
        store => store.add({ fullResult: snapshot.result }),
        '预测完成，已自动存入预测记录；点击卡片可看完整研报，也可直接输入下一条事件。',
        '预测完成，但自动保存本地记录未成功：'
      )
    }, [busy, phase, selected, resultAutoKey, liveHasFormalRankings, liveAlreadySaved, history.loading])

    const degraded = phase === 'error' && snapshot.degradedResult ? snapshot.degradedResult : null
    const unresolved = snapshot.errorKind === 'EP_REVIEW_UNRESOLVED' || Boolean(degraded)
    const synthesisFailed = degraded?.stage === 'synthesis'
    const canRerunSynthesis = phase === 'error' && Boolean(snapshot.synthesisResume) && typeof session?.rerunSynthesis === 'function'
    const notice = phase === 'error' || phase === 'canceled'
      ? explainError({ kind: phase === 'canceled' ? 'EP_CANCEL' : snapshot.errorKind, message: snapshot.error, hasPartial: Boolean(degraded), canRerun: canRerunSynthesis })
      : null
    const rerunButton = canRerunSynthesis ? button('rerun-synthesis', '只重跑主裁决', () => { void rerunSynthesis() }, { className: 'ep-primary' }) : null
    const sameSubmittedEvent = submission.text === snapshot.event
    const showSubmittedResearch = !selected && !result && (busy || (unresolved && (!draft.trim() || sameSubmittedEvent)))
    const draftCalculation = !busy && !selected && !showSubmittedResearch && !submission.error && submission.text && submission.text !== result?.event
      ? givenCalculation(React, submission.text, { draft: true, onCopy: copy }) : null
    const progress = (phase === 'running' || phase === 'queued' || phase === 'confirming') && snapshot.progress
    const status = phase === 'idle' ? null : notice ? h('div', {
      key: 'status', role: 'alert', className: 'ep-status ep-error-notice', 'data-phase': phase, 'data-error-kind': snapshot.errorKind || '',
    }, [
      h('strong', { key: 'title', className: 'ep-error-title' }, notice.title),
      notice.hint ? h('p', { key: 'hint', className: 'ep-error-hint' }, notice.hint) : null,
      notice.rerun && !degraded ? h('div', { key: 'actions', className: 'ep-error-actions' }, rerunButton) : null,
      notice.detail ? h('details', { key: 'detail', className: 'ep-error-detail' }, [
        h('summary', { key: 'summary' }, '技术详情'),
        h('code', { key: 'code' }, notice.detail),
        button('copy-error-detail', '复制技术详情', () => copy('事件预测插件错误\n错误代码：' + (snapshot.errorKind || '未知') +
          '\n请求号：' + (snapshot.requestId || '—') + '\n' + notice.detail)),
      ]) : null,
    ]) : h('p', {
      key: 'status', role: 'status', className: 'ep-status', 'data-phase': phase,
    }, [
      progress || phaseLabels[phase],
      (phase === 'running' || phase === 'queued') && !snapshot.reviewing
        ? h('span', { key: 'long-run', className: 'ep-tip' }, snapshot.multiAgent
          ? '全程通常需 1–3 分钟；每完成一路分析，下方会提前显示初步结论。'
          : '深度分析可能需要数分钟，面板会等待结果。')
        : null,
    ])

    // F0.1: 阶段 1 扫描完成后暂停，展示「题意确认」卡
    const confirmationCard = confirming ? (() => {
      const sc = snapshot.scanConfirmation
      const chainText = sc.industries?.length
        ? sc.industries.map(item => item.name || item.id).join('、')
        : '未命中本地产业链（将按通用事件核验）'
      const nodeList = Array.isArray(sc.nodeNames) ? sc.nodeNames : []
      const nodeText = nodeList.length
        ? nodeList.slice(0, 10).join('、') + (nodeList.length > 10 ? ' 等 ' + nodeList.length + ' 个环节' : '')
        : '—'
      const horizonText = (sc.horizonDays || 90) + ' 天' + (sc.horizonExplicit ? '（原文指定）' : '（默认窗口）')
      const cutoffText = sc.researchCutoff ? sc.researchCutoff : '未指定（按最新快照）'
      const hypoText = sc.isHypothetical ? '是（假设情景推演）' : '否（现实事件核验）'
      const candText = (sc.candidateCount ?? 0) + ' 家展示候选' + (sc.companyCount ? '（全链覆盖 ' + sc.companyCount + ' 个证券代码）' : '')
      const missingText = sc.missing?.length ? sc.missing.join('；') : '无'
      const regimeText = sc.macroRegime
        ? sc.macroRegime.snapshotId + '（截至 ' + sc.macroRegime.asOf + (sc.macroRegime.stale ? '，stale' : '') + '）'
        : '无可用快照'

      return h('section', {
        key: 'scan-confirmation',
        className: 'ep-confirm-card',
        'data-scan-confirmation': '',
        'aria-label': '题意确认',
      }, [
        h('div', { key: 'head', className: 'ep-confirm-head' }, [
          h('div', { key: 'title-wrap' }, [
            h('h3', { key: 'title', className: 'ep-confirm-title' }, '题意确认'),
            h('p', { key: 'sub', className: 'ep-quiet-text' }, '请核对阶段 1 扫描识别的研究范围；确认后启动五视角并行推演。'),
          ]),
          sc.isHypothetical
            ? h('span', { key: 'hypo', className: 'ep-amber-badge' }, '假设情景')
            : null,
        ]),
        h('dl', { key: 'fields', className: 'ep-confirm-grid' }, [
          h('div', { key: 'chains' }, h('dt', null, '识别的产业链'), h('dd', null, chainText)),
          h('div', { key: 'nodes' }, h('dt', null, '涉及环节'), h('dd', null, nodeText)),
          h('div', { key: 'horizon' }, h('dt', null, '研究窗口天数'), h('dd', { className: 'ep-mono' }, horizonText)),
          h('div', { key: 'cutoff' }, h('dt', null, '资料截至日'), h('dd', { className: 'ep-mono' }, cutoffText)),
          h('div', { key: 'hypo-flag' }, h('dt', null, '是否假设题'), h('dd', null, hypoText)),
          h('div', { key: 'candidates' }, h('dt', null, '候选公司数'), h('dd', null, candText)),
          h('div', { key: 'macro' }, h('dt', null, '宏观水位快照'), h('dd', null, regimeText)),
          h('div', { key: 'missing' }, h('dt', null, '未命中关键词 / 缺口'), h('dd', null, missingText)),
        ]),
        h('div', { key: 'actions', className: 'ep-confirm-actions' }, [
          button('confirm-scan', '确认并开始推演', () => session?.confirmScan?.(), {
            className: 'ep-primary',
          }),
          button('edit-original-event', '修改原文', () => {
            const previousText = snapshot.event || draft
            session?.returnToEdit?.()
            if (previousText) setDraft(previousText)
            setTimeout(() => globalThis.document?.getElementById?.('event-predict-input')?.focus?.(), 0)
          }),
          h('button', {
            key: 'skip-switch',
            type: 'button',
            role: 'switch',
            'data-action': 'confirm-card-skip-toggle',
            'aria-checked': skipConfirmation ? 'true' : 'false',
            'aria-label': '以后跳过题意确认直接开始推演',
            onClick: toggleSkipConfirmation,
          }, skipConfirmation ? '跳过确认：已开启' : '跳过确认：已关闭'),
        ]),
      ])
    })() : null

    const agentBoard = busy && snapshot.multiAgent ? (() => {
      const ma = snapshot.multiAgent
      const order = ['scan', 'industry', 'politics', 'history', 'conspiracy', 'adversarial', 'synthesizer']
      const perspectives = ['industry', 'politics', 'history', 'conspiracy', 'adversarial']
      const doneCount = perspectives.filter(id => ma.agents?.[id]?.status === 'done').length
      const inStep1 = ma.stage === 'scan' || ma.stage === 'confirming'
      const inStep2 = ma.stage === 'perspectives' || ma.stage === 'adversarial'
      const inStep3 = ma.stage === 'synthesis' || ma.stage === 'review'
      const stepState = index => {
        if (index === 1) return ma.stage === 'scan' ? 'active' : 'done'
        if (index === 2) return inStep1 ? 'pending' : inStep2 ? 'active' : 'done'
        return inStep3 ? (ma.agents?.synthesizer?.status === 'done' ? 'done' : 'active') : 'pending'
      }
      const statusText = item => {
        if (item.status === 'running') {
          if (item.id === 'scan') return '正查找新闻与公司…'
          if (item.id === 'industry') return '正推演供需与公司盈利…'
          if (item.id === 'politics') return '正研判政策与执行边界…'
          if (item.id === 'history') return '正对比历史同类案例…'
          if (item.id === 'conspiracy') return '正挖掘预期差与盲区…'
          if (item.id === 'adversarial') return '正针对主线找漏洞挑刺…'
          if (item.id === 'synthesizer') return '正汇总结算最终结论…'
        }
        return ({
          queued: item.id === 'synthesizer' ? '等五路完成后汇总' : (ma.stage === 'confirming' ? '等待确认题意' : '排队准备中'),
          blocked: '等产业链与政策出来后反驳',
          polishing: '正补充细节并核对依据…',
          retrying: '自动重连推演中…',
          review: '正在复核上榜公司…',
          done: '已完成 ✓',
          error: '未能完成',
        })[item.status] || item.status
      }
      const takeaways = ['industry', 'politics', 'history', 'conspiracy', 'adversarial']
        .map(id => ma.agents?.[id])
        .filter(item => item && item.status === 'done' && item.summary)
      return h('section', { key: 'multi-agent-board', className: 'ep-agent-board', 'data-multi-agent': '', 'aria-label': '实时分析进度与初步结论' }, [
        h('div', { key: 'head', className: 'ep-agent-head' }, [
          h('strong', { key: 'title' }, '4+1 靶向红蓝对抗'),
          h('span', { key: 'limit', className: 'ep-tip' }, '最多 ' + ma.maxConcurrency + ' 个并发队列 · 互不干扰推演'),
        ]),
        ma.userThesis ? h('p', { key: 'thesis', className: 'ep-takeaway-scan' }, '按你的判断分支推演：', ma.userThesis) : null,
        h('ol', { key: 'steps', className: 'ep-stage-steps', 'aria-label': '总体三步进展' }, [
          h('li', { key: 's1', 'data-step-state': stepState(1) }, stepState(1) === 'done' ? '✓ 1. 新闻与公司已锁定' : '1. 查新闻与产业链'),
          h('li', { key: 's2', 'data-step-state': stepState(2) }, stepState(2) === 'done' ? '✓ 2. 五路分析已集齐 (5/5)' : '2. 五路独立研判与挑刺 (' + doneCount + '/5)'),
          h('li', { key: 's3', 'data-step-state': stepState(3) }, ma.stage === 'review' ? '3. 正在复核上榜公司' : '3. 汇总定榜出报告'),
        ]),
        h('ul', { key: 'grid', className: 'ep-agent-grid' }, order.map(id => {
          const item = ma.agents?.[id]
          if (!item) return null
          return h('li', { key: id, className: 'ep-agent-card', 'data-agent-id': id, 'data-status': item.status }, [
            h('span', { key: 'name', className: 'ep-agent-name' }, item.title),
            h('span', { key: 'state', className: 'ep-agent-state' }, statusText(item)),
          ])
        })),
        ma.agents?.scan?.summary || takeaways.length ? h('div', { key: 'takeaways', className: 'ep-live-takeaways', 'data-live-takeaways': '' }, [
          h('h3', { key: 'heading', className: 'ep-takeaways-heading' }, '阶段性初步发现（一句话观点先睹为快）'),
          ma.agents?.scan?.summary
            ? h('p', { key: 'scan-summary', className: 'ep-takeaway-scan' }, '底稿概览：', ma.agents.scan.summary)
            : null,
          takeaways.length ? h('ul', { key: 'list', className: 'ep-takeaway-list' }, takeaways.map(item =>
            h('li', { key: item.id, className: 'ep-takeaway-item', 'data-takeaway-id': item.id }, [
              h('div', { key: 'meta', className: 'ep-takeaway-meta' }, [
                h('strong', { key: 'title' }, item.title),
                item.stance ? h('span', { key: 'stance', className: 'ep-takeaway-tag' }, item.stance) : null,
                item.confidenceLabel ? h('span', { key: 'conf', className: 'ep-takeaway-tag' }, item.confidenceLabel) : null,
              ]),
              h('p', { key: 'summary', className: 'ep-takeaway-text' }, item.summary),
              item.companyHints?.length
                ? h('p', { key: 'stocks', className: 'ep-takeaway-stocks' }, '涉及标的：', item.companyHints.join('、'))
                : null,
            ])
          )) : null,
        ]) : null,
      ])
    })() : null
    const cancelButton = busy ? button('cancel-prediction', '取消等待', () => session.cancel()) : null

    function resetFeedback() {
      copyGeneration.current++
      setManualCopy(null)
      setTip('')
    }

    function editDraft(text) {
      resetFeedback()
      setDraft(text)
    }

    function showRecord(id) {
      resetFeedback()
      if (id) setLiveDetailOpen(false)
      setSelection(id ? history.items.find(item => item.id === id) ?? null : null)
    }

    function buildSendOptions(extra = {}) {
      const options = { verifyPublic: true, multiAgent: true, ...extra }
      if (skipConfirmation) options.skipConfirmation = true
      return options
    }

    async function run() {
      if (!canSubmit) return
      showRecord(null)
      setLiveDetailOpen(false)
      setPremiseDraft('')
      try {
        const accepted = await session.send(submission.text, buildSendOptions())
        if (!accepted && session.getSnapshot().phase === 'idle') setTip('提交失败，请重试。')
      } catch {
        setTip('提交失败，请重试。')
      }
    }

    async function rerunSynthesis() {
      if (busy || typeof session?.rerunSynthesis !== 'function') return
      showRecord(null)
      setLiveDetailOpen(false)
      try {
        const accepted = await session.rerunSynthesis()
        if (!accepted && session.getSnapshot().phase === 'error') setTip('无法只重跑主裁决（中间结果可能已过期），请重新开始预测。')
      } catch {
        setTip('无法只重跑主裁决，请重新开始预测。')
      }
    }

    async function continueWithThesis(thesisText) {
      const cleanThesis = typeof thesisText === 'string' ? thesisText.trim() : ''
      const targetEvent = result?.event || submission.text
      if (!available || busy || !targetEvent || !cleanThesis) return
      if (targetEvent !== draft) setDraft(targetEvent)
      showRecord(null)
      setLiveDetailOpen(false)
      try {
        const accepted = await session.send(targetEvent, buildSendOptions({ userThesis: cleanThesis }))
        if (!accepted && session.getSnapshot().phase === 'idle') setTip('提交失败，请重试。')
      } catch {
        setTip('提交失败，请重试。')
      }
    }

    function clear() {
      if (busy || session?.reset?.() === false) return
      showRecord(null)
      setLiveDetailOpen(false)
      setDraft('')
      setPremiseDraft('')
      autoSavedKey.current = ''
    }

    async function commit(change) {
      const connection = access.current
      if (!connection) throw new Error('本机历史尚未连接。')
      if (writing.current) throw new Error('上一项保存仍在进行。')
      writing.current = true
      setSaving(true)
      try {
        const value = await change(connection.store)
        if (access.current === connection) await connection.refresh()
        return value
      } finally {
        writing.current = false
        if (access.current) setSaving(false)
      }
    }

    async function handleWrite(change, success, failure) {
      if (writing.current) return false
      resetFeedback()
      const generation = copyGeneration.current
      try {
        const value = await commit(change)
        if (generation === copyGeneration.current) setTip(typeof success === 'function' ? success(value) : success)
        return true
      } catch (error) {
        if (generation === copyGeneration.current) setTip(failure + (error?.message || '请检查本机存储。'))
        return false
      }
    }

    function saveHistory() {
      if (!result || isUnresolvedResult(result)) {
        setTip('未通过终稿复核的结果不能存入历史。')
        return Promise.resolve(false)
      }
      return handleWrite(store => store.add({ fullResult: result }), '已存入历史。', '这次结果未能存入本地历史。')
    }

    async function removeHistory(item) {
      const removed = await handleWrite(store => store.remove(item.id), '已删除历史记录。', '删除失败。')
      if (removed) setSelection(previous => previous?.id === item.id ? null : previous)
    }

    async function copy(value) {
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
      resetFeedback()
      const generation = copyGeneration.current
      try {
        await globalThis.navigator.clipboard.writeText(text)
        if (generation === copyGeneration.current) setTip('已复制。')
      } catch {
        if (generation !== copyGeneration.current) return
        setManualCopy({ text })
        setTip('请选择下方文本复制，或按 ⌘C / Ctrl+C。')
      }
    }

    const input = h('section', { className: 'ep-input', 'aria-label': '事件输入' }, [
      h('div', { key: 'label', className: 'ep-input-head' }, [
        h('label', { key: 'label', htmlFor: 'event-predict-input' }, '事件原文'),
        h('div', { key: 'meta', className: 'ep-input-meta' }, [
          h('span', { key: 'shortcut', className: 'ep-tip' }, '⌘/Ctrl + Enter 提交'),
          h('span', { key: 'limit', id: 'event-predict-limit', className: 'ep-tip ep-mono' }, submission.text.length + ' / 4000'),
        ]),
      ]),
      h('textarea', {
        key: 'input',
        id: 'event-predict-input',
        'aria-describedby': 'event-predict-limit',
        value: draft,
        maxLength: 4000,
        placeholder: '描述发生了什么，以及涉及的时间、地区或行业。按 Cmd/Ctrl + Enter 可直接提交。',
        onChange: e => editDraft(e.target.value),
        onKeyDown: e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmit) {
            e.preventDefault()
            void run()
          }
        },
      }),
      h('div', { key: 'examples', className: 'ep-examples' }, [
        h('span', { key: 'label', className: 'ep-tip' }, '示例'),
        ...EXAMPLES.map(example => h('button', {
          key: example.id, type: 'button', className: 'ep-example', title: example.text,
          'data-example': example.id, onClick: () => editDraft(example.text),
        }, example.label)),
      ]),
      submission.error ? h('p', { key: 'error', id: 'event-predict-input-error', className: 'ep-input-error', role: 'alert' }, submission.error) : null,
      draftCalculation,
      h('div', { key: 'actions', className: 'ep-run-row' }, [
        button('start-prediction', busy ? '预测中…' : draftCalculation ? '继续五视角研究' : '开始预测', run, {
          className: 'ep-primary', disabled: !canSubmit,
        }),
        cancelButton,
        button('clear-result', '清空重来', clear, { disabled: busy || (!draft && !result && phase === 'idle') }),
        available ? null : h('span', { key: 'availability', className: 'ep-tip' }, '会话服务不可用。'),
      ]),
      status,
      confirmationCard,
      agentBoard,
    ])

    const visibleHistory = inCardHome && liveResultReqId
      ? history.items.filter(item => (item.fullResult?.requestId ?? item.fullResult?.request_id ?? '') !== liveResultReqId)
      : history.items
    const recordList = h('section', { key: 'history', className: 'ep-history', 'data-history': '' }, [
      h('h2', { key: 'heading' }, inCardHome ? '过往预测记录' : '历史记录'),
      history.error ? h('p', { key: 'error', role: 'alert' }, history.error) : null,
      !visibleHistory.length && !history.error
        ? h('p', { key: 'empty', className: 'ep-empty' }, history.loading ? '正在读取本机历史…' : (inCardHome ? '暂无更多历史记录。' : '暂无历史记录。'))
        : null,
      ...visibleHistory.map(item => {
        const tier = item.tier || inferHistoryTier(item.fullResult, item)
        return h('article', { key: item.id, className: 'ep-history-item', 'data-history-id': item.id, 'data-record-tier': tier }, [
          h('div', { key: 'main' }, [
            h('div', { key: 'event-row', className: 'ep-history-event-row' }, [
              h('span', {
                key: 'tier',
                className: tier === 'scenario' ? 'ep-amber-badge ep-history-tier' : 'ep-evidence-tier-badge ep-history-tier',
                'data-history-tier': tier,
              }, tier === 'scenario' ? '情景推演 · scenario' : '证据定榜 · evidence'),
              h('span', { key: 'event', className: 'ep-history-event' }, item.event || '—'),
            ]),
            h('div', { key: 'info', className: 'ep-history-meta' }, [
              Number.isFinite(Date.parse(item.createdAt))
                ? h('time', { key: 'date', dateTime: item.createdAt }, '保存于 ' + new Date(item.createdAt).toLocaleString('zh-CN')) : '—',
              ' · 正向 ' + (item.bullishCount ?? '—') + ' / 负向 ' + (item.bearishCount ?? '—'),
            ]),
            item.fullResult?.researchCutoff ? h('div', { key: 'historical', className: 'ep-tip' },
              '截至日筛选 · ', h('time', { dateTime: item.fullResult.researchCutoff }, item.fullResult.researchCutoff)) : null,
            item.topBull || item.topBear ? h('div', { key: 'leaders', className: 'ep-tip' },
              '影响最强 · ▲ ' + (item.topBull || '—') + ' · ▼ ' + (item.topBear || '—')) : null,
          ]),
          h('div', { key: 'actions', className: 'ep-actions' }, [
            button('open-history', '查看详情', () => showRecord(item.id)),
            button('copy-history', '复制', () => copy(item.fullResult ?? item)),
            button('delete-history', '删除', () => removeHistory(item), { disabled: saving }),
          ]),
        ])
      }),
    ])

    const liveResultCard = inCardHome && result ? (() => {
      const bulls = (result.bullish || []).slice(0, 3)
      const bears = (result.bearish || []).slice(0, 2)
      const scenarios = !bulls.length && !bears.length && Array.isArray(result.scenarioCandidates)
        ? result.scenarioCandidates.slice(0, 4)
        : []
      const liveBanner = evaluateEvidenceBanner(result)
      const headline = extractHeadlineSentence(result.summary?.overall, 40)
      return h('section', { key: 'live-card', className: 'ep-live-card', 'data-live-result-card': '', 'aria-label': '最新事件预测卡片' }, [
        h('div', { key: 'head', className: 'ep-card-head' }, [
          h('div', { key: 'badges', className: 'ep-card-badges' }, [
            h('span', { key: 'done', className: 'ep-card-status' }, '最新预测结果'),
            liveBanner.triggered
              ? h('span', { key: 'hypothesis', className: 'ep-amber-badge ep-card-hypothesis-badge', 'data-card-evidence-banner': 'hypothesis' }, '假设情景推演')
              : null,
            h('span', { key: 'mode', className: 'ep-pipeline-badge' }, '4+1 深度研判'),
            result.summary?.horizonDays ? h('span', { key: 'win', className: 'ep-tag' }, result.summary.horizonDays + ' 天') : null,
            result.summary?.confidence ? h('span', { key: 'conf', className: 'ep-tag', title: '证据支持度' }, evidenceChip(result.summary.confidence)) : null,
          ]),
          liveAlreadySaved
            ? h('span', { key: 'saved', className: 'ep-tip' }, '已存入历史 ✓')
            : h('span', { key: 'save-hint', className: 'ep-tip' },
                saving ? '正在保存…' : (liveHasFormalRankings ? '可点击存入历史' : '正式榜为空，未自动入库（可手动存入）')),
        ]),
        h('h2', { key: 'event', className: 'ep-card-event' }, headline || result.event || '—'),
        result.summary?.overall ? h('p', { key: 'summary', className: 'ep-card-summary' }, result.summary.overall) : null,
        bulls.length || bears.length || scenarios.length ? h('div', { key: 'signals', className: 'ep-card-signals' }, [
          ...bulls.map(row => renderCompanyTag(h, row, {
            key: 'b-' + row.ticker,
            isScenario: false,
            perspectives: result.perspectives || [],
            colorScheme,
          })),
          ...bears.map(row => renderCompanyTag(h, row, {
            key: 'r-' + row.ticker,
            isScenario: false,
            perspectives: result.perspectives || [],
            colorScheme,
          })),
          ...scenarios.map(row => renderCompanyTag(h, row, {
            key: 's-' + row.ticker,
            isScenario: true,
            perspectives: result.perspectives || [],
            colorScheme,
          })),
        ]) : null,
        h('div', { key: 'actions', className: 'ep-card-actions' }, [
          button('open-live-detail', '查看完整研报 →', () => setLiveDetailOpen(true), { className: 'ep-primary' }),
          button('copy-result', '复制研报', () => copy(result)),
          liveAlreadySaved || isUnresolvedResult(result) ? null : button('save-history', '存入历史', saveHistory, { disabled: saving }),
          button('prepare-next', '收起此卡，准备下一条', clear, { disabled: busy }),
        ]),
      ])
    })() : null

    // F0.8: 正式榜单复核未通过时降级展示（保留已完成视角与情景区，列可补充材料，提供带回输入框按钮，禁存历史）
    const unresolvedDegradedView = !selected && !result && degraded ? (() => {
      const problems = Array.isArray(degraded.unresolvedProblems) && degraded.unresolvedProblems.length
        ? degraded.unresolvedProblems
        : [degraded.unresolvedReason].filter(Boolean)
      const gaps = Array.isArray(degraded.dataGaps) ? degraded.dataGaps : []
      const materials = [...new Set([...problems, ...gaps])].filter(Boolean)
      const bringBack = () => {
        const baseEvent = degraded.event || snapshot.event || draft
        const hintLine = !synthesisFailed && problems.length ? '\n【待补充材料提示】' + problems.join('；') : ''
        session?.reset?.()
        setDraft((baseEvent + hintLine).slice(0, 4000))
        setTimeout(() => globalThis.document?.getElementById?.('event-predict-input')?.focus?.(), 0)
      }
      return h('section', {
        key: 'unresolved-degraded',
        className: 'ep-unresolved-degraded',
        'data-unresolved-degraded': '',
        'aria-label': '未通过终稿复核的降级展示',
      }, [
        h('div', { key: 'banner', className: 'ep-evidence-banner', 'data-degraded-status': synthesisFailed ? 'synthesis' : 'unresolved' }, [
          h('div', { key: 'head', className: 'ep-evidence-banner-head' }, [
            h('span', { key: 'pill', className: 'ep-evidence-banner-pill' }, synthesisFailed ? '生成状态' : '复核状态'),
            h('strong', { key: 'title', className: 'ep-evidence-banner-title' }, synthesisFailed ? '总结报告未生成' : '未通过终稿复核'),
          ]),
          h('p', { key: 'desc', className: 'ep-evidence-banner-desc' }, synthesisFailed
            ? '五路分析已完成，结果保留如下；最后一步（汇总成研报）没有通过校验。' +
              (canRerunSynthesis ? '可以只重跑这一步，不用重新检索和分析。' : '中间结果已失效，需要重新开始预测。') + '本结果不能存入历史。'
            : '正式榜单中的公司级敞口或恢复期推论未能通过终稿复核。以下保留已完成的视角分析与情景推演初稿供参考；本结果不能存入历史。'),
          synthesisFailed ? h('div', { key: 'actions', className: 'ep-error-actions' }, [
            rerunButton,
            button('bring-back-to-input', '带回输入框', bringBack),
          ]) : null,
        ]),
        synthesisFailed ? null : h('section', { key: 'materials', className: 'ep-supplemental-materials', 'data-supplemental-materials': '' }, [
          h('div', { key: 'head', className: 'ep-supplemental-head' }, [
            h('h3', { key: 'title' }, '可补充的材料'),
            button('bring-back-to-input', '带回输入框', bringBack, { className: 'ep-primary' }),
          ]),
          materials.length
            ? h('ul', { key: 'list' }, materials.map((item, idx) => h('li', { key: idx }, item)))
            : h('p', { key: 'empty', className: 'ep-quiet-text' }, '请补充具体公司敞口披露或缩窄事件范围后重试。'),
        ]),
        renderScenarioSection(h, degraded.scenarioCandidates ?? [], {
          perspectives: degraded.perspectives || [],
          colorScheme,
        }),
        Array.isArray(degraded.perspectives) && degraded.perspectives.length
          ? h('section', { key: 'lenses', className: 'ep-degraded-perspectives', 'aria-label': '已完成的独立视角' }, [
              h('h3', { key: 'title' }, '已完成的视角推演（', degraded.perspectives.length, ' 路）'),
              ...degraded.perspectives.map(lens => {
                const arg = readPerspectiveReasoning(lens?.reasoning)
                return h('details', { key: lens.id, className: 'ep-perspective', 'data-perspective-id': lens.id, open: true }, [
                  h('summary', { key: 'sum' }, [
                    h('span', { key: 't' }, lens.title || PERSPECTIVE_TITLES[lens.id]),
                    arg ? h('span', { key: 'm', className: 'ep-lens-mode', 'data-mode': arg.supportMode }, reasoningModes[arg.supportMode]) : null,
                  ]),
                  h('div', { key: 'body', className: 'ep-perspective-body' }, [
                    h('p', { key: 'nar', className: 'ep-lens-narrative' }, lens.narrative || '—'),
                  ]),
                ])
              }),
            ])
          : null,
      ])
    })() : null

    return h('div', { 'data-event-predict-panel': '', 'data-color-scheme': colorScheme }, [
      h('style', { key: 'styles' }, PANEL_CSS + INDUSTRY_MAP_CSS),
      h('div', { key: 'page', className: 'ep-page' }, [
        h('header', { key: 'header', className: 'ep-mast' }, [
          h('div', { key: 'brand', className: 'ep-brand' }, h(PanelIcon, { size: 32, active: true }), h('h1', null, PANEL_TITLE)),
          h('div', { key: 'mast-controls', className: 'ep-mast-controls' }, [
            h('button', {
              key: 'color-toggle',
              type: 'button',
              className: 'ep-setting-btn',
              'data-action': 'toggle-color-scheme',
              'aria-pressed': colorScheme === 'green-up' ? 'true' : 'false',
              'aria-label': '切换涨跌配色方案（当前：' + (colorScheme === 'green-up' ? '绿涨红跌' : '红涨绿跌') + '）',
              onClick: toggleColorScheme,
            }, colorScheme === 'green-up' ? '绿涨红跌' : '红涨绿跌'),
            h('button', {
              key: 'skip-confirm-toggle',
              type: 'button',
              role: 'switch',
              className: 'ep-setting-btn',
              'data-action': 'toggle-skip-confirmation',
              'aria-checked': skipConfirmation ? 'true' : 'false',
              'aria-label': '跳过题意确认开关',
              onClick: toggleSkipConfirmation,
            }, skipConfirmation ? '跳过确认：开' : '跳过确认：关'),
            selected
              ? button('back-live', '← 返回首页', () => showRecord(null))
              : liveDetailOpen && result
                ? button('close-live-detail', '← 返回首页（继续预测下一条）', () => setLiveDetailOpen(false))
                : null,
          ]),
        ]),
        viewingDetailPage
          ? busy && h('div', { key: 'ongoing', className: 'ep-actions', 'aria-label': '当前预测进度' }, status, cancelButton, confirmationCard, agentBoard)
          : result && !busy && !inCardHome
            ? h('details', { key: 'edit-input', className: 'ep-edit-input' }, h('summary', null, '修改事件或重新推演'), input)
            : h('div', { key: 'input' }, input),
        showSubmittedResearch ? givenCalculation(React, snapshot.event) : null,
        showSubmittedResearch && snapshot.publicResearch
          ? h(PublicResearchView, { key: 'sources-' + snapshot.requestId, research: snapshot.publicResearch }) : null,
        showSubmittedResearch && snapshot.governanceDisclosures?.length
          ? h(GovernanceDisclosures, { key: 'disclosures-' + snapshot.requestId, rows: snapshot.governanceDisclosures, event: snapshot.event, cutoff: snapshot.researchCutoff }) : null,
        showSubmittedResearch && snapshot.industryMap
          ? h(IndustryMap, { key: snapshot.requestId, graph: snapshot.industryMap }) : null,
        unresolvedDegradedView,
        liveResultCard,
        !inCardHome && (selected || result) ? h('section', {
          key: selected ? selected.id : 'live', 'aria-label': selected ? '历史详情' : '本次预测结果',
        }, [
          h('div', { key: 'head', className: 'ep-result-head' }, [
            h('h2', { key: 'title', ref: detailHeading, tabIndex: -1 }, selected ? '历史详情' : '本次预测结果'),
            selected || liveAlreadySaved || isUnresolvedResult(result) ? null : button('save-history', '手动存入历史', saveHistory, { disabled: saving }),
          ]),
          removedElsewhere ? h('p', { key: 'removed', role: 'status', className: 'ep-tip' }, '这份历史已在其他窗口移除。可查看原报告并复制尚未保存的文字。') : null,
          result ? h(ResultView, {
            key: 'result',
            result,
            colorScheme,
            onCopy: copy,
            premiseDraft,
            onPremiseDraftChange: setPremiseDraft,
            onContinueWithThesis: available ? continueWithThesis : undefined,
            busy,
          })
            : h('div', { key: 'summary-only', className: 'ep-summary' }, [
              h('h3', { key: 'event' }, selected.event || '—'),
              h('p', { key: 'overall' }, selected.overall || '—'),
              h('p', { key: 'missing', className: 'ep-tip' }, '此记录仅有摘要。'),
            ]),
        ]) : null,
        viewingDetailPage ? null : recordList,
        tip ? h('aside', { key: 'feedback', className: 'ep-feedback' }, [
          h('span', { key: 'tip', role: 'status' }, tip),
          manualCopy ? h('textarea', {
            key: 'copy-text', ref: copyArea, value: manualCopy.text, readOnly: true,
            'aria-label': '待复制文本', onFocus: e => e.target.select(),
          }) : null,
          button('dismiss-feedback', '关闭提示', resetFeedback),
        ]) : null,
      ]),
    ])
  }

  return { PanelIcon, EventPredictPanel }
}
