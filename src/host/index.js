import { fileURLToPath } from 'node:url'
import { attachScanContext, readScanContext, scanEvent } from '../core/scan.js'
import { buildIndustryMap, createScanSnapshots } from './industry-map.js'
import { makeTool as makeScanTool } from './tools/event_predict_scan.js'
import { makeTool as makeResultTool } from './tools/event_predict_result.js'
import { makeTool as makePerspectiveTool } from './tools/event_predict_perspective.js'
import { apply as applyResearchScope } from './research-scope.js'
import { researchPublicSources } from './public-sources.js'
import { SlError } from './errors.js'

export const name = 'event-predict'
export const inject = ['tools']

export function resolveDataDir(config = {}) {
  // v1 图谱快照固定读取插件包内 data/。config.dataDir 预留给未来非快照数据目录，
  // 但不得影响当前扫描，因此这里不读取它。
  void config
  return fileURLToPath(new URL('../../data/', import.meta.url))
}

export function createService(config = {}, getWeb = () => undefined) {
  const dataDir = resolveDataDir(config)
  const snapshots = createScanSnapshots({ ttlMs: 120 * 60000 })
  const inFlight = new Map()
  async function scanRequest(args, exec, publicMode) {
    let views, precedents
    const scan = await scanEvent(dataDir, args.event, (_result, selected, matchedPrecedents) => {
      views = selected
      precedents = matchedPrecedents
    })
    if (publicMode) {
      const query = args.public_query?.trim() || ''
      const sourceUrls = publicMode === 'web'
        ? (args.event.match(/https:\/\/[^\s，。；！？、（）"'<>\])]+/giu) || []).slice(0,3).map(url => url.replace(/[.,;!?]+$/u, ''))
        : []
      scan.publicResearch = publicMode === 'web' && query
        ? await researchPublicSources({ web: getWeb(), query, sourceUrls, trustedPublishers: config.trustedPublishers, cutoff: scan.researchCutoff,
          llmProvider: exec.agent.session?.requestContext?.()?.provider, signal: exec.signal })
        : { status: 'not-requested', query: '', searchedAt: new Date().toISOString(), documents: [],
          notes: [publicMode === 'local' ? '本轮选择仅用本地材料。' : '题设仅含假设，本轮未提交公开检索词。'] }
      if (scan.publicResearch.status !== 'not-requested') {
        scan.missing = scan.missing.map(line => line.replace('本次没有联网检索，仍需核对监管或公司公告。', '本轮公开报道的检索情况单列。'))
      }
    }
    const map = buildIndustryMap(args, scan, views)
    const context = { views, precedents }
    const ref = snapshots.capture(args, exec, scan, map, context)
    const out = ref ? { ...scan, industryMapRef: ref } : scan
    return attachScanContext(out, context)
  }
  return {
    snapshots,
    async scanForRequest(args, exec) {
      const mode = /^ep-r[34]-(web|local)-/.exec(args.request_id || '')?.[1]
      if (!mode) {
        if (!args.request_id || !exec?.agent?.id) return scanEvent(dataDir, args.event)
        return scanRequest(args, exec)
      }
      if (exec?.agent?.id !== 'session-event-predict-' + args.request_id) {
        throw new SlError('EP_SESSION', '资料检索须使用当前面板分配的会话和请求号。')
      }
      if (mode === 'web' && typeof args.public_query !== 'string') {
        throw new SlError('SL_ARGS', '请在 public_query 提交公开公司、人名、日期与事件关键词。纯假设且无需查外部事实时传空字符串。')
      }
      if (mode === 'web' && !args.public_query.trim() &&
          !/假设|假定|纯情景|假如|如果|倘若|(?:^|[\s，。：；])若|\b(?:suppose|hypothetical|assuming|what if)\b|^\s*if\b/iu.test(args.event)) {
        throw new SlError('SL_ARGS', '请用简短的公开检索词核对本题的新闻事实。')
      }
      if (mode === 'web' && args.public_query && (args.public_query.length > 160 ||
          /[\r\n@：:？?{}<>]|https?:|\b(?:\d[ -]?){10,}\b/iu.test(args.public_query))) {
        throw new SlError('SL_ARGS', '请只提交最多160字的公开检索词，省略网址、联系方式、账号及研究原文。')
      }
      const cached = snapshots.replay(args, exec)
      if (cached) return attachScanContext(cached.response, cached.context)
      const key = JSON.stringify([exec.agent.id, args.event])
      if (!inFlight.has(key)) {
        inFlight.set(key, scanRequest(args, exec, mode).finally(() => inFlight.delete(key)))
      }
      const shared = await inFlight.get(key)
      return attachScanContext(structuredClone(shared), readScanContext(shared))
    },
    dataDir,
    async scan(event) { return scanEvent(dataDir, event) },
    async universeTickers(event) {
      const result = await scanEvent(dataDir, event)
      return new Set(result.companies.map((c) => c.ticker.toUpperCase()))
    },
  }
}

export function apply(ctx, config = {}) {
  if (config.role === 'research-tool-scope') {
    // Compatibility with a previously loaded preset declaration.
    return applyResearchScope(ctx)
  }
  const service = createService(config, () => ctx.get?.('web'))
  ctx.tools.register(makeScanTool(service))
  ctx.tools.register(makeResultTool(service))
  ctx.tools.register(makePerspectiveTool(service))
}
