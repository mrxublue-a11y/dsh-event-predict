# 事件预测插件 · 实施契约（冻结）

本文件是 Host 与 Client 的唯一共享缝，子代理只能阅读，不能改写；`src/shared/contract.js` 是它的代码化版本。

## 已定决策

- 新独立插件，名称显示为「事件预测」，包名 `dsh-event-predict`，不挂在 stock-lab 下。
- 公司宇宙复用现有数据：从 `../stock-lab/kb` 拷贝 27 链 / 覆盖数据 / 别名 / 政策 / 历史案例 / 事件类型 / 专家视角到本插件 `data/`，由 `scripts/sync-data.mjs` 刷新。
- 输出为单次结构化结果，不进入判断评审/推演/结算闭环。历史保存在客户端 localStorage。
- 固定五视角：政治、产业链、历史回顾、阴谋论/非主流、反方证伪。阴谋论只进 `lowConfidence`，不进入公司排序。

## 目录边界

- Host 子代理：`src/host/**`、`src/core/**`、`test/host.test.mjs`、`scripts/sync-data.mjs`（已存在，可改）。
- Client 子代理：`src/client/**`、`scripts/build-client.mjs`、`dist/client.js`、`test/client.test.mjs`、`test/run.mjs`（run.mjs 是汇总入口，可由任一子代理只创建一次；Host 子代理建 run.mjs 时只 require host.test，Client 子代理再补 client.test）。
- 双方都不改：`package.json`、`index.js`、`cordis.patch.yml`、`locale/**`、`icon.svg`、`docs/**`、`data/**`、`src/shared/contract.js`。

## Host 工具

### `event_predict_scan`

- 参数：`{ event: string(1..4000), request_id?: string }`。
- 只做确定性本地匹配，不调 AI。读取 `data/chains/index.json`、`data/chains/<id>.json`、`data/coverage/<id>.json`、`data/aliases.json`。
- 返回：（见 `src/shared/contract.js` 的 `SCAN_META_KIND`）`{ kind: 'event-predict/scan@1', industries: [...], nodes: [...], companies: [...], totals: {...}, missing: [...] }`
- 公司字段至少含 ticker/name/market/industry/segment/nodeId/level/basis；不返回重复 ticker。
- 实现可参考 stock-lab：`src/core/graph/chains.js`、`coverage.js`、`index.js`，`src/host/services/graph.js`、`kb.js`；只复制所需纯逻辑，不 import 任何 DSH 包。

### `event_predict_result`

- 参数：完整结果对象，必须含 `request_id`（1..96，`[A-Za-z0-9_-]+`）。
- 校验顺序：
  1. `validateResult(result)`。
  2. 在内部用 `event_predict_scan` 逻辑按事件扫描出公司宇宙，用 `validateCompanyUniverse(result, universeTickers)` 校验：排序中的每个 ticker 必须在宇宙中，或者 `needsVerify:true` 且带 `verifyReason`。
  3. 不通过则返回错误码并拒绝写回执。
- 通过后返回工具输出（`{ ok: true, request_id }`）并通过 `output.presentationMeta` 写 `kind: 'event-predict/result@1'` 的精简结果（去掉 request_id 以外的敏感/超长字段，保留五个视角、bullish、bearish、lowConfidence、falsifiers、openQuestions、dataGaps、disclaimers）。Client 通过会话事件读取该 meta 渲染。
- 本版不要求落盘；历史由客户端 localStorage 保存。

## Client 面板

- 侧栏入口 id/key 均为 `event-predict`，标题「事件预测」。
- 输入：事件文本框 + 3 个可点击示例；按钮「开始预测」；运行中显示排队/运行状态与取消。
- 会话：首次 `ctx.sessions.create({ sessionId })`（专用 ID 前缀 `session-event-predict-`），之后 `retain/queue/prompt` 同一会话；参阅 stock-lab `src/client/panel/research-conversation.js` 与 `bridge/tool-bridge.js`、`stock-lab-ui/session-bridge-audit.md`。
- 发送 `buildPredictionPrompt(event, requestId)` 生成的 prompt。订阅 `tool/call` 与 `tool/result`，按 `request_id`、工具名 `event_predict_result`、callId 关联，读取 meta（`RESULT_META_KIND`），验证后才渲染。
- 结果页：总体摘要卡；五视角折叠卡（阴谋论明确标「未证实，不进入公司排序」）；利好公司表（按 score 降序）与利空公司表（按 score 升序，最负在前）；失效条件/待核验/数据缺口；复制与存历史清空重来。
- 历史：localStorage key `HISTORY_STORAGE_KEY`，条目包含 id/createAt/event/overall/topBull/topBear/bullishCount/bearishCount/perspectiveTitles。点击可回看完整结果。
- 视觉：金融严谨、深碳主题 + 红 #FF2436 作负/主色，数字等宽，缺数据显式「—」；不写全局样式。

## 验收

- `npm test` 全绿，末行 `✓ all green`；pretest 自动构建 dist/client.js。
- Host 测试至少覆盖：scan 命中/未命中/去重/不虚构；result 接受合法、拒绝非宇宙公司、拒绝阴谋论进排序、拒绝缺 request_id。
- Client 测试至少覆盖：会话发送 prompt、按 request_id 关联合法 meta、拒绝无效 meta、localStorage 历史读写、核心渲染存在（React/esbuild fixture 风格可参考 stock-lab 测试）。

## 骨架校验补充（2026-11-26）

本节只补齐现有契约，不替换上述原文。当前任务的写入范围以用户指令为准：仅骨架、docs、src/shared、src/host/dsl.js、src/host/errors.js、scripts/sync-data.mjs、data；不修改 src/client、src/core、src/host/tools、test，也不修改 stock-lab 系列目录。上述历史子代理分工不扩展本次授权范围。

### 标识与提交外层

- `PLUGIN_NAME = 'dsh-event-predict'`，Host 导出同名；`PANEL_ID = PANEL_KEY = 'event-predict'`，`PANEL_TITLE = '事件预测'`。
- `SCAN_TOOL = 'event_predict_scan'`，`SCAN_META_KIND = 'event-predict/scan@1'`。
- `RESULT_TOOL = 'event_predict_result'`，`RESULT_META_KIND = 'event-predict/result@1'`。
- `HISTORY_STORAGE_KEY = 'event-predict.history.v1'`。
- 提交参数固定为 `event_predict_result({ result: { request_id, event, summary, perspectives, bullish, bearish, lowConfidence, falsifiers, openQuestions, dataGaps, disclaimers } })`；`request_id` 属于内部 result，不能平铺在工具参数外层。

### 结果字段 schema

所有下表字段必须出现在 result 中，数组没有条目时传 `[]`，不省略、不传 `null`。长度均按 JavaScript 字符串 length 计算；完整校验以 `validateResult` 为准。

| 字段 | 结构与约束 |
| --- | --- |
| request_id | 1..96 字符，匹配 `[A-Za-z0-9_-]+` |
| event | 1..4000 字符事件原文 |
| summary | `{ overall: string(1..2000), horizonDays: integer(30..183), confidence: 'high'/'medium'/'low' }` |
| perspectives | 恰好五项，id 不重复：politics / industry / history / conspiracy / adversarial；每项含 id、title(1..40)、narrative(1..2000)、confidence，可含 mechanisms（最多 8 条，单条 1..300）及 affectedTickers（最多 20 个） |
| bullish / bearish | 各最多 50 个公司条目；必含 ticker、name、direction、score、mechanism，可含 market、industry、segment、watch、perspectives、needsVerify、verifyReason。bullish：direction=bull、0 < score <= 100，score 降序；bearish：direction=bear、-100 <= score < 0，score 升序 |
| lowConfidence | 最多 10 项，每项 `{ assumption: string(1..400), why: string(1..300), watch: string(1..120), note: '未证实，不进入公司排序' }` |
| falsifiers / openQuestions / dataGaps / disclaimers | 各为最多 12 项的字符串数组，每条 1..300 字符 |

`buildPredictionPrompt(event, requestId)` 固定五视角规则并描述字段格式。conspiracy 视角保留标题与低置信度占位说明，具体猜测只写 lowConfidence，不提供公司影响列表或排序依据；公司排序条目引用 conspiracy 会被拒绝。最后必须调用上述 result 工具，request_id 原样放在 result 内。

### 数据快照与运行边界

- `scripts/sync-data.mjs` 从 `../stock-lab/kb` 只读复制 `chains/*.json`、`coverage/*.json`（排除 `*.pending.json`），其中包括 `coverage/listing-names.json`；根文件固定为 coverage-manifest.json、aliases.json、policy.json、event-types.json、event-precedents.json、lenses.json。
- 写入前校验来源 JSON、至少 27 条索引产业链及其正式覆盖；同步后清除本插件 coverage 目录中残留的 pending 文件。产业链 JSON 文件总数可多于正式产业链数，例如包含 index.json、upcoming 快照。
- `src/host/dsl.js` 导出 defineTool / validate / assertLossless；`src/host/errors.js` 导出 SlError，均只使用本插件或 Node 内置模块。
- 包内代码不 import stock-lab 或 `@deepseek-ai/*`，不启动子进程、不访问网络、不安装或修改 profile；配置中不写机器绝对路径。本次源码校验不代表插件已激活。

## 0.4.2 当前交互

冻结部分保留了初始接口。当前面板创建 `ep-r3-` 请求。扫描返回的实际候选限定了公司排序范围；两个方向都允许留空。五个视角分别记录已见证据、条件推断或证据缺口。

同一专用会话先交完整草稿。正式工具先返回 `stage=review`、`ok=false` 及针对草稿的复核问题。模型取得本轮票据后提交复核与必要的改写。终稿需要说明两条相反路径、比较基准、恢复时间的依据、累计影响，以及原情景内可观测的反证。会话、请求、事件原文、票据及历史资料截至日须匹配。面板只展示收到有效 `stage=final` 回执的终稿。对旧版已有报告继续使用生成时的协议读取。

公开报告保留核心推论。临时审稿票据仅用于该轮交互。用户手动保存的报告和后续复盘笔记在本机按事务写入，支持同时打开多个窗口。

### 0.4.3 的逐公司依据与未解决回执

多家公司排序使用 `logicReview.companyExposures`，按证券代码对应各自的题设原句或披露范围。完整引文及其所在分句需要肯定所指的经营敞口。单公司兼容之前的敞口字段。修订稿可只提供发生变化的视角，由稳定的视角标识匹配原稿；再校验完整报告。

同一票据连续三次仍有同一内容问题，或累计六次内容校验失败，工具会返回 `stage=unresolved` 与 `event-predict/unresolved@1`，其中载明尚未解决的问题。该票据关闭并可稳定重放。面板显示原因并结束等待。草稿、回合中的系统故障和错误票据均不计入上述修订次数。

0.4.5 对相邻两次、来自不同调用的完全相同无效修订提前终止。同一调用重放只计一次。插件专用会话收到终稿或未解决回执时，通过宿主提供的正式完成接口结束本轮。普通会话的生命周期由调用方管理。

## 0.4.6 的报告阅读与证据边界

当前安装版采用浅灰底、深墨色标题与暗红核验提示。报告先列经营净方向和观察窗口，提供原文、完整判断、优先核验、五个视角和复核入口。导航只移动当前面板的焦点。前文记载的深色主题与 localStorage 直写属于初版设计，本地报告和事后证据现在使用 IndexedDB 事务。

## 0.4.15 的人事披露

扫描可以返回 `governanceDisclosures`，逐条标明发行人、当事人、变动、生效日期、公开日期、事实、原文短引和原文链接。资料随插件发布。公司年报的业务章节仍用于核对业务范围。历史回看以人事文件的公开日期筛选。

研究会话以当次扫描取得的材料支持治理事实。最终回执保存该轮材料。公司经营影响仍须有相应的经营证据，用户已保存的历史报告按生成时的资料读取。

## 0.4.15 时记录的核验设计

核验以单条主张为单位。可采材料包括记者现场观察、具名当事人采访、记者取得并核对的文件、有关机构公告及其他能追溯的原始记录。可信媒体的原创报道可以独立支撑事实。逐条记录发布者、直接消息来源、获得信息的方式、原文依据、公开时间，以及材料支持的人物、地点、动作和范围。确认正式任命的生效日时可采用能核实的决议原文、授权当事人的明确陈述或报道中可靠披露的决定内容。现场目击只支持当时可见的情况。

报告保留新闻原有的确定程度和归属。具名发言人向媒体确认一项计划，可写成公司已确认的计划；匿名知情人称双方正在磋商，可注明媒体、直接知情程度及已获得的独立印证。后续是否签约、生效或产生经营影响须另行核验。转载沿用原报道的来源；不同媒体所引匿名人士的独立性无法判断时，在报告中说明。遇到否认、更正或撤稿，按公开时点列明各方说法、稿件变化和未决部分，保留历史版本。

验收包括：仅有原创现场报道时能确认所见事实；多家转载同一消息时只计一个来源；公司发言人在媒体上确认计划与计划实际执行分别呈现；一篇稿件更正后，历史回看仅展示当时已公开的版本。0.4.15 仅使用本地收录的人事披露，上述媒体检索与核验流程尚待实现。

## 0.5.0 公开报道与逐项核验

面板按本次勾选情况生成联网或本地请求。联网扫描通过宿主的搜索和原文读取服务检索公开词，可读取输入中直接提供的受支持原文网址。媒体来源、监管披露、本地图谱各自返回材料。图谱没有命中公司时仍执行新闻核验。普通请求用本次日期，历史请求逐篇核对公开日期和可用版本。公开网页没有足够的历史版本依据时，该网页不进入本次历史材料。

扫描回执上的 `publicResearch` 保存实际检索词、时间、状态、覆盖说明和取得的各篇原文短引。综合搜索无法执行时可查询路透社精选报道索引。该索引范围有限，索引命中后仍须读到原文。正式工具保留本次扫描回执，并用它校验本次报告；同一请求重试沿用已取得的材料。管理员可以在插件配置的 `trustedPublishers` 中以 `{host, name}` 登记额外公开出版物，每项只授权具体域名。扩展目录与内置来源遵循同一原文、归属、时间和引用要求。

新请求的 `factChecks` 分别标明“证据支持”“据来源报道”“来源说法有分歧”“尚缺证据”“题设假设”。有公开原文时至少须说明一份材料能支持什么或留下什么疑问。公开原文对应 S 编号，本地人事披露对应 G 编号。已支持的主张保留原语言的完整陈述；匿名说法、未决磋商和截断摘录保留报道归属。冲突项须列出不同原始出处的具体异议。系统可以识别部分明显的时态和否定冲突。跨语言、不同日期或匿名消息源是否独立仍需研究判断。经营净方向与公司入榜继续使用各自的经营证据规则。
