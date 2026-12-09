import { createHash, randomUUID } from 'node:crypto'
import { SlError } from './errors.js'
import { companyImpactPassages } from '../shared/impact-periods.js'
import { requiresDeepDeduction } from '../shared/logic-review.js'
import { requiresImpactHorizons } from '../shared/perspective-reasoning.js'
import { requiresPerspectiveCritique } from '../shared/perspective-critique.js'
import { mergePerspectivePatch } from '../shared/contract.js'

const editable = new Set(['summary', 'perspectives', 'bullish', 'bearish', 'scenarioCandidates', 'premiseAudit', 'userThesis', 'lowConfidence', 'falsifiers', 'openQuestions', 'verificationPlan', 'dataGaps', 'disclaimers', 'factChecks'])
const fail = message => { throw new SlError('EP_REVIEW', message) }

function keyOf(report, enforceCapacity = true) {
  const raw = JSON.stringify(report, (_key, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    }
    return value
  })
  if (enforceCapacity && Buffer.byteLength(raw) > 768 * 1024) fail('报告超过临时复核容量；请精简重复文字和附加内容。')
  return createHash('sha256').update(raw).digest('hex')
}

function prompts(report) {
  const isDeep = requiresDeepDeduction(report.request_id)
  const rows = [...report.bullish, ...report.bearish]
  if (isDeep) {
    const tickers = rows.map(row => row.ticker + '（' + row.name + '）').join('、')
    return [
      {
        id: 'rankedExposures',
        prompt: '复核正式榜单上榜公司（' + (tickers || '当前上榜标的') + '）的直接敞口依据：请通过 logicReview.companyExposures（单家可用 exposureQuote / exposureAnchor）逐家提供题设原句或与本轮已核披露（scope=exposure）共有的具体地区/产品/客户锚点；若某家缺乏公司级敞口实证，请将其从 bullish/bearish 移入 changes.scenarioCandidates。',
      },
      {
        id: 'netTest',
        prompt: '针对上榜公司，哪项经营指标与事件前基期或未受影响同业对照能检验净效应？请核实实际成交价、销量、履约确认条件与新增成本，不把行业涨价或新签意向直接等同于当期收入或净利改善。',
      },
      {
        id: 'recoveryAndCarryover',
        prompt: '区分冲击持续时长、预定复查节点与经营恢复用时（无披露原文时 recoveryBasis 填 unknown），并分别说明窗口内已实现损益与后续可能回补或递延的累计净结果 carryover。',
      },
      {
        id: 'samePremiseFalsifier',
        prompt: '在原题前提保持不变的情况下，给出足以推翻上榜公司净方向判断的可观测经营反例 samePremiseFalsifier。',
      },
    ]
  }
  const sections = [
    ['摘要', report.summary.overall],
    ['置信理由', report.summary.confidenceRationale],
    ...rows.map(row => [row.ticker + '传导', row.mechanism]),
    ['核验卡', report.verificationPlan?.overturn],
    ...report.falsifiers.map(value => ['失效条件', value]),
    ...report.perspectives.map(p => [p.title, p.narrative]),
    ...report.perspectives.flatMap(p=>[[p.title+'争点',p.critique?.question],
      [p.title+'支持观察',p.critique?.ifConfirmed],[p.title+'反向观察',p.critique?.ifRefuted]]),
    ...report.perspectives.flatMap(p => (p.companyImpacts ?? []).flatMap(row => companyImpactPassages(row)
      .map(([field,value]) => [p.title + ' · ' + row.ticker + ' · ' + field, value]))),
  ]
  const passages = sections.flatMap(([label, text]) => typeof text === 'string' ?
    text.split(/[。；！？\n]/u).map(text => ({ label, text: text.trim() })).filter(p => p.text) : [])
  function excerpt(regex, fallback, preferred = passages) {
    const passage = preferred.find(p => regex.test(p.text)) ?? fallback
    if (!passage) return ''
    const at = Math.max(0, passage.text.search(regex) - 32)
    return '请复核' + passage.label + '中“' + (at ? '…' : '') + passage.text.slice(at, at + 108) +
      (passage.text.length > at + 108 ? '…' : '') + '”。'
  }
  const counter = passages.find(p => p.label === '核验卡' || p.label === '失效条件')
  const netJump = /净影响.{0,8}(?:转正|转负)|(?:改为|转为|翻转为|转向)[^，。；]{0,25}(?:利好|利空|正面|负面)|(?:作为供给方|反而)受益/u
  const terminal = /(?:接近|趋近于?|趋于|几乎|基本)?归零|(?:趋近于|趋于|接近|趋)零|可以忽略/u
  const net = passages.some(p => netJump.test(p.text)) ? netJump : /净影响|净利|利好|小幅利空|受益|收入增长|实现替代|承接订单/u
  const cumulative = passages.some(p => terminal.test(p.text)) ? terminal : /累计|脉冲式|影响有限|基本消退/u
  return [
    ...(requiresPerspectiveCritique(report.request_id) ? [{id:'criticalLenses',prompt:
      '复核五个视角是否各自展开了有血有肉、不可互换的推演：政治关注决定权与合规/博弈代价，产业链关注供需瓶颈、替代成本与利润再分配，历史拆解周期演变与结构差异，非主流检验二阶预期差与统计/渠道盲区，反方提出最硬对冲与反证。若任一视角偏干瘪或互相重复，通过 changes.perspectives 提交 {id, narrative?, reasoning?, critique?}，只写要改的字段，未写字段宿主沿用原稿；五个视角都合格时不要提交 changes.perspectives。'}] : []),
    ...(requiresImpactHorizons(report.request_id) ? [{id:'companyHorizons',prompt:
      '逐家公司复核短（1–90天）与中长（91–365天）两期研判是否足够详尽具体：是否覆盖了上中下游关键代表公司（通常 4–8 家），写清主营敞口、量价与毛利弹性、履约时滞、对冲缓冲及可核验指标 watch？指数有本轮披露依据时是否附上了 citations？完善时通过 changes.perspectives 按 id 只提交该视角的 companyImpacts（及确需改动的字段），未写字段宿主沿用原稿。'}] : []),
    { id: 'netTest', prompt: excerpt(net, passages[0]) +
      '哪项证据把行业变化传到公司的合并经营结果？逐项核实实际单价、可售数量、履约及新增成本。全国业务规模不能证明当地可增量承接，公司总量平稳也可能掩盖局部损失。用事件前已完整结束的基期或未受影响的同期业务作对照；尚待发布的记录标为待查。' },
    { id: 'recoveryTest', prompt: excerpt(/(?:[0-9一二三四五六七八九十两]+[–—~～至到-]?)\s*(?:周|天|个月)内|需(?:要)?数月验证|消退|恢复正常|收敛|快速回补/u) +
      '将事件时长、预定复查日与经营恢复时长分开；拟定恢复时长须有本轮可定位且匹配的依据，没有则改成下一次观察条件。' },
    { id: 'carryover', prompt: excerpt(cumulative, passages[0]) +
      '区分窗口末端的变化与整段累计结果。总量或同业差异不显著，仅说明目前未辨认出影响；请查分部对冲、计量精度和其他共同变化。把已发生、可能补回的量和观察办法分别写清。' },
    { id: 'samePremiseFalsifier', prompt: excerpt(/若|如果|一旦|推翻/u, counter ?? passages.at(-1), passages.filter(p => p.label === '核验卡' || p.label === '失效条件')) +
      '提出一项在原题所有前提仍成立时可以推翻核心判断的观察，说明如何排除另一解释；改变事件前提或引入新冲击请另列为情景更新。' },
  ]
}

export function createReportReview({ now = Date.now, ticket = randomUUID, capacity = 32, ttlMs = 30 * 60000 } = {}) {
  const entries = new Map()
  function discard(key) {
    const entry = entries.get(key)
    if (entry) clearTimeout(entry.timer)
    entries.delete(key)
  }
  function requestKey(result, exec) {
    const session = exec?.agent?.id
    if (typeof session !== 'string' || !session.trim()) fail('宿主未提供当前执行会话，无法签发或验证复核票据。')
    const time = now()
    for (const [key, entry] of entries) if (entry.expires <= time) discard(key)
    return JSON.stringify([session, result.request_id])
  }

  function requireEntry(result, exec) {
    const entry = entries.get(requestKey(result, exec))
    if (!entry || typeof result.logicReview?.ticket !== 'string' || entry.receipt.reviewTicket !== result.logicReview.ticket) {
      fail('当前会话/请求没有这张有效复核票据；请以原事件和请求号重新提交不含 logicReview 的完整草稿，取得票据后再复核。')
    }
    if (entry.draft.event !== result.event) fail('复核稿必须保留原草稿的事件原文及资料截至日。')
    return entry
  }

  function invalidRevision(entry, input, exec, code, message, problems = [message]) {
    if (entry.unresolved) return structuredClone(entry.unresolved)
    if (entry.final) fail('本请求已有最终报告。')
    const callId = exec?.callId
    if (callId && entry.failedCalls.has(callId)) throw new SlError(code, message)
    if (callId) entry.failedCalls.add(callId)
    // Compare the actual submitted values, not the reconstructed full report.
    // A wording change is a fresh revision; a repeated delivery is handled above.
    const fingerprint = callId ? keyOf(input, false) : null
    const unchanged = fingerprint !== null && fingerprint === entry.previousFailedInput
    entry.previousFailedInput = fingerprint
    entry.attempts++
    const streaks = new Map()
    let repeated
    for (const problem of new Set(problems)) {
      const key = code + '|' + problem
      const count = (entry.streaks.get(key) ?? 0) + 1
      streaks.set(key, count)
      if (count >= 3 && !repeated) repeated = problem
    }
    entry.streaks = streaks
    if (!unchanged && !repeated && entry.attempts < 6) throw new SlError(code, message)
    const reason = (unchanged ? '连续2次提交了完全相同的未通过修订。' :
      repeated ? '连续3次修订仍有同一校验问题。' : '本次6次修订均未通过。') +
      '尚未解决：' + (repeated || problems[0] || message).slice(0, 380)
    const { request_id, reviewTicket, researchCutoff, reasoningProtocol } = entry.receipt
    const unresolvedProblems = [...new Set(problems)].map(p => String(p).trim().slice(0, 380)).filter(Boolean).slice(0, 8)
    const degraded = {
      event: entry.draft.event,
      perspectives: structuredClone(entry.draft.perspectives ?? []),
      scenarioCandidates: structuredClone(entry.draft.scenarioCandidates ?? []),
      lowConfidence: structuredClone(entry.draft.lowConfidence ?? []),
      dataGaps: structuredClone(entry.draft.dataGaps ?? []),
      macroRegime: entry.frozenScan?.macroRegime ? structuredClone(entry.frozenScan.macroRegime) : (entry.draft.macroRegime ?? null),
    }
    entry.unresolved = { ok:false, kind:'event-predict/unresolved@1', stage:'unresolved', reason,
      unresolvedProblems, degraded,
      request_id, reviewTicket, reasoningProtocol: reasoningProtocol || 'ep-r3', ...(researchCutoff && {researchCutoff}) }
    return structuredClone(entry.unresolved)
  }

  return {
    issue(result, exec, cutoff, frozenScan) {
      const key = requestKey(result, exec)
      const digest = keyOf(result)
      const existing = entries.get(key)
      if (existing) {
        if (existing.draftKey !== digest) fail('该请求已有草稿，请使用首次回执的票据提交修订。')
        return structuredClone(existing.unresolved ?? existing.receipt)
      }
      if (entries.size >= capacity) discard(entries.keys().next().value)
      const protocol = requiresDeepDeduction(result.request_id) ? 'ep-r4' : 'ep-r3'
      const receipt = { ok: false, stage: 'review', request_id: result.request_id, reasoningProtocol: protocol,
        reviewTicket: ticket(), questions: [...(frozenScan?.publicResearch ? [{id:'facts', prompt:'逐项对照原题、事实卡和各栏目：报道是否具名或匿名，计划是否已生效，争议的两方有无共用信源？去掉摘要、各视角、核验卡与已引原文相反或扩大的表述。'}] : []), ...prompts(result)], ...(cutoff ? { researchCutoff: cutoff } : {}) }
      const timer = setTimeout(() => discard(key), ttlMs)
      timer.unref?.()
      entries.set(key, { frozenScan, draft: structuredClone(result), draftKey: digest, receipt, expires: now() + ttlMs, timer,
        attempts: 0, failedCalls: new Set(), previousFailedInput: null, streaks: new Map() })
      return structuredClone(receipt)
    },
    prepare(input, exec) {
      const entry = requireEntry(input, exec)
      if (entry.unresolved) return { previous: structuredClone(entry.unresolved) }
      const invalidPatch = message => ({ previous: invalidRevision(entry, input, exec, 'EP_REVIEW', message) })
      const { changes: nestedChanges, ...logicReview } = input.logicReview
      const { changes: topChanges, ...submitted } = input
      if (nestedChanges !== undefined && topChanges !== undefined) return invalidPatch('检测到两处 changes，请仅保留一份修订清单。')
      const changes = nestedChanges === undefined ? topChanges : nestedChanges
      const complete = Object.keys(submitted).some(key => !['request_id', 'event', 'logicReview'].includes(key))
      if (changes !== undefined && (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
          Object.keys(changes).some(key => !editable.has(key)))) {
        return invalidPatch('changes 仅接受可编辑的报告顶层字段，每个字段提供完整新值。')
      }
      const base = complete ? submitted : entry.draft
      const result = { ...base, ...changes, logicReview }
      let lensChanges = changes?.perspectives
      if (lensChanges && typeof lensChanges === 'object' && !Array.isArray(lensChanges)) {
        const keyed = Object.entries(lensChanges)
        if (!keyed.length || keyed.some(([id, value]) => value?.id !== id)) {
          return invalidPatch('按视角名修订时，每项的键和完整视角内容中的 id 必须相同。')
        }
        lensChanges = keyed.map(([, value]) => value)
        result.perspectives = lensChanges
      }
      if (Array.isArray(lensChanges) && Array.isArray(base.perspectives)) {
        const byId = new Map(lensChanges.map(lens => [lens?.id, lens]))
        if (!byId.size || byId.size !== lensChanges.length ||
            [...byId.keys()].some(id => !base.perspectives.some(lens => lens?.id === id))) {
          return invalidPatch('局部视角修订需要至少一个原有视角的唯一 id，并只写要修改的字段。')
        }
        const empty = lensChanges.find(lens => !lens || Object.keys(lens).every(key => key === 'id' || key === 'title'))
        if (empty) return invalidPatch('视角格式错误：' + empty?.id + '（修订未包含任何内容字段）')
        // Merge each revision onto the draft lens so omitted fields (title/confidence/mechanisms…) are kept.
        result.perspectives = base.perspectives.map(lens => byId.has(lens?.id) ? mergePerspectivePatch(lens, byId.get(lens.id)) : lens)
      }
      let digest
      try { digest = keyOf(result) } catch (error) {
        if (error instanceof SlError && error.code === 'EP_REVIEW') return invalidPatch(error.message)
        throw error
      }
      if (entry.final && entry.finalKey !== digest) fail('这张票据已签收另一份最终报告；新判断需要新请求。')
      return { result, digest, frozenScan: entry.frozenScan, previous: entry.final && structuredClone(entry.final) }
    },
    reject(input, exec, code, message, problems) {
      return invalidRevision(requireEntry(input, exec), input, exec, code, message, problems)
    },
    finish(result, exec, digest, receipt) {
      const entry = requireEntry(result, exec)
      if (entry.unresolved) return structuredClone(entry.unresolved)
      if (entry.final && entry.finalKey !== digest) fail('本请求已有不同的最终报告。')
      entry.final ??= structuredClone(receipt)
      entry.finalKey = digest
      return structuredClone(entry.final)
    },
  }
}
