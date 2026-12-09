import { buildPredictionPrompt, researchHorizonProblem, RESULT_TOOL, SCAN_TOOL, SCAN_META_KIND, validateSubmission } from '../../shared/contract.js'
import { readIndustryMap } from '../../shared/industry-map.js'
import { researchCutoff } from '../../shared/cutoff.js'
import { perspectiveReasoningProblems, readPerspectiveCompanyImpacts, requiresImpactHorizons, requiresPerspectiveCompanyImpacts, requiresPerspectiveReasoning } from '../../shared/perspective-reasoning.js'
import { requiresPerspectiveCritique } from '../../shared/perspective-critique.js'
import { DEEP_REQUEST_PREFIX, LOGIC_REQUEST_PREFIX, logicReviewProblems, requiresDeepDeduction, requiresLogicReview } from '../../shared/logic-review.js'
import { readMacroRegime } from '../../shared/regime-rules.js'
import { MULTI_AGENT_MAX_CONCURRENCY } from '../../shared/multi-agent.js'
import { publicRequestMode, readPublicResearch } from './public-research.js'
import { readResultMeta } from './meta.js'
import { readGovernanceDisclosures } from './governance-disclosures.js'
import { unpackResultArguments } from '../../shared/result-arguments.js'
import { runMultiAgentPrediction } from './multi-agent.js'

function scanProgress(meta, requestId) {
  if (meta?.kind !== SCAN_META_KIND || (meta.request_id ?? meta.requestId) !== requestId ||
      (meta.requestId !== undefined && meta.requestId !== requestId)) return null
  const { industries, nodes, companies } = meta.totals ?? {}
  const count = value => Number.isSafeInteger(value) && value >= 0
  if (![industries, nodes, companies].every(count)) return null
  const selected = count(meta.candidateCount) ? '，列出 ' + meta.candidateCount + ' 个核查候选' : ''
  return '已扫描 ' + industries + ' 个行业、' + nodes + ' 个环节，覆盖 ' + companies + ' 个证券代码' + selected + '。'
}

function toolReason(error, content) {
  const reason = error?.reason || content?.find?.(part => part?.type === 'text' && part.text)?.text || error?.code
  return typeof reason === 'string' ? reason.trim().replace(/^(?:(?:Error:|结果校验失败[：:])\s*)+/u, '')
    .replaceAll('summary.confidenceRationale', '经营评级理由').slice(0, 300) : ''
}

function validateFinalResultMeta({
  meta,
  receiptTime,
  requestId,
  text,
  cutoff,
  boundRequest,
  verifiedScan,
  scanPending,
  reviewTicket,
  reviewAtStart,
  scannedResearch,
  scannedDisclosures,
  scannedMacroRegime,
  verifiedMap,
}) {
  const needsReview = requiresLogicReview(requestId)
  const isDeep = requiresDeepDeduction(requestId)
  const result = readResultMeta(meta, requestId)
  if (result) {
    // Only attach disclosures obtained from the matching scan in this session.
    if (scannedDisclosures.length && (meta.governanceDisclosures === undefined ||
        JSON.stringify(result.governanceDisclosures) === JSON.stringify(scannedDisclosures))) {
      result.governanceDisclosures = scannedDisclosures
    } else delete result.governanceDisclosures
  }
  if (boundRequest && (!scannedResearch || !result?.factChecks?.length ||
      JSON.stringify(result.publicResearch) !== JSON.stringify(scannedResearch) ||
      JSON.stringify(result.governanceDisclosures ?? []) !== JSON.stringify(scannedDisclosures) ||
      JSON.stringify(readGovernanceDisclosures(meta?.governanceDisclosures, text, cutoff, true)) !== JSON.stringify(scannedDisclosures))) {
    const lacksCompanyImpacts = requiresPerspectiveCompanyImpacts(requestId) && !result && Array.isArray(meta?.perspectives) &&
      meta.perspectives.some(lens => lens && !readPerspectiveCompanyImpacts(lens, requiresImpactHorizons(requestId)))
    const lacksCritique = requiresPerspectiveCritique(requestId) && !result && Array.isArray(meta?.perspectives) &&
      meta.perspectives.some(lens => !lens?.critique)
    return {
      errorCode: 'EP_OUTPUT',
      errorMessage: lacksCompanyImpacts || lacksCritique
        ? '正式回执缺少公司分期理由或视角的争点与反证。刚更新插件时，请完整退出并重新打开应用后重试。'
        : '正式报告中的事件核验记录与本轮扫描不符，请重新核验后再查看结果。',
    }
  }
  if (result && verifiedMap) {
    if (meta.industryMap === undefined) result.industryMap = verifiedMap
    else if (JSON.stringify(result.industryMap) !== JSON.stringify(verifiedMap)) delete result.industryMap
  }
  if (result && scannedMacroRegime !== undefined && result.macroRegime === undefined) {
    result.macroRegime = scannedMacroRegime
  }
  // Anchor new reports to the matching durable receipt, even when it is replayed later.
  if (result && Number.isSafeInteger(receiptTime) && receiptTime > 0) {
    const instant = new Date(receiptTime)
    if (Number.isFinite(instant.getTime())) result.reportedAt = instant.toISOString()
  }
  const horizonProblem = result && researchHorizonProblem(text, result.summary.horizonDays)
  const reasoningIssues = result && requiresPerspectiveReasoning(requestId) ? perspectiveReasoningProblems(result) : []
  if (!result) return { errorCode: 'EP_OUTPUT', errorMessage: '工具结果缺少有效 meta 或与本次请求不符。' }
  if (result.event.trim() !== text) return { errorCode: 'EP_OUTPUT', errorMessage: '结果中的事件原文与本次提交不一致。' }
  if (horizonProblem) return { errorCode: 'EP_OUTPUT', errorMessage: horizonProblem }
  if (needsReview && (!reviewTicket || reviewAtStart !== reviewTicket || meta.reasoningProtocol !== 'ep-r3' ||
      meta.reviewTicket !== reviewTicket)) {
    return { errorCode: 'EP_OUTPUT', errorMessage: '宿主未确认同一草稿的后续核心推论复核。若刚更新插件，请完整退出、重新打开应用后重试。' }
  }
  if (isDeep && meta.reasoningProtocol !== 'ep-r4') {
    return { errorCode: 'EP_OUTPUT', errorMessage: '宿主未确认本轮深度推演协议。若刚更新插件，请完整退出、重新打开应用后重试。' }
  }
  if (!needsReview && !isDeep && requiresPerspectiveReasoning(requestId) && meta.reasoningProtocol !== 'ep-r2') {
    return { errorCode: 'EP_OUTPUT', errorMessage: '宿主未确认本轮五视角论证及已引来源已经核验。若刚更新插件，请完整退出、重新打开应用后重试。' }
  }
  if (reasoningIssues.length) {
    return { errorCode: 'EP_OUTPUT', errorMessage: '本次报告的五视角论证未通过校验。' + reasoningIssues.join('。') }
  }
  if (isDeep) {
    const hasFormalRankings = (result.bullish?.length || 0) + (result.bearish?.length || 0) > 0
    if ((hasFormalRankings || reviewTicket) &&
        (!reviewTicket || reviewAtStart !== reviewTicket || meta.reviewTicket !== reviewTicket)) {
      return { errorCode: 'EP_OUTPUT', errorMessage: '正式榜单非空时须先完成上榜公司复核票据签收。若刚更新插件，请完整退出并重新打开应用后重试。' }
    }
    const problems = (hasFormalRankings || reviewTicket) ? logicReviewProblems(result) : []
    const check = validateSubmission({ ...result, request_id: requestId })
    if (!verifiedScan || scanPending || (meta.researchCutoff ?? null) !== cutoff) {
      return { errorCode: cutoff ? 'EP_CUTOFF' : 'EP_OUTPUT', errorMessage: '最终报告未对应本次扫描及资料截至日。' }
    }
    if (problems.length || !check.ok) {
      return { errorCode: 'EP_OUTPUT', errorMessage: '深度推演报告未通过校验。' + [...new Set([...problems, ...check.errors])].join('。') }
    }
  } else if (needsReview) {
    const problems = logicReviewProblems(result)
    const check = validateSubmission({ ...result, request_id: requestId })
    if (!verifiedScan || scanPending || (meta.researchCutoff ?? null) !== cutoff) {
      return { errorCode: cutoff ? 'EP_CUTOFF' : 'EP_OUTPUT', errorMessage: '最终报告未对应本次扫描及资料截至日。' }
    }
    if (problems.length || !check.ok) {
      return { errorCode: 'EP_OUTPUT', errorMessage: '最终核心推论或报告未通过校验。' + [...new Set([...problems, ...check.errors])].join('。') }
    }
  } else if (cutoff && (!verifiedScan || scanPending)) {
    return { errorCode: 'EP_CUTOFF', errorMessage: '未收到本轮全部扫描按 ' + cutoff + ' 筛选资料的回执，请重新分析。' }
  } else if (cutoff) {
    if (meta.researchCutoff !== cutoff) {
      return { errorCode: 'EP_CUTOFF', errorMessage: '结果工具未确认已按 ' + cutoff + ' 核验引文，本次报告未展示。若刚更新插件，请等任务结束后完整退出并重新打开应用，再提交原事件。' }
    }
    const check = validateSubmission({ ...result, request_id: requestId })
    if (!check.ok) return { errorCode: 'EP_CUTOFF', errorMessage: '历史研究结果未通过校验。' + check.errors.join('。') }
  }
  return { result }
}

export function createPredictionSession(sessions, {
  timeoutMs = 600000,
  multiAgentConcurrency = MULTI_AGENT_MAX_CONCURRENCY,
  makeId = (mode, multiAgent) => (multiAgent ? DEEP_REQUEST_PREFIX : LOGIC_REQUEST_PREFIX) + (mode ? mode + '-horizons-critical-' : '') + globalThis.crypto.randomUUID(),
  setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout,
  now = Date.now,
  uuid = () => globalThis.crypto.randomUUID(),
} = {}) {
  const list = sessions?.list
  const available = typeof sessions?.create === 'function' && typeof sessions.retain === 'function' &&
    typeof list?.getSnapshot === 'function' && typeof list.subscribe === 'function'
  const blank = { available, sessionId: '', phase: 'idle', progress: '', reviewing: false, awaitingConfirmation: false, scanConfirmation: null, degradedResult: null, synthesisResume: null, macroRegime: null, multiAgent: null, error: null, errorKind: null, requestId: '', event: '', result: null, industryMap: null, researchCutoff: null, publicResearch: null, governanceDisclosures: [] }
  const listeners = new Set()
  let state = { ...blank }
  let active = null
  let dedicated = null
  let disposed = false

  function update(patch) {
    if (disposed) return
    state = { ...state, ...patch }
    for (const listener of listeners) listener()
  }

  function removed() {
    dedicated = null
    if (active) active.removed()
    else update({ sessionId: '' })
  }

  // A create acknowledgement and the first catalog entry can arrive in either order.
  function readCatalog() {
    if (!dedicated) return
    const catalog = list.getSnapshot()
    if ((catalog.phase && catalog.phase !== 'ready') || !Array.isArray(catalog.ids)) return
    if (catalog.ids.includes(dedicated.id)) dedicated.listed = true
    else if (dedicated.listed) removed()
  }
  const offCatalog = available ? list.subscribe(readCatalog) : null

  async function ensureSession(boundRequestId, pendingEvent, pendingMode) {
    if (!available) throw new Error('当前宿主未提供会话能力。')
    if (!dedicated) {
      const id = 'session-event-predict-' + (boundRequestId || now() + '-' + uuid().replaceAll('-', ''))
      dedicated = { id, boundRequestId, pendingEvent, pendingMode, listed: false, confirmed: false, creation: null, submittedEvent: '' }
    }
    const target = dedicated
    if (!target.confirmed && !target.listed) {
      // A retry during create uses the same identity even if the first send was canceled.
      if (!target.creation) {
        target.creation = Promise.resolve(sessions.create({
          sessionId: target.id, agentPreset: 'event-predict-research',
        })).then(ack => {
          if (ack !== target.id) throw new Error('会话创建未确认。')
          target.confirmed = true
        })
      }
      const creation = target.creation
      try {
        await creation
      } finally {
        if (target.creation === creation) target.creation = null
      }
    }
    return target.id
  }

  function runManagedTurn({
    sessionId,
    create = true,
    ignoreTurn = null,
    promptText,
    signal,
    onPhase,
    onAccepted,
    onActivity,
    parseArgs,
    acceptCall,
    getCallMeta,
    onCallStart,
    onSettleCall,
    onTurnEndBeforeDone,
  }) {
    return new Promise((resolve, reject) => {
      let localDone = false
      let turnAccepted = false
      let cursor = -Infinity
      let liveSeq = -Infinity
      let currentTurn = null
      let ownedTurn = null
      let reference = null
      let offEvents = null
      let offSession = null
      let offAbort = null
      let submission = null
      const roots = new Map()
      const calls = new Map()
      const turnAbort = new AbortController()

      function cleanup() {
        offAbort?.()
        offEvents?.()
        offSession?.()
        if (!turnAccepted) submission?.abandon?.()
        turnAbort.abort()
        reference?.release()
      }

      function succeed(value) {
        if (localDone) return
        localDone = true
        cleanup()
        resolve(value)
      }

      function failTurn(code, message, extra = {}) {
        if (localDone) return
        localDone = true
        cleanup()
        const err = new Error(message)
        err.errorCode = code
        err.errorMessage = message
        Object.assign(err, extra)
        reject(err)
      }

      const onSignalAbort = () => {
        if (localDone) return
        localDone = true
        cleanup()
        const err = new Error('已取消执行。')
        err.aborted = true
        reject(err)
      }
      if (signal?.aborted) {
        onSignalAbort()
        return
      }
      if (signal) {
        signal.addEventListener('abort', onSignalAbort, { once: true })
        offAbort = () => signal.removeEventListener('abort', onSignalAbort)
      }

      function markAccepted() {
        if (localDone || turnAccepted) return
        turnAccepted = true
        onAccepted?.()
      }

      function startCall(id, name, args, turn, parent = null, root = null) {
        if (localDone || !id || typeof id !== 'string' || calls.has(id)) return
        if (ignoreTurn != null && turn != null && turn === ignoreTurn) return
        const parsed = parseArgs(name, args)
        if (!parsed || !acceptCall(name, parsed)) return
        const callTurn = turn ?? ownedTurn ?? currentTurn
        calls.set(id, { name, parent, root, turn: callTurn, ...(getCallMeta ? getCallMeta() : {}) })
        ownedTurn ??= callTurn
        markAccepted()
        onActivity?.()
        onCallStart?.(name, parsed, callTurn)
      }

      function settleCall(id, isError, error, content, meta, receiptTime) {
        const call = calls.get(id)
        if (!call || localDone) return
        calls.delete(id)
        onActivity?.()
        const outcome = onSettleCall({ id, name: call.name, isError, error, content, meta, receiptTime, callInfo: call })
        if (!outcome) return
        if (outcome.errorCode) {
          failTurn(outcome.errorCode, outcome.errorMessage, { fatalNoRetry: !!outcome.fatalNoRetry })
        } else if (Object.hasOwn(outcome, 'done')) {
          succeed(outcome.done)
        }
      }

      function consume(entry) {
        if (localDone || !entry || !submission) return
        const event = entry.event
        if (entry.type === 'transient') {
          if (event?.type === 'assistant/live-chunk' && ownedTurn !== null && event.data?.turn === ownedTurn &&
              Number.isFinite(event.seq) && event.seq > Math.max(cursor, liveSeq)) {
            liveSeq = event.seq
            onActivity?.()
          }
          return
        }
        if (entry.type !== 'event') return
        if (!Number.isSafeInteger(event?.seq) || event.seq <= cursor) return
        cursor = event.seq
        const { type, data } = event
        if (!data) return
        if (type === 'turn/start') currentTurn = data.turn ?? null
        if (type === 'user/message' && data.source?.rpcId === submission.requestId) {
          ownedTurn = data.turn ?? currentTurn
          markAccepted()
          onActivity?.()
        }
        if (type === 'turn/end') {
          if (ownedTurn !== null && data.turn === ownedTurn) {
            const cause = data.reason?.error?.message || data.reason?.kind
            const ending = onTurnEndBeforeDone?.(cause ? '结束原因：' + cause : '')
            failTurn(ending?.errorCode || 'EP_TOOL', ending?.errorMessage || '本轮已结束，未收到有效结果。')
          }
          if (data.turn === currentTurn) currentTurn = null
          return
        }
        if (ownedTurn !== null && data.turn != null && data.turn !== ownedTurn) return
        if (ownedTurn !== null && data.turn === ownedTurn &&
            ['step/start', 'step/end', 'assistant/message', 'assistant/attempt', 'tool/call', 'tool/result'].includes(type)) {
          onActivity?.()
        }
        if (type === 'tool/call') {
          if (data.name === 'run_code' && typeof data.callId === 'string') roots.set(data.callId, data.turn ?? currentTurn)
          else startCall(data.callId, data.name, data.arguments, data.turn)
        } else if (type === 'tool/result') {
          const id = data.message?.source?.callId
          roots.delete(id)
          if (calls.get(id)?.parent === null) settleCall(id, data.message.isError, data.error, data.message.content, data.meta, event.time)
        } else if (type === 'tool/ptc-dispatch-start' || type === 'tool/ptc-dispatch') {
          if (!roots.has(data.rootCallId) || typeof data.parentCallId !== 'string' || !data.parentCallId) return
          const turn = roots.get(data.rootCallId)
          if (ownedTurn !== null && turn !== ownedTurn) return
          if (type === 'tool/ptc-dispatch-start') {
            startCall(data.subCallId, data.name, data.arguments, turn, data.parentCallId, data.rootCallId)
          } else {
            const call = calls.get(data.subCallId)
            if (call?.parent === data.parentCallId && call.root === data.rootCallId && call.name === data.name) {
              settleCall(data.subCallId, data.isError, data.error, data.content, data.meta, event.time)
            }
          }
        }
      }

      ;(async () => {
        if (!available) throw Object.assign(new Error('当前宿主未提供会话能力。'), { errorCode: 'EP_SESSION' })
        if (create) {
          onPhase?.('creating')
          const ack = await Promise.resolve(sessions.create({
            sessionId, agentPreset: 'event-predict-research',
          }))
          if (localDone) return
          if (ack !== sessionId) throw Object.assign(new Error('会话创建未确认。'), { errorCode: 'EP_SESSION' })
        }
        onActivity?.()
        onPhase?.('opening')
        reference = sessions.retain(sessionId, { source: 'event-predict', signal: turnAbort.signal })
        const binding = await reference.ready
        if (localDone) return
        const session = binding?.session, source = binding?.eventSource
        if (binding?.sessionId !== sessionId || !session?.beginSubmission || !session.prompt ||
            !session.subscribe || !session.getSnapshot || !source?.subscribe || !source.getSnapshot) {
          failTurn('EP_SESSION', '当前宿主缺少会话提交或订阅接口。')
          return
        }
        for (const entry of source.getSnapshot().entries ?? []) {
          if (entry?.type === 'event' && Number.isSafeInteger(entry.event?.seq)) cursor = Math.max(cursor, entry.event.seq)
        }
        offEvents = source.subscribe(() => {
          const change = source.getSnapshot().change
          if (change?.kind === 'settle-assistant') consume(change.entry)
          else if (change?.kind === 'append' || change?.kind === 'replace') {
            for (const entry of change.entries ?? []) consume(entry)
          }
        })
        const checkRemoved = () => {
          if (!localDone && session.getSnapshot().removed) {
            failTurn('EP_SESSION', '执行会话已移除。', { fatalNoRetry: true })
          }
        }
        offSession = session.subscribe(checkRemoved)
        if (localDone) return
        checkRemoved()
        if (localDone) return

        onActivity?.()
        onPhase?.('sending')
        submission = session.beginSubmission({ mode: 'queue', text: promptText, attachments: [], onAccept: markAccepted })
        if (localDone) {
          if (!turnAccepted) submission?.abandon?.()
          return
        }
        if (typeof submission?.requestId !== 'string' || !submission.requestId) {
          failTurn('EP_SESSION', '未能建立本次发送标识。')
          return
        }
        const reply = await session.prompt([{ type: 'text', text: promptText }], 'queue', turnAbort.signal, submission.requestId)
        if (localDone || turnAccepted) return
        if (reply?.ok && reply.value?.accepted === true) markAccepted()
        else failTurn('EP_SESSION_SEND', reply?.error?.message || '宿主未接受本次预测任务。')
      })().catch(error => {
        if (localDone) return
        if (error?.errorCode) {
          failTurn(error.errorCode, error.errorMessage || error.message, { fatalNoRetry: !!error.fatalNoRetry })
          return
        }
        const reason = error?.message || '连接执行会话失败。'
        const message = /agent-preset\/not-found|Unknown agent preset/i.test(reason)
          ? '桌面尚未加载「事件影响研究」预设。请在插件管理中重新加载事件预测后重试。'
          : reason
        failTurn(submission ? 'EP_SESSION_SEND' : 'EP_SESSION', message)
      })
    })
  }

  function send(event, { verifyPublic, multiAgent, userThesis, skipConfirmation = false, resume = null } = {}) {
    const text = typeof event === 'string' ? event.trim() : ''
    const thesis = typeof userThesis === 'string' ? userThesis.trim().slice(0, 1200) : ''
    if (disposed || active || !text || text.length > 4000) return Promise.resolve(false)
    let cutoff
    try { cutoff = researchCutoff(text) } catch (error) {
      update({ phase: 'error', errorKind: 'EP_INPUT', error: error.message, multiAgent: null, awaitingConfirmation: false, scanConfirmation: null, degradedResult: null, event: text, result: null, industryMap: null, publicResearch: null, governanceDisclosures: [] })
      return Promise.resolve(false)
    }

    let requestId
    const mode = typeof verifyPublic === 'boolean' ? (verifyPublic ? 'web' : 'local') : null
    const retryId = !dedicated?.confirmed && dedicated?.pendingEvent === text && dedicated.pendingMode === mode && !thesis && !multiAgent
      ? dedicated.boundRequestId : null
    const resumeId = multiAgent && resume && resume.event === text && typeof resume.requestId === 'string' ? resume.requestId : null
    try { requestId = resumeId || retryId || makeId(mode, multiAgent) } catch { /* Handled as an invalid request ID below. */ }
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(requestId)) {
      update({ phase: 'error', errorKind: 'EP_SESSION', error: '无法生成本次预测的请求标识。', multiAgent: null, requestId: '', event: text, result: null, industryMap: null, publicResearch: null, governanceDisclosures: [] })
      return Promise.resolve(false)
    }

    const boundRequest = publicRequestMode(requestId) ? requestId : null
    if (boundRequest && dedicated?.id !== 'session-event-predict-' + boundRequest) dedicated = null
    // Each historical run needs its own evidence trail, including retries after an older Host replied.
    if (dedicated?.submittedEvent && (cutoff || dedicated.submittedEvent !== text)) dedicated = null

    if (multiAgent) {
      const owned = new AbortController()
      const receipt = Promise.withResolvers()
      let timer, done = false, accepted = false
      let confirmWaiter = null
      let stage3Snapshot = null
      let timeoutDetail = { lastFailure: '', stageLabel: '阶段1 统一扫描', reviewTicket: null }
      const coordinatorId = 'session-event-predict-' + requestId
      dedicated = { id: coordinatorId, boundRequestId: boundRequest, pendingEvent: text, pendingMode: mode, listed: false, confirmed: true, creation: null, submittedEvent: text }

      function renew(detail) {
        if (done) return
        if (detail) timeoutDetail = { ...timeoutDetail, ...detail }
        if (confirmWaiter) return
        if (timer !== undefined) clearTimer(timer)
        timer = setTimer(() => {
          if (done || confirmWaiter) return
          fail('EP_TIMEOUT', '等待多智能体研判进展超时（' + timeoutDetail.stageLabel + '）。' +
            (timeoutDetail.lastFailure || (timeoutDetail.reviewTicket ? '已收到草稿，尚未收到复核后的最终报告。' : '')))
        }, timeoutMs)
      }

      function finish(patch) {
        if (done) return
        done = true
        if (timer !== undefined) clearTimer(timer)
        confirmWaiter = null
        owned.abort()
        active = null
        dedicated = null
        receipt.resolve(accepted)
        update({ ...patch, reviewing: false, awaitingConfirmation: false })
      }
      const fail = (code, message, extra = {}) => {
        // Once stage 2 is done, any later failure keeps the five lenses and a stage-3 resume point.
        const partial = code !== 'EP_CANCEL' && stage3Snapshot ? stage3Snapshot() : null
        const resumable = partial && !['EP_REVIEW_UNRESOLVED', 'EP_CUTOFF'].includes(code)
        finish({
          phase: 'error', errorKind: code, error: String(message).slice(0, 512), result: null,
          degradedResult: extra.degradedResult ?? partial?.degraded ?? null,
          synthesisResume: resumable ? partial.resume : null,
        })
      }
      active = {
        cancel: () => finish({ phase: 'canceled', errorKind: 'EP_CANCEL', error: '已停止等待本次预测。', result: null, degradedResult: null }),
        returnToEdit: () => finish({ phase: 'idle', errorKind: null, error: null, progress: '', multiAgent: null, scanConfirmation: null, result: null, degradedResult: null }),
        confirmScan: () => {
          if (!confirmWaiter || done) return false
          const resolveConfirm = confirmWaiter
          confirmWaiter = null
          renew({ stageLabel: '阶段2 独立视角推演' })
          resolveConfirm()
          return true
        },
        removed: () => finish({ phase: 'error', errorKind: 'EP_SESSION', error: '执行会话已移除。', sessionId: '', result: null, degradedResult: null }),
      }

      update({
        phase: 'creating', sessionId: coordinatorId, progress: '', reviewing: false, awaitingConfirmation: false,
        scanConfirmation: null, degradedResult: null, synthesisResume: null, macroRegime: null, multiAgent: null,
        error: null, errorKind: null, result: null, industryMap: null, publicResearch: null,
        governanceDisclosures: [], researchCutoff: cutoff, requestId, event: text,
      })
      renew()

      void runMultiAgentPrediction({
        text,
        cutoff,
        requestId,
        boundRequest,
        userThesis: thesis,
        resume,
        skipConfirmation: Boolean(skipConfirmation),
        maxConcurrency: multiAgentConcurrency,
        signal: owned.signal,
        createAndRetainTurn: runManagedTurn,
        scanProgress,
        toolReason,
        finalizeResultReceipt: { unpack: unpackResultArguments, validate: validateFinalResultMeta },
        onAwaitConfirmation() {
          if (timer !== undefined) clearTimer(timer)
          return new Promise((resolve, reject) => {
            if (done || owned.signal.aborted) {
              const err = new Error('已取消执行。')
              err.aborted = true
              reject(err)
              return
            }
            confirmWaiter = resolve
            owned.signal.addEventListener('abort', () => {
              confirmWaiter = null
              const err = new Error('已取消执行。')
              err.aborted = true
              reject(err)
            }, { once: true })
          })
        },
        onAccept() {
          if (done || accepted) return
          accepted = true
          receipt.resolve(true)
          renew()
        },
        onUpdate(patch) { update(patch) },
        onRenew(detail) { renew(detail) },
        onStage3Ready(snapshot) { stage3Snapshot = snapshot },
        finish,
        fail,
      }).catch(err => {
        if (done) return
        if (err?.aborted) return
        fail(err?.errorCode || 'EP_TOOL', err?.errorMessage || err?.message || '多智能体研判执行失败。', {
          degradedResult: err?.degradedResult ?? null,
        })
      })

      return receipt.promise
    }

    const owned = new AbortController()
    const receipt = Promise.withResolvers()
    let timer, reference, offEvents, offSession, submission
    let done = false, accepted = false, cursor = 0, idleGeneration = 0
    let currentTurn = null, ownedTurn = null, scanSummary = '', lastFailure = '', liveSeq = -Infinity
    let verifiedMap = null
    let scannedDisclosures = [], scannedResearch = null, scannedMacroRegime = undefined
    let verifiedScan = false
    const needsReview = requiresLogicReview(requestId)
    const isDeep = requiresDeepDeduction(requestId)
    const supportsReview = needsReview || isDeep
    const expectedProtocol = isDeep ? 'ep-r4' : 'ep-r3'
    let reviewTicket = null
    const reviewProgress = isDeep ? '草稿已收到，正在复核上榜公司。' : '草稿已收到，正在复核核心推论。'
    const roots = new Map()
    const calls = new Map()

    function renew() {
      if (done) return
      if (timer !== undefined) clearTimer(timer)
      const generation = ++idleGeneration
      timer = setTimer(() => {
        if (done || generation !== idleGeneration) return
        if (dedicated && !dedicated.confirmed) dedicated.creation = null
        fail('EP_TIMEOUT', '等待本次预测的新进展超时。' + (lastFailure || (reviewTicket ? '已收到草稿，尚未收到复核后的最终报告。' : scanSummary)))
      }, timeoutMs)
    }

    function progress(message) {
      renew()
      update({ phase: 'running', reviewing: message === reviewProgress, progress: message === reviewProgress ? message : scanSummary + message })
    }

    function accept() {
      if (done || accepted) return
      accepted = true
      receipt.resolve(true)
      renew()
      if (!calls.size && ownedTurn === null) update({ phase: 'queued' })
    }

    function finish(patch) {
      if (done) return
      done = true
      if (timer !== undefined) clearTimer(timer)
      offEvents?.()
      offSession?.()
      if (!accepted) submission?.abandon?.()
      owned.abort()
      reference?.release()
      active = null
      if (accepted && (patch.phase === 'canceled' || patch.errorKind === 'EP_TIMEOUT' || patch.errorKind === 'EP_REVIEW_UNRESOLVED')) dedicated = null
      receipt.resolve(accepted)
      update({ ...patch, reviewing: false })
    }
    const fail = (code, message, extra = {}) => finish({ phase: 'error', errorKind: code, error: String(message).slice(0, 512), result: null, degradedResult: extra.degradedResult ?? null })
    active = {
      cancel: () => finish({ phase: 'canceled', errorKind: 'EP_CANCEL', error: '已停止等待本次预测。', result: null }),
      removed: () => finish({ phase: 'error', errorKind: 'EP_SESSION', error: '执行会话已移除。', sessionId: '', result: null }),
    }

    function startCall(id, name, args, turn, parent = null, root = null) {
      if (!id || typeof id !== 'string' || calls.has(id) || (name !== RESULT_TOOL && name !== SCAN_TOOL)) return
      if (name === RESULT_TOOL) {
        try { args = unpackResultArguments(args) } catch { return }
      } else if (typeof args === 'string') {
        try { args = JSON.parse(args) } catch { return }
      }
      const request = name === SCAN_TOOL ? args : args?.result
      if (cutoff && name === SCAN_TOOL &&
          (typeof request?.event !== 'string' || request.event.trim() !== text || request.request_id !== requestId)) {
        calls.set(id, { name, parent, root, outsideRequest: true })
        return
      }
      if (request?.request_id !== requestId || (name === SCAN_TOOL && (typeof request.event !== 'string' || request.event.trim() !== text))) return
      if (supportsReview && name === RESULT_TOOL && (typeof request.event !== 'string' || request.event.trim() !== text)) return
      calls.set(id, { name, parent, root, reviewAtStart: reviewTicket })
      ownedTurn ??= turn ?? currentTurn
      accept()
      progress(name === SCAN_TOOL ? (publicRequestMode(requestId) === 'web' ? '正在检索公开报道并扫描产业链。' : '正在扫描本地产业链。') : reviewTicket ? reviewProgress : '正在校验本次分析结果。')
    }

    function settleCall(id, isError, error, content, meta, receiptTime) {
      const call = calls.get(id)
      if (!call) return
      calls.delete(id)
      if (isError || error) {
        const reason = toolReason(error, content)
        if (!reason) { fail('EP_TOOL', '预测工具执行失败，宿主未返回原因。'); return }
        lastFailure = (call.name === SCAN_TOOL ? '产业链扫描未完成：' : '结果未通过：') + reason
        progress(lastFailure + '。等待本轮修正。')
        return
      }
      if (call.name === SCAN_TOOL) {
        const summary = scanProgress(meta, requestId)
        if (cutoff && (call.outsideRequest || !summary || meta?.researchCutoff !== cutoff)) {
          fail('EP_CUTOFF', '扫描未确认本次资料截至日 ' + cutoff + '，已停止展示本次分析。后台可能仍在运行。若刚更新插件，请等任务结束后完整退出并重新打开应用，再提交原事件。')
          return
        }
        if (supportsReview && !cutoff && meta?.researchCutoff != null) {
          fail('EP_OUTPUT', '扫描回执的资料日期与本次普通研究不一致。')
          return
        }
        if (summary) {
          scannedResearch = readPublicResearch(meta.publicResearch, text, meta.researchCutoff, requestId)
          if (boundRequest && !scannedResearch) {
            fail('EP_OUTPUT', '后台未返回本次事件核验记录。请完整退出并重新打开 DeepSeek Harness，再提交研究。')
            return
          }
          verifiedScan = true
          verifiedMap = readIndustryMap(meta.industryMap, { requestId, event: text, researchCutoff: cutoff })
          scannedDisclosures = readGovernanceDisclosures(meta.governanceDisclosures, text, meta.researchCutoff, !!boundRequest)
          scannedMacroRegime = meta.macroRegime !== undefined ? (meta.macroRegime === null ? null : readMacroRegime(meta.macroRegime)) : undefined
          update({ industryMap: verifiedMap, governanceDisclosures: scannedDisclosures, publicResearch: scannedResearch, ...(scannedMacroRegime !== undefined ? { macroRegime: scannedMacroRegime } : {}) })
          scanSummary = summary
          progress('正在分析影响。')
        }
        return
      }
      const scanPending = [...calls.values()].some(pending => pending.name === SCAN_TOOL)
      if (supportsReview && meta?.kind === 'event-predict/unresolved@1') {
        const valid = verifiedScan && !scanPending && reviewTicket && call.reviewAtStart === reviewTicket &&
          meta.reviewTicket === reviewTicket && meta.reasoningProtocol === expectedProtocol && meta.stage === 'unresolved' &&
          (meta.requestId ?? meta.request_id) === requestId &&
          (meta.request_id === undefined || meta.request_id === requestId) && (meta.researchCutoff ?? null) === cutoff
        if (valid && typeof meta.reason === 'string' && meta.reason.trim()) {
          const reasonText = meta.reason.trim().replaceAll('summary.confidenceRationale', '经营评级理由')
          const degradedResult = meta.degraded ? {
            degraded: true,
            unsaveable: true,
            requestId,
            event: text,
            researchCutoff: cutoff ?? null,
            perspectives: Array.isArray(meta.degraded.perspectives) ? meta.degraded.perspectives : [],
            scenarioCandidates: Array.isArray(meta.degraded.scenarioCandidates) ? meta.degraded.scenarioCandidates : [],
            lowConfidence: Array.isArray(meta.degraded.lowConfidence) ? meta.degraded.lowConfidence : [],
            dataGaps: Array.isArray(meta.degraded.dataGaps) ? meta.degraded.dataGaps : [],
            macroRegime: scannedMacroRegime ?? readMacroRegime(meta.degraded.macroRegime) ?? null,
            industryMap: verifiedMap,
            publicResearch: scannedResearch,
            governanceDisclosures: scannedDisclosures,
            unresolvedReason: reasonText,
            unresolvedProblems: Array.isArray(meta.unresolvedProblems) && meta.unresolvedProblems.length
              ? meta.unresolvedProblems.map(s => String(s).replaceAll('summary.confidenceRationale', '经营评级理由'))
              : [reasonText],
          } : null
          fail('EP_REVIEW_UNRESOLVED', '本轮复核结束，仍有推论没有通过。' + reasonText, { degradedResult })
        } else fail('EP_OUTPUT', '未收到与本次草稿及资料日期一致的复核结果。')
        return
      }
      if (supportsReview && meta?.kind === 'event-predict/review@1') {
        const ticket = meta.reviewTicket
        const matched = (meta.requestId ?? meta.request_id) === requestId &&
          (meta.requestId === undefined || meta.requestId === requestId) && (meta.request_id === undefined || meta.request_id === requestId)
        if (!matched || meta.reasoningProtocol !== expectedProtocol || meta.stage !== 'review' ||
            typeof ticket !== 'string' || !ticket.trim() || ticket.length > 96) {
          fail('EP_OUTPUT', '草稿复核回执未对应本次请求，未展示草稿。')
        } else if (!verifiedScan || scanPending || (meta.researchCutoff ?? null) !== cutoff) {
          fail(cutoff ? 'EP_CUTOFF' : 'EP_OUTPUT', '未收到与本次扫描和资料日期一致的草稿复核回执。')
        } else {
          reviewTicket = ticket
          lastFailure = ''
          progress(reviewProgress)
        }
        return
      }
      const outcome = validateFinalResultMeta({
        meta,
        receiptTime,
        requestId,
        text,
        cutoff,
        boundRequest,
        verifiedScan,
        scanPending,
        reviewTicket,
        reviewAtStart: call.reviewAtStart,
        scannedResearch,
        scannedDisclosures,
        scannedMacroRegime,
        verifiedMap,
      })
      if (outcome.errorCode) {
        fail(outcome.errorCode, outcome.errorMessage)
        return
      }
      const result = outcome.result
      if (supportsReview) {
        finish({
          phase: 'success', progress: '', error: null, errorKind: null, degradedResult: null,
          result: { ...result, reasoningProtocol: expectedProtocol, ...(cutoff ? { researchCutoff: cutoff } : {}) },
        })
      } else if (cutoff) {
        finish({ phase: 'success', error: null, errorKind: null, result: { ...result, researchCutoff: cutoff } })
      } else {
        finish({ phase: 'success', error: null, errorKind: null, result })
      }
    }

    function consume(entry) {
      if (done || !entry || !submission) return
      const event = entry.event
      if (entry.type === 'transient') {
        // Transient seqs sit between durable ones. Never advance the durable cursor with them.
        if (event?.type === 'assistant/live-chunk' && ownedTurn !== null && event.data?.turn === ownedTurn &&
            Number.isFinite(event.seq) && event.seq > Math.max(cursor, liveSeq)) {
          liveSeq = event.seq
          renew()
        }
        return
      }
      if (entry.type !== 'event') return
      if (!Number.isSafeInteger(event?.seq) || event.seq <= cursor) return
      cursor = event.seq
      const { type, data } = event
      if (!data) return
      if (type === 'turn/start') currentTurn = data.turn ?? null
      if (type === 'user/message' && data.source?.rpcId === submission.requestId) {
        ownedTurn = data.turn ?? currentTurn
        accept()
        if (!done) progress(reviewTicket ? reviewProgress : '')
      }
      if (type === 'turn/end') {
        if (ownedTurn !== null && data.turn === ownedTurn) {
          const cause = data.reason?.error?.message || data.reason?.kind
          const ending = reviewTicket ? '本轮只收到草稿，尚未收到复核后的最终报告。' : '本轮已结束，未收到有效结果。'
          fail('EP_TOOL', ending + (lastFailure || (cause ? '结束原因：' + cause : '')))
        }
        if (data.turn === currentTurn) currentTurn = null
        return
      }
      if (ownedTurn !== null && data.turn != null && data.turn !== ownedTurn) return

      if (ownedTurn !== null && data.turn === ownedTurn && ['step/start','step/end','assistant/message','assistant/attempt','tool/call','tool/result'].includes(type)) renew()
      if (type === 'tool/call') {
        if (data.name === 'run_code' && typeof data.callId === 'string') roots.set(data.callId, data.turn ?? currentTurn)
        else startCall(data.callId, data.name, data.arguments, data.turn)
      } else if (type === 'tool/result') {
        const id = data.message?.source?.callId
        roots.delete(id)
        if (calls.get(id)?.parent === null) settleCall(id, data.message.isError, data.error, data.message.content, data.meta, event.time)
      } else if (type === 'tool/ptc-dispatch-start' || type === 'tool/ptc-dispatch') {
        if (!roots.has(data.rootCallId) || typeof data.parentCallId !== 'string' || !data.parentCallId) return
        const turn = roots.get(data.rootCallId)
        if (ownedTurn !== null && turn !== ownedTurn) return
        if (type === 'tool/ptc-dispatch-start') {
          startCall(data.subCallId, data.name, data.arguments, turn, data.parentCallId, data.rootCallId)
        } else {
          const call = calls.get(data.subCallId)
          if (call?.parent === data.parentCallId && call.root === data.rootCallId && call.name === data.name) {
            settleCall(data.subCallId, data.isError, data.error, data.content, data.meta, event.time)
          }
        }
      }
    }

    async function submit() {
      try {
        renew()
        update({ phase: 'creating', progress: '', reviewing: false, awaitingConfirmation: false, scanConfirmation: null, degradedResult: null, synthesisResume: null, macroRegime: null, multiAgent: null, error: null, errorKind: null, result: null, industryMap: null, publicResearch: null, governanceDisclosures: [], researchCutoff: cutoff, requestId, event: text })
        if (done) return
        const sessionId = await ensureSession(boundRequest, text, mode)
        if (done) return
        renew()
        update({ sessionId, phase: 'opening' })
        if (done) return
        reference = sessions.retain(sessionId, { source: 'event-predict', signal: owned.signal })
        if (done) { reference.release(); return }
        const binding = await reference.ready
        if (done) return
        const session = binding?.session, source = binding?.eventSource
        if (binding?.sessionId !== sessionId || !session?.beginSubmission || !session.prompt ||
            !session.subscribe || !session.getSnapshot || !source?.subscribe || !source.getSnapshot) {
          fail('EP_SESSION', '当前宿主缺少会话提交或订阅接口。')
          return
        }

        for (const entry of source.getSnapshot().entries ?? []) {
          if (entry?.type === 'event' && Number.isSafeInteger(entry.event?.seq)) cursor = Math.max(cursor, entry.event.seq)
        }
        offEvents = source.subscribe(() => {
          const change = source.getSnapshot().change
          if (change?.kind === 'settle-assistant') consume(change.entry)
          else if (change?.kind === 'append' || change?.kind === 'replace') {
            for (const entry of change.entries ?? []) consume(entry)
          }
        })
        const checkRemoved = () => { if (!done && session.getSnapshot().removed) removed() }
        offSession = session.subscribe(checkRemoved)
        if (done) { offSession(); return }
        checkRemoved()
        if (done) return

        const prompt = buildPredictionPrompt(text, requestId)
        renew()
        update({ phase: 'sending' })
        if (done) return
        dedicated.submittedEvent = text
        submission = session.beginSubmission({ mode: 'queue', text: prompt, attachments: [], onAccept: accept })
        if (done) {
          if (!accepted) submission?.abandon?.()
          return
        }
        if (typeof submission?.requestId !== 'string' || !submission.requestId) {
          fail('EP_SESSION', '未能建立本次发送标识。')
          return
        }
        const reply = await session.prompt([{ type: 'text', text: prompt }], 'queue', owned.signal, submission.requestId)
        if (done || accepted) return
        if (reply?.ok && reply.value?.accepted === true) accept()
        else fail('EP_SESSION_SEND', reply?.error?.message || '宿主未接受本次预测任务。')
      } catch (error) {
        if (!done && !accepted) {
          const reason = error?.message || '连接执行会话失败。'
          const message = /agent-preset\/not-found|Unknown agent preset/i.test(reason)
            ? '桌面尚未加载「事件影响研究」预设。请在插件管理中重新加载事件预测后重试。'
            : reason
          fail(submission ? 'EP_SESSION_SEND' : 'EP_SESSION', message)
        }
      }
    }

    void submit()
    return receipt.promise
  }

  return {
    send,
    // Rerun stage 3 only, reusing the frozen scan and five lenses of the failed run.
    rerunSynthesis() {
      const resume = state.synthesisResume
      if (disposed || active || !resume || state.phase !== 'error') return Promise.resolve(false)
      if (now() > (resume.expiresAt ?? 0)) {
        update({ synthesisResume: null, error: '中间结果已过期，无法只重跑主裁决，请重新开始预测。' })
        return Promise.resolve(false)
      }
      return send(resume.event, { multiAgent: true, userThesis: resume.thesis, skipConfirmation: true, resume })
    },
    confirmScan() {
      return Boolean(active?.confirmScan?.())
    },
    returnToEdit() {
      if (!active?.returnToEdit) return false
      active.returnToEdit()
      return true
    },
    cancel() {
      if (!active) return false
      active.cancel()
      return true
    },
    reset() {
      if (disposed || active) return false
      dedicated = null
      update({ ...blank })
      return true
    },
    getSnapshot: () => state,
    subscribe(listener) {
      if (!disposed) listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose() {
      if (disposed) return
      disposed = true
      offCatalog?.()
      active?.cancel()
      listeners.clear()
    },
  }
}
