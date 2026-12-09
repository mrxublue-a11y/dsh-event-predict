// 多智能体（1+4+1+1 靶向红蓝对抗）前端编排器：
// 1) 阶段1：主会话执行一次统一扫描与证据冻结（scan_only:true），默认暂停展示「题意确认」卡；
// 2) 阶段2：最多 3 并发队列执行 4 个独立视角（industry、politics、history、conspiracy）；
//    当 industry 与 politics 双双落定后，解锁反方 Agent（adversarial）进行红蓝靶向证伪；
// 3) 阶段3：回到已冻结扫描的主会话，综合 5 份独立视角报告开展交叉裁决；若正式榜单非空则进入上榜公司复核定稿。
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, RESULT_TOOL, SCAN_TOOL } from '../../shared/contract.js'
import { explicitResearchHorizonDays } from '../../shared/horizon.js'
import { requiresDeepDeduction, requiresLogicReview } from '../../shared/logic-review.js'
import { readMacroRegime } from '../../shared/regime-rules.js'
import {
  MULTI_AGENT_LAUNCH_ORDER,
  MULTI_AGENT_MAX_CONCURRENCY,
  MULTI_AGENT_PIPELINE_MODE,
  PERSPECTIVE_TOOL,
  buildAdversarialRedTeamInput,
  buildPerspectiveWorkerPrompt,
  buildScanStagePrompt,
  buildSynthesisStagePrompt,
  readPerspectiveReceiptMeta,
} from '../../shared/multi-agent.js'
import { readGovernanceDisclosures } from './governance-disclosures.js'
import { readIndustryMap } from '../../shared/industry-map.js'
import { readPublicResearch } from './public-research.js'

const STAGE_DEPS = {
  industry: [],
  politics: [],
  history: [],
  conspiracy: [],
  adversarial: ['industry', 'politics'],
}

const PLAIN_AGENT_TITLES = {
  scan: '资料与公司检索',
  industry: '产业链与盈利分析',
  politics: '政策与监管走向',
  history: '历史同类事件对比',
  conspiracy: '非主流与预期差',
  adversarial: '反方挑刺（红蓝对抗）',
  synthesizer: '主裁决总报告',
}

const STANCE_LABELS = {
  documented: '有原文依据',
  conditional: '推演分析',
  insufficient: '资料偏少',
}

const CONFIDENCE_LABELS = {
  high: '证据高',
  medium: '证据中',
  low: '证据低',
}

const DIR_LABELS = {
  bull: '偏利好',
  bear: '偏承压',
  undetermined: '待定',
}

export function formatBoardCompanyLabel(ticker, companyNames) {
  const raw = typeof ticker === 'string' ? ticker.trim() : ''
  if (!raw) return ''
  const upper = raw.toUpperCase()
  const code = raw.replace(/\.(?:SH|SZ|BJ|HK|TW|KS)$/iu, '')
  const name = companyNames instanceof Map
    ? companyNames.get(upper)
    : (companyNames && typeof companyNames === 'object' ? companyNames[upper] : '')
  const cleanName = typeof name === 'string' ? name.trim() : ''
  return cleanName && cleanName.toUpperCase() !== code.toUpperCase() ? cleanName + ' ' + code : code
}

export function isHypotheticalScenario(eventText, publicResearch) {
  if (typeof eventText === 'string' &&
      /假设|假定|假如|如果|倘若|纯情景|(?:^|[\s，。：；])若|\b(?:suppose|hypothetical|assuming|what if)\b/iu.test(eventText)) {
    return true
  }
  if (publicResearch && (!Array.isArray(publicResearch.documents) || publicResearch.documents.length === 0)) {
    return true
  }
  return false
}

function clipText(value, max = 58) {
  if (typeof value !== 'string') return ''
  const normalized = value.trim().replace(/\s+/gu, ' ')
  const chars = [...normalized]
  if (chars.length <= max) return normalized
  const slice = chars.slice(0, max).join('')
  const breakAt = Math.max(slice.lastIndexOf('；'), slice.lastIndexOf('，'), slice.lastIndexOf('、'))
  if (breakAt >= Math.floor(max * 0.55)) return slice.slice(0, breakAt)
  return chars.slice(0, max - 1).join('') + '…'
}

function formatOneSentenceTakeaway(raw) {
  if (typeof raw !== 'string') return ''
  let text = raw.trim().replace(/\s+/gu, ' ')
  const embedded = /^【(?:[^】]{0,18}?)[：:]\s*([^】]{10,120})】/u.exec(text)
  if (embedded && !/^(?:第一层|第二层|第三层|第四层|底层博弈判断|核心观点|核心判断)$/u.test(embedded[1].trim())) {
    text = embedded[1].trim()
  } else {
    text = text
      .replace(/^【[^】]{1,28}】\s*/gu, '')
      .replace(/^[（(]?[一二三四五六七八九十1-9][）)、.．]?\s*/u, '')
      .replace(/^(?:第[一二三四五]层|底层博弈(?:判断)?|核心(?:结论|观点|判断)|本视角的?(?:独特|独有)?判断|一线结论|预期差(?:假说)?|盲区假说)[：:]\s*/u, '')
  }
  const sentence = text.split(/[。！？\n]/u).find(part => part.trim()) || text
  return clipText(sentence, 58)
}

function summarizePerspectiveTakeaway(receipt, id, companyNames) {
  const p = receipt?.perspective
  if (!p) return {}
  const headline = receipt.highlights?.headline
  const rawLead = headline ||
    (id === 'conspiracy' && receipt.lowConfidenceHypotheses?.[0]?.assumption) ||
    receipt.highlights?.keyClaims?.[0] ||
    p.narrative
  const summary = formatOneSentenceTakeaway(rawLead) || clipText(p.narrative, 58)
  const companyHints = (p.companyImpacts ?? []).slice(0, 3).map(row => {
    const shortDir = DIR_LABELS[row.shortTerm?.direction] || ''
    const longDir = DIR_LABELS[row.longTerm?.direction] || ''
    const span = shortDir && longDir
      ? (shortDir === longDir ? '短长期均' + shortDir : '短' + shortDir + '/长' + longDir)
      : (shortDir || longDir || '待定')
    return formatBoardCompanyLabel(row.ticker, companyNames) + '（' + span + '）'
  })
  return {
    summary,
    stance: STANCE_LABELS[p.reasoning?.supportMode] || '',
    confidenceLabel: CONFIDENCE_LABELS[p.confidence] || '',
    companyHints,
  }
}

function humanizeTurnError(reason) {
  if (typeof reason !== 'string' || !reason.trim()) return ''
  // Keep the raw validator text: the panel shows a plain-language summary and
  // folds this text into 技术详情 so it can be copied into a bug report.
  return reason.trim()
}

function initialSnapshotState(maxConcurrency, userThesis = '') {
  const agents = {
    scan: { id: 'scan', title: PLAIN_AGENT_TITLES.scan, status: 'queued' },
  }
  for (const id of PERSPECTIVE_IDS) {
    agents[id] = {
      id,
      title: PLAIN_AGENT_TITLES[id],
      status: STAGE_DEPS[id].length ? 'blocked' : 'queued',
      deps: STAGE_DEPS[id],
    }
  }
  agents.synthesizer = { id: 'synthesizer', title: PLAIN_AGENT_TITLES.synthesizer, status: 'queued' }
  return {
    mode: MULTI_AGENT_PIPELINE_MODE,
    stage: 'scan',
    maxConcurrency,
    ...(userThesis ? { userThesis } : {}),
    agents,
  }
}

function cloneMultiAgent(state) {
  return {
    mode: state.mode,
    stage: state.stage,
    maxConcurrency: state.maxConcurrency,
    ...(state.userThesis ? { userThesis: state.userThesis } : {}),
    agents: Object.fromEntries(Object.entries(state.agents).map(([key, item]) => [
      key,
      { ...item, ...(item.companyHints && { companyHints: [...item.companyHints] }) },
    ])),
  }
}

function buildCompanyNameMap(meta, industryMap) {
  const map = new Map()
  if (meta?.companyNames && typeof meta.companyNames === 'object') {
    for (const [ticker, name] of Object.entries(meta.companyNames)) {
      if (typeof ticker === 'string' && typeof name === 'string' && name.trim()) {
        map.set(ticker.toUpperCase(), name.trim())
      }
    }
  }
  for (const chain of industryMap?.industries ?? []) {
    for (const node of chain.nodes ?? []) {
      for (const company of node.companies ?? []) {
        if (typeof company?.ticker === 'string' && typeof company?.name === 'string' && company.name.trim()) {
          map.set(company.ticker.toUpperCase(), company.name.trim())
        }
      }
    }
  }
  return map
}

export async function runMultiAgentPrediction({
  text,
  cutoff,
  requestId,
  boundRequest,
  userThesis = '',
  resume = null,
  skipConfirmation = false,
  maxConcurrency = MULTI_AGENT_MAX_CONCURRENCY,
  signal,
  createAndRetainTurn,
  scanProgress,
  toolReason,
  finalizeResultReceipt,
  onAwaitConfirmation,
  onAccept,
  onUpdate,
  onRenew,
  onStage3Ready,
  finish,
  fail,
}) {
  const thesis = typeof userThesis === 'string' ? userThesis.trim().slice(0, 1200) : ''
  const isDeep = requiresDeepDeduction(requestId)
  const needsReview = requiresLogicReview(requestId)
  const supportsReview = isDeep || needsReview
  const expectedProtocol = isDeep ? 'ep-r4' : 'ep-r3'
  const limit = Math.max(1, Math.min(5, Number.isSafeInteger(maxConcurrency) ? maxConcurrency : MULTI_AGENT_MAX_CONCURRENCY))
  const ma = initialSnapshotState(limit, thesis)
  const coordinatorSessionId = 'session-event-predict-' + requestId
  let scanState = null
  let latestContext = { lastFailure: '', stageLabel: '第 1 步 检索新闻与产业链' }

  const publish = (extra = {}) => {
    const completed = MULTI_AGENT_LAUNCH_ORDER.filter(id => ma.agents[id].status === 'done').length
    const polishingNames = MULTI_AGENT_LAUNCH_ORDER
      .filter(id => ma.agents[id].status === 'polishing')
      .map(id => PLAIN_AGENT_TITLES[id])
    const runningNames = MULTI_AGENT_LAUNCH_ORDER
      .filter(id => ['running', 'retrying'].includes(ma.agents[id].status))
      .map(id => PLAIN_AGENT_TITLES[id])
    let progress = extra.progress
    if (progress === undefined) {
      if (ma.stage === 'scan') {
        if (ma.agents.scan.status === 'polishing') {
          progress = '第 1 步（共 3 步）：正在重新确认关键词，联网核对公开新闻与关联公司…'
        } else {
          progress = boundRequest
            ? '第 1 步（共 3 步）：正在检索最新公开新闻，并查找受影响的产业链与上市公司…'
            : '第 1 步（共 3 步）：正在梳理事件涉及的产业链与重点上市公司…'
        }
      } else if (ma.stage === 'confirming') {
        progress = '阶段 1 扫描已完成，请确认题意后开始五视角推演。'
      } else if (ma.stage === 'perspectives' || ma.stage === 'adversarial') {
        if (polishingNames.length) {
          progress = '第 2 步（共 3 步）：「' + polishingNames[0] + '」正在细化论证细节与核对依据（已完成 ' + completed + '/5 位专家，其余专家同步推进中）…'
        } else if (ma.stage === 'adversarial') {
          progress = '第 2 步（共 3 步）：产业链与政策主线观点已出，反方正针对漏洞进行红蓝对抗测试（已完成 ' + completed + '/5）…'
        } else {
          progress = '第 2 步（共 3 步）：新闻与公司底稿已备齐，' +
            (runningNames.length ? runningNames.join('、') + '独立分析中' : '准备分路分析') +
            '（已完成 ' + completed + '/5；产业与政策观点出炉后将自动发起反方挑刺）…'
        }
      } else if (ma.stage === 'synthesis') {
        progress = ma.agents.synthesizer.status === 'polishing'
          ? '第 3 步（共 3 步）：正在校准核心前提审查、候选分级与结构化假设细节…'
          : isDeep
            ? '第 3 步（共 3 步）：5 位独立分析师已全部交卷，总策略师正在审查前提与整理榜单分级…'
            : '第 3 步（共 3 步）：5 位独立分析师已全部交卷，正在综合正反观点生成研报…'
      } else if (ma.stage === 'review') {
        progress = isDeep ? '草稿已收到，正在复核上榜公司。' : '草稿已收到，正在复核核心推论。'
      }
    }
    onUpdate({
      phase: extra.phase ?? (ma.stage === 'confirming' ? 'confirming' : 'running'),
      reviewing: ma.stage === 'review',
      progress,
      multiAgent: cloneMultiAgent(ma),
      ...(extra.patch ?? {}),
    })
  }

  const resultsById = new Map()
  let scanFinishedAt = Date.now()
  // Resume: stages 1–2 already finished in this coordinator session; rerun only stage 3.
  const resumed = Boolean(resume && resume.requestId === requestId && resume.event === text && resume.scanState &&
    resume.results && PERSPECTIVE_IDS.every(id => resume.results[id]?.perspective))
  if (resumed) {
    scanState = resume.scanState
    scanFinishedAt = resume.scanFinishedAt ?? scanFinishedAt
    for (const id of PERSPECTIVE_IDS) resultsById.set(id, resume.results[id])
    for (const [key, item] of Object.entries(resume.multiAgent?.agents ?? {})) {
      if (ma.agents[key]) ma.agents[key] = { ...ma.agents[key], ...item, ...(item.companyHints && { companyHints: [...item.companyHints] }) }
    }
    ma.agents.scan.status = 'done'
    for (const id of PERSPECTIVE_IDS) ma.agents[id].status = 'done'
    ma.agents.synthesizer = { ...ma.agents.synthesizer, status: 'queued' }
    onAccept()
    onUpdate({
      industryMap: scanState.verifiedMap,
      governanceDisclosures: scanState.scannedDisclosures,
      publicResearch: scanState.scannedResearch,
      macroRegime: scanState.macroRegime,
      scanConfirmation: scanState.scanConfirmation,
    })
  }

  if (!resumed) {
  // Stage 0: Unified Scan on Coordinator Session
  ma.agents.scan.status = 'running'
  latestContext = { lastFailure: '', stageLabel: '阶段1 统一扫描' }
  publish({ phase: 'creating' })

  scanState = await createAndRetainTurn({
    sessionId: coordinatorSessionId,
    create: true,
    promptText: buildScanStagePrompt(text, requestId, thesis),
    signal,
    onPhase: phase => {
      if (!signal.aborted) publish({ phase })
    },
    onAccepted: () => {
      onAccept()
      publish({ phase: 'queued' })
    },
    onActivity: () => { onRenew(latestContext) },
    parseArgs: (name, raw) => {
      if (name !== SCAN_TOOL) return null
      if (typeof raw !== 'string') return raw
      try { return JSON.parse(raw) } catch { return null }
    },
    acceptCall: (name, args) => name === SCAN_TOOL &&
      typeof args?.event === 'string' && args.event.trim() === text && args.request_id === requestId,
    onCallStart: () => {
      onAccept()
      publish({ phase: 'running' })
    },
    onSettleCall: ({ isError, error, content, meta, callInfo }) => {
      if (isError || error) {
        const reason = toolReason(error, content)
        if (!reason) return { errorCode: 'EP_TOOL', errorMessage: '第 1 步检索新闻与产业链失败，请稍后重试。' }
        latestContext.lastFailure = '检索未完成：' + reason
        ma.agents.scan.status = 'polishing'
        publish()
        return null
      }
      const summary = scanProgress(meta, requestId)
      if (cutoff && (!summary || meta?.researchCutoff !== cutoff)) {
        return {
          errorCode: 'EP_CUTOFF',
          errorMessage: '扫描未确认本次资料截至日 ' + cutoff + '，已停止分析。',
        }
      }
      if (!cutoff && meta?.researchCutoff != null) {
        return { errorCode: 'EP_OUTPUT', errorMessage: '扫描回执的资料日期与本次研究不一致。' }
      }
      if (!summary) {
        return { errorCode: 'EP_OUTPUT', errorMessage: '阶段1未返回与当前请求一致的扫描统计。' }
      }
      const publicResearch = readPublicResearch(meta.publicResearch, text, meta.researchCutoff, requestId)
      if (boundRequest && !publicResearch) {
        return {
          errorCode: 'EP_OUTPUT',
          errorMessage: '后台未返回本次事件核验记录。请完整退出并重新打开 DeepSeek Harness，再提交研究。',
        }
      }
      const industryMap = readIndustryMap(meta.industryMap, { requestId, event: text, researchCutoff: cutoff })
      const governanceDisclosures = readGovernanceDisclosures(meta.governanceDisclosures, text, meta.researchCutoff, !!boundRequest)
      const macroRegime = meta.macroRegime === null ? null : readMacroRegime(meta.macroRegime)
      const companyNames = buildCompanyNameMap(meta, industryMap)
      const industries = Array.isArray(meta.industries) && meta.industries.length
        ? meta.industries
        : (industryMap?.industries?.map(c => ({ id: c.id, name: c.name, matchType: c.matchType ?? 'direct', matchedKeywords: c.matchedKeywords ?? [] })) ?? [])
      const nodeNames = Array.isArray(meta.nodeNames) && meta.nodeNames.length
        ? meta.nodeNames
        : (industryMap?.industries?.flatMap(c => (c.nodes ?? []).map(n => n.name)).filter(Boolean) ?? [])
      const missing = Array.isArray(meta.missing) ? meta.missing : (industryMap?.missing ?? [])
      const explicitHorizon = explicitResearchHorizonDays(text)
      const scanConfirmation = {
        requestId,
        event: text,
        industries,
        nodeNames,
        horizonDays: explicitHorizon ?? 90,
        horizonExplicit: explicitHorizon !== null,
        researchCutoff: cutoff ?? null,
        isHypothetical: isHypotheticalScenario(text, publicResearch),
        candidateCount: Number.isSafeInteger(meta.candidateCount) ? meta.candidateCount : (industryMap?.totals?.candidates ?? 0),
        companyCount: Number.isSafeInteger(meta.companyCount) ? meta.companyCount : (meta.totals?.companies ?? 0),
        missing,
        macroRegime,
      }
      const contentText = Array.isArray(content) ? content.find(part => part?.type === 'text' && typeof part.text === 'string')?.text : ''
      const scanDigest = (contentText && contentText.trim()) || (typeof meta.scanBrief === 'string' ? meta.scanBrief.trim() : '') || summary
      return {
        done: {
          scanSummary: summary,
          verifiedMap: industryMap,
          scannedDisclosures: governanceDisclosures,
          scannedResearch: publicResearch,
          macroRegime,
          industries,
          companyNames,
          scanConfirmation,
          scanDigest,
          scanTurn: callInfo?.turn ?? null,
        },
      }
    },
    onTurnEndBeforeDone: (reason) => ({
      errorCode: 'EP_TOOL',
      errorMessage: '第 1 步检索公开资料与产业链提前结束，未拿到有效底稿。' + humanizeTurnError(latestContext.lastFailure || reason || ''),
    }),
  })
  if (signal.aborted) return

  ma.agents.scan.status = 'done'
  scanFinishedAt = Date.now()
  const docCount = scanState.scannedResearch?.documents?.length ?? 0
  ma.agents.scan.summary = scanState.scanSummary + (docCount > 0 ? ' 已核对 ' + docCount + ' 篇公开报道。' : '')
  onUpdate({
    industryMap: scanState.verifiedMap,
    governanceDisclosures: scanState.scannedDisclosures,
    publicResearch: scanState.scannedResearch,
    macroRegime: scanState.macroRegime,
    scanConfirmation: scanState.scanConfirmation,
  })

  // Optional pause for Intent Confirmation Card before launching Stage 2
  if (!skipConfirmation && typeof onAwaitConfirmation === 'function') {
    ma.stage = 'confirming'
    publish({ phase: 'confirming', patch: { awaitingConfirmation: true, scanConfirmation: scanState.scanConfirmation } })
    await onAwaitConfirmation(scanState.scanConfirmation)
    if (signal.aborted) return
  }

  ma.stage = 'perspectives'
  publish({ phase: 'running', patch: { awaitingConfirmation: false } })

  // Stage 1 + 2: 4+1 Targeted Red-Blue Adversarial Execution with Bounded Queue (<= limit)
  const workerController = new AbortController()
  const onParentAbort = () => workerController.abort()
  signal.addEventListener('abort', onParentAbort, { once: true })

  resultsById.clear()
  const runWorkerAttempt = async (perspectiveId, attempt, redTeamTargets) => {
    const suffix = attempt > 1 ? '-try' + attempt : ''
    const workerSessionId = coordinatorSessionId + '-lens-' + perspectiveId + suffix
    const promptText = buildPerspectiveWorkerPrompt({
      event: text,
      requestId,
      perspectiveId,
      scanDigest: scanState.scanDigest,
      macroRegime: scanState.macroRegime,
      industries: scanState.industries,
      redTeamTargets,
      userThesis: thesis,
    })
    return createAndRetainTurn({
      sessionId: workerSessionId,
      create: true,
      promptText,
      signal: workerController.signal,
      onActivity: () => { onRenew(latestContext) },
      parseArgs: (name, raw) => {
        if (name !== PERSPECTIVE_TOOL) return null
        if (typeof raw !== 'string') return raw
        try { return JSON.parse(raw) } catch { return null }
      },
      acceptCall: (name, args) => {
        if (name !== PERSPECTIVE_TOOL) return false
        const p = args?.perspective
        return p?.request_id === requestId && p?.id === perspectiveId &&
          typeof p?.event === 'string' && p.event.trim() === text
      },
      onCallStart: () => { onRenew(latestContext) },
      onSettleCall: ({ isError, error, content, meta }) => {
        if (isError || error) {
          const reason = toolReason(error, content)
          if (!reason) {
            return {
              errorCode: 'EP_TOOL',
              errorMessage: '【' + PERSPECTIVE_TITLES[perspectiveId] + '】执行失败，宿主未返回原因。',
            }
          }
          if (/not found|unknown tool|未注册|不存在/iu.test(reason)) {
            return {
              errorCode: 'EP_TOOL',
              errorMessage: '宿主尚未加载多视角独立推演工具 event_predict_perspective。请完整退出并重新打开 DeepSeek Harness 后重试。',
              fatalNoRetry: true,
            }
          }
          latestContext.lastFailure = '【' + PERSPECTIVE_TITLES[perspectiveId] + '】未通过校验：' + reason
          ma.agents[perspectiveId].status = 'polishing'
          publish()
          return null
        }
        const parsed = readPerspectiveReceiptMeta(meta, requestId, perspectiveId)
        if (!parsed) {
          return {
            errorCode: 'EP_OUTPUT',
            errorMessage: '【' + PLAIN_AGENT_TITLES[perspectiveId] + '】返回的结论格式不完整，请重试。',
          }
        }
        return { done: parsed }
      },
      onTurnEndBeforeDone: (reason) => ({
        errorCode: 'EP_TOOL',
        errorMessage: '【' + PLAIN_AGENT_TITLES[perspectiveId] + '】未能按要求完成提交。' + humanizeTurnError(latestContext.lastFailure || reason || ''),
      }),
    })
  }

  try {
    await new Promise((resolve, reject) => {
      let inFlight = 0
      let settledError = null
      const status = new Map(MULTI_AGENT_LAUNCH_ORDER.map(id => [id, 'pending']))

      const launch = (perspectiveId) => {
        status.set(perspectiveId, 'running')
        ma.agents[perspectiveId].status = 'running'
        if (perspectiveId === 'adversarial') ma.stage = 'adversarial'
        latestContext = {
          lastFailure: '',
          stageLabel: '阶段2 ' + PERSPECTIVE_TITLES[perspectiveId],
        }
        inFlight++
        publish()

        const redTeamTargets = perspectiveId === 'adversarial'
          ? buildAdversarialRedTeamInput(resultsById.get('industry'), resultsById.get('politics'))
          : ''

        ;(async () => {
          let finalError = null
          for (let attempt = 1; attempt <= 2; attempt++) {
            if (workerController.signal.aborted) return
            if (attempt > 1) {
              ma.agents[perspectiveId].status = 'retrying'
              publish()
            }
            try {
              const receipt = await runWorkerAttempt(perspectiveId, attempt, redTeamTargets)
              resultsById.set(perspectiveId, receipt)
              status.set(perspectiveId, 'done')
              Object.assign(ma.agents[perspectiveId], { status: 'done' }, summarizePerspectiveTakeaway(receipt, perspectiveId, scanState.companyNames))
              finalError = null
              break
            } catch (err) {
              finalError = err
              if (err?.fatalNoRetry || workerController.signal.aborted) break
            }
          }
          if (finalError) throw finalError
        })().then(() => {
          inFlight--
          if (settledError || workerController.signal.aborted) return
          pump()
          if (resultsById.size === MULTI_AGENT_LAUNCH_ORDER.length) resolve()
          else publish()
        }, (err) => {
          inFlight--
          if (settledError) return
          settledError = err
          ma.agents[perspectiveId].status = 'error'
          workerController.abort()
          reject(err)
        })
      }

      const pump = () => {
        if (settledError || workerController.signal.aborted) return
        while (inFlight < limit) {
          const nextId = MULTI_AGENT_LAUNCH_ORDER.find(id =>
            status.get(id) === 'pending' && STAGE_DEPS[id].every(dep => resultsById.has(dep)))
          if (!nextId) break
          launch(nextId)
        }
      }
      pump()
    })
  } finally {
    signal.removeEventListener('abort', onParentAbort)
  }

  if (signal.aborted) return

  }

  // Stage 3: Synthesizer + Two-Phase LogicReview on Coordinator Session
  const perspectivesById = Object.fromEntries(PERSPECTIVE_IDS.map(id => [id, resultsById.get(id).perspective]))
  const lowConfidenceHypotheses = resultsById.get('conspiracy')?.lowConfidenceHypotheses ?? []
  const highlightsById = Object.fromEntries(
    PERSPECTIVE_IDS.map(id => [id, resultsById.get(id)?.highlights]).filter(([, value]) => Boolean(value))
  )

  ma.stage = 'synthesis'
  ma.agents.synthesizer.status = 'running'
  latestContext = { lastFailure: resumed ? (resume.lastFailure || '') : '', stageLabel: '阶段3 主裁决合成' }

  let reviewTicket = resumed ? (resume.reviewTicket ?? null) : null
  let reviewTicketAt = resumed ? (resume.reviewTicketAt ?? null) : null
  let lastStage3IgnoreTurn = resumed ? (resume.lastStage3IgnoreTurn ?? scanState.scanTurn) : scanState.scanTurn
  if (reviewTicket) {
    ma.stage = 'review'
    ma.agents.synthesizer.status = 'review'
  }
  publish()

  // If stage 3 fails (validation, timeout, lost turn), the panel keeps the five
  // frozen lenses and can rerun stage 3 alone while the host snapshot is alive.
  const buildSynthesisDegraded = () => ({
    degraded: true,
    unsaveable: true,
    stage: 'synthesis',
    requestId,
    event: text,
    researchCutoff: cutoff ?? null,
    perspectives: PERSPECTIVE_IDS.map(id => perspectivesById[id]).filter(Boolean),
    scenarioCandidates: [],
    lowConfidence: lowConfidenceHypotheses,
    dataGaps: [],
    macroRegime: scanState.macroRegime ?? null,
    industryMap: scanState.verifiedMap ?? null,
    publicResearch: scanState.scannedResearch ?? null,
    governanceDisclosures: scanState.scannedDisclosures ?? [],
    unresolvedReason: '五路分析已完成，但主裁决（总结报告）没有通过校验。',
    unresolvedProblems: [String(latestContext.lastFailure || '').slice(0, 380)].filter(Boolean),
  })
  const buildSynthesisResume = () => ({
    requestId,
    event: text,
    thesis,
    scanState,
    scanFinishedAt,
    results: Object.fromEntries(PERSPECTIVE_IDS.map(id => [id, resultsById.get(id)])),
    reviewTicket,
    reviewTicketAt,
    lastStage3IgnoreTurn,
    lastFailure: latestContext.lastFailure,
    multiAgent: cloneMultiAgent(ma),
    // Host frozen scan lives 120 min from the scan; a review ticket lives 30 min from issue.
    expiresAt: Math.min(scanFinishedAt + 115 * 60000, reviewTicketAt ? reviewTicketAt + 28 * 60000 : Infinity),
  })
  onStage3Ready?.(() => ({ degraded: buildSynthesisDegraded(), resume: buildSynthesisResume() }))
  let finalReport = null
  let pendingDegradedResult = null

  for (let synthAttempt = 1; synthAttempt <= 3; synthAttempt++) {
    if (signal.aborted) return
    if (synthAttempt > 1) {
      ma.stage = reviewTicket ? 'review' : 'synthesis'
      ma.agents.synthesizer.status = reviewTicket ? 'review' : 'retrying'
      publish()
    }
    try {
      finalReport = await createAndRetainTurn({
        sessionId: coordinatorSessionId,
        create: false,
        ignoreTurn: lastStage3IgnoreTurn,
        promptText: buildSynthesisStagePrompt({
          event: text,
          requestId,
          perspectivesById,
          lowConfidenceHypotheses,
          highlightsById,
          macroRegime: scanState.macroRegime,
          industries: scanState.industries,
          userThesis: thesis,
          retryHint: synthAttempt > 1 || resumed ? latestContext.lastFailure : '',
          reviewTicket,
        }),
        signal,
        onActivity: () => { onRenew({ ...latestContext, reviewTicket }) },
        parseArgs: (name, raw) => {
          if (name !== RESULT_TOOL) return null
          try {
            return finalizeResultReceipt.unpack(raw)
          } catch {
            return null
          }
        },
        acceptCall: (name, args) => {
          if (name !== RESULT_TOOL) return false
          const request = args?.result
          return request?.request_id === requestId &&
            typeof request?.event === 'string' && request.event.trim() === text
        },
        onCallStart: (_name, _parsed, callTurn) => {
          if (callTurn != null) lastStage3IgnoreTurn = callTurn
          if (reviewTicket) {
            ma.stage = 'review'
            ma.agents.synthesizer.status = 'review'
            publish()
          } else {
            publish({
              progress: '第 3 步（共 3 步）：主裁决已拟好综合研报初稿，正在校验榜单与证据护栏…',
            })
          }
        },
        onSettleCall: ({ isError, error, content, meta, receiptTime, callInfo }) => {
          if (callInfo?.turn != null) lastStage3IgnoreTurn = callInfo.turn
          if (isError || error) {
            const reason = toolReason(error, content)
            if (!reason) return { errorCode: 'EP_TOOL', errorMessage: '第 3 步总报告合成失败，请稍后重试。' }
            latestContext.lastFailure = '主裁决草稿/终稿未通过：' + reason
            ma.agents.synthesizer.status = 'polishing'
            publish()
            return null
          }
          if (supportsReview && meta?.kind === 'event-predict/unresolved@1') {
            const valid = reviewTicket && callInfo.reviewAtStart === reviewTicket &&
              meta.reviewTicket === reviewTicket && meta.reasoningProtocol === expectedProtocol && meta.stage === 'unresolved' &&
              (meta.requestId ?? meta.request_id) === requestId &&
              (meta.request_id === undefined || meta.request_id === requestId) && (meta.researchCutoff ?? null) === cutoff
            if (valid) {
              const reasonText = typeof meta.reason === 'string' ? meta.reason.trim().replaceAll('summary.confidenceRationale', '经营评级理由') : ''
              pendingDegradedResult = {
                degraded: true,
                unsaveable: true,
                requestId,
                event: text,
                researchCutoff: cutoff ?? null,
                perspectives: PERSPECTIVE_IDS.map(id => perspectivesById[id]).filter(Boolean),
                scenarioCandidates: Array.isArray(meta.degraded?.scenarioCandidates) ? meta.degraded.scenarioCandidates : [],
                lowConfidence: lowConfidenceHypotheses.length ? lowConfidenceHypotheses : (meta.degraded?.lowConfidence ?? []),
                dataGaps: Array.isArray(meta.degraded?.dataGaps) ? meta.degraded.dataGaps : [],
                macroRegime: scanState.macroRegime ?? readMacroRegime(meta.degraded?.macroRegime) ?? null,
                industryMap: scanState.verifiedMap ?? null,
                publicResearch: scanState.scannedResearch ?? null,
                governanceDisclosures: scanState.scannedDisclosures ?? [],
                unresolvedReason: reasonText,
                unresolvedProblems: Array.isArray(meta.unresolvedProblems) && meta.unresolvedProblems.length
                  ? meta.unresolvedProblems.map(s => String(s).replaceAll('summary.confidenceRationale', '经营评级理由'))
                  : [reasonText].filter(Boolean),
              }
            }
            return {
              errorCode: valid && typeof meta.reason === 'string' && meta.reason.trim() ? 'EP_REVIEW_UNRESOLVED' : 'EP_OUTPUT',
              errorMessage: valid && typeof meta.reason === 'string' && meta.reason.trim()
                ? '本轮复核结束，仍有推论没有通过。' + meta.reason.trim().replaceAll('summary.confidenceRationale', '经营评级理由')
                : '未收到与本次草稿及资料日期一致的复核结果。',
              fatalNoRetry: true,
            }
          }
          if (supportsReview && meta?.kind === 'event-predict/review@1') {
            const ticket = meta.reviewTicket
            const matched = (meta.requestId ?? meta.request_id) === requestId &&
              (meta.requestId === undefined || meta.requestId === requestId) && (meta.request_id === undefined || meta.request_id === requestId)
            if (!matched || meta.reasoningProtocol !== expectedProtocol || meta.stage !== 'review' ||
                typeof ticket !== 'string' || !ticket.trim() || ticket.length > 96) {
              return { errorCode: 'EP_OUTPUT', errorMessage: '草稿复核回执未对应本次请求，未展示草稿。' }
            }
            if ((meta.researchCutoff ?? null) !== cutoff) {
              return { errorCode: cutoff ? 'EP_CUTOFF' : 'EP_OUTPUT', errorMessage: '未收到与资料日期一致的草稿复核回执。' }
            }
            reviewTicket = ticket
            reviewTicketAt = Date.now()
            latestContext.lastFailure = ''
            latestContext.stageLabel = '阶段3 复核上榜公司'
            ma.stage = 'review'
            ma.agents.synthesizer.status = 'review'
            publish()
            return null
          }
          const outcome = finalizeResultReceipt.validate({
            meta,
            receiptTime,
            requestId,
            text,
            cutoff,
            boundRequest,
            verifiedScan: true,
            scanPending: false,
            reviewTicket,
            reviewAtStart: callInfo.reviewAtStart,
            scannedResearch: scanState.scannedResearch,
            scannedDisclosures: scanState.scannedDisclosures,
            scannedMacroRegime: scanState.macroRegime,
            verifiedMap: scanState.verifiedMap,
          })
          if (outcome.errorCode) return outcome
          return { done: outcome.result }
        },
        getCallMeta: () => ({ reviewAtStart: reviewTicket }),
        onTurnEndBeforeDone: (reason) => ({
          errorCode: 'EP_TOOL',
          errorMessage: (reviewTicket ? '研报初稿已完成，但最后复核环节未能收口。' : '主裁决未能提交完整研报。') +
            humanizeTurnError(latestContext.lastFailure || reason || ''),
        }),
      })
      break
    } catch (err) {
      if (pendingDegradedResult && err) err.degradedResult = pendingDegradedResult
      if (synthAttempt >= 3 || err?.fatalNoRetry || err?.aborted || err?.errorCode === 'EP_SESSION' || err?.errorCode === 'EP_CUTOFF') {
        if (err && !err.aborted) {
          ma.agents.synthesizer.status = 'error'
          onUpdate({ multiAgent: cloneMultiAgent(ma) })
        }
        throw err
      }
    }
  }

  if (signal.aborted) return
  ma.agents.synthesizer.status = 'done'
  finish({
    phase: 'success',
    progress: '',
    error: null,
    errorKind: null,
    degradedResult: null,
    awaitingConfirmation: false,
    multiAgent: cloneMultiAgent(ma),
    result: {
      ...finalReport,
      ...(thesis ? { userThesis: finalReport.userThesis || thesis } : {}),
      reasoningProtocol: isDeep ? 'ep-r4' : needsReview ? 'ep-r3' : finalReport.reasoningProtocol,
      pipelineMode: MULTI_AGENT_PIPELINE_MODE,
      ...(cutoff ? { researchCutoff: cutoff } : {}),
    },
  })
}
