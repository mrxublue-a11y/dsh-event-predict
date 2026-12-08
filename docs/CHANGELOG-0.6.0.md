# Changelog · v0.6.0

发布日期：2026-12-08（基于 `v0.5.5` 迭代）

---

## 一、行为变化总览

### A. 恢复默认 `ep-r4`（4+1 多智能体）路径的证据护栏与榜单分级
1. **新增 `scenarioCandidates`（情景推演区）**：支持 `{ ticker, name, market, direction, mechanism, shockType, regimeNote, watch, perspectives }`，不含 `score`；UI 独立渲染为弱视觉权重的「情景推演 · AI 初稿，未经证据复核，不进入榜单与命中统计」分区。
2. **正式榜单范围收紧至 24 家展示候选**：`bullish` / `bearish` 仅接受本轮 `scan.candidates`（及非历史回看下的同发行人证券）；全链扩展覆盖公司（`expandScanUniverse(scan, true)` 扩展出的标的）仅允许进入 `scenarioCandidates`，放入正式榜单直接以 `EP_UNIVERSE` 拒收。
3. **移除 `contract.js` 中的 `!deep` 豁免**：`ep-r4` 正式榜单恢复与 `ep-r3` 相同的两项公司级硬校验——中/高方向置信必须附可定位的 `scope: "exposure"` 披露；强影响仅为条件推论时必须标 `confidence: "low"`。
4. **`ep-r4` 正式榜单非空时强制走复核流程**：`event_predict_result` 在 `ep-r4` 下若 `bullish` 或 `bearish` 非空，不再直接返回 `final`，而是签发 `stage: "review"` 与 `reviewTicket`，针对上榜公司执行 `logicReview` 敞口与逻辑复核后才签发 `final`（连续未解决上限沿用 `ep-r3`）；两榜皆空时直接 `final`。客户端编排器与会话控制器同步适配，复核阶段进度文案更新为「草稿已收到，正在复核上榜公司。」。

### B. Prompt 清理与去数字诱导
1. 全面清除 `src/shared/multi-agent.js` 与 `src/shared/contract.js` 中的示例涨跌幅区间（`+20%~+40%`、`-15%~-30%`、`+20%~+35%`、`-15%~-25%`）与示例分值（`score: 82` / `-72`）。
2. 删除「严禁 bullish/bearish 留空」「必须 3–5 家 + 1–3 家」「禁止动辄证据不足」「confidenceIndex 填 45..69」等强制凑榜指令，明确允许空榜，证据不足但逻辑清晰的标的引导放入 `scenarioCandidates`。
3. 清除高压措辞与 emoji（`🔥`、`⚖️`、「偷懒」「有血有肉」「一竿子推深」等），修正笔误（`房价/估值空间` → `股价/估值`、`重装从` → `从`），保留「短句、白话、不堆缩写」文风要求。
4. 新报告 Prompt 不再要求模型填写 `priceRange`（仅保留字段兼容旧报告回看），改为引导提交结构化 `earningsBridge` 与 `impactTier`，由宿主代码确定性计算所有分数与区间。

### C. 宏观流动性水位快照与确定性顺逆风规则
1. **新增 W48 实测种子快照**：新增 `data/macro-regime/index.json` 与 `data/macro-regime/2026-W48.json`（来源：《跨资产水桶流动性周报》2026-W48，截至 `2026-11-27`，全部字段带 `value / unit / pct5y / observedAt / provenance: "real" / source`）。
2. **时点安全加载（`src/core/macro-regime.js`）**：按 `asOf <= cutoff` 选取快照（无截至日取最新一期），距离截至日或参考日超过 10 天标记 `stale: true`；早于最早快照（如截至日 `2026-11-20`）时返回 `null` 并在扫描缺口中说明。`event_predict_scan` 与冻结快照保存 `macroRegime`，`event_predict_result` 将其写入 `presentationMeta`。
3. **28 链确定性规则引擎（`src/shared/regime-rules.js`）**：纯函数映射全部 28 条产业链至五类风格（`long_duration_growth` / `commodity` / `value_dividend` / `defensive_consumer` / `other`）及申万一级行业，严格跳过 `provenance !== "real"` 字段，计算并强制覆盖每家公司的 `regimeAlignment`（含商品链 `liquidity_suppressed`）、`multipleCap`（`0 | p60 | p80`，仅展示不反推股价）与 `crowdedBeforeEvent`。阶段 2 与阶段 3 Prompt 自动注入水位摘要。
4. **首屏宏观水位卡**：展示五项打分、主导冲击、快照日期与 `stale` 提示，支持展开全部指标与出处；旧报告无此字段时显示「本报告无水位快照」。

### D. 盈利桥（`src/shared/earnings-bridge.js`）
- 接收带出处的 `exposureShare`、`volumeChangePct`、`priceChangePct`、`passThrough` 及可选 `segmentMargin`；必需项完整且有出处时确定性计算 `deltaRevenuePct` 与 `deltaGrossProfitPct` 区间，缺项或缺出处时输出 `status: "incomplete"` 与 `missing` 清单，非法范围直接以 `RangeError` / `EP_VALIDATION` 拒绝。

### E & F0. 交互升级与文档统一
1. **阶段 1 题意确认卡**：扫描完成后默认暂停展示识别产业链与环节、窗口天数、截至日、是否假设题、候选数与未命中词；点击「确认并开始推演」才启动阶段 2，支持「修改原文」与本机持久化的「跳过确认」开关（默认关闭）。
2. **醒目琥珀色证据状态横幅**：公开检索零原文、正式榜单为空仅含情景区、或五视角均非 `documented` 时，报告顶部与首页卡片同步显示琥珀色「假设情景推演」横幅。
3. **首屏重排**：固定顺序为「证据状态横幅 → 一句话结论（首句 ≤40 字 + 阅读完整判断折叠）→ 四格指标（净方向 / 窗口 / 置信度 / 水位顺逆风）→ 宏观水位卡 → 正式榜单 → 情景推演区 → 优先核验」。
4. **公司标签与红绿配色切换**：标签改为 `▲/▼ + 公司名 + 强度档（强/中/弱，情景区不显示）+ 证据等级（已披露/条件推断/缺证）+ 顺逆风与拥挤图标`，数字分仅在详情表显示；本机支持「红涨绿跌 / 绿涨红跌」切换（警示统一改用琥珀色）；运行看板显示「紫金矿业 601899」格式。
5. **公司 × 视角矩阵**：默认展示 `政治 / 产业链 / 历史 / 反方 × 短期 / 中长期` 矩阵，同期限多空不一致整行高亮并标注「视角分歧」，点击单元格展开理由与引文，保留卡片视图切换；旧报告缺少 `companyImpacts` 时自动退回卡片视图且不报错。
6. **复核未通过降级展示与历史 `tier` 分级**：复核 `unresolved` 时保留已完成视角与情景区、标注「未通过终稿复核」、列出「可补充的材料」并提供「带回输入框」按钮，严禁存入历史；仅正式榜单非空时自动存历史，历史条目记录并展示 `tier: "evidence" | "scenario"`；支持 `Cmd/Ctrl + Enter` 提交；360 / 800 / 1280 宽度零横向溢出。
7. **文档统一**：`README.md`、`README.en.md`、`docs/DETAIL.md` 统一产业链数量为 **28 条**，补充正式榜单与情景区护栏边界及新契约说明。

---

## 二、被修改的旧测试断言及逐条原因

本版**未删除或弱化任何既有测试**（原有 283 项测试全部保留，新增 `test/v060.test.mjs` 15 项测试，总计 298 项）。以下 5 处既有测试中的断言因 v0.6.0 明确要求的行为变更而同步升级：

1. **`test/host-result.test.mjs` — `完整合法结果返回回执，展示元数据仅含契约字段`（原 L205–L207）**
   - **原断言**：`presentationMeta` 与输入 `expected` 逐字段 `deepEqual`（当时不存在 `macroRegime` 与公司行宏观水位字段）。
   - **新断言**：校验 `meta.macroRegime.snapshotId === '2026-W48'`，并校验 `bullish` / `bearish` 每行均包含宿主确定性注入的 `regimeAlignment`、`regimeReason`、`multipleCap`、`crowdedBeforeEvent`，同时继续严格断言 `privateMemo` 与伪造 `requestId` 别名被剥离。
   - **修改原因**：v0.6.0 要求 C2 与 C4 规定 `event_predict_result` 必须将冻结的 `macroRegime` 写入 `presentationMeta`，并由宿主代码计算注入公司行的顺逆风、估值倍数上限与拥挤标记。

2. **`test/host-result.test.mjs` — `已展示候选标记 needsVerify 并给出理由时接受并保留标记`（原 L224）**
   - **原断言**：`presentationMeta(...).bearish` 与未含宏观字段的 `result.bearish` 直接 `deepEqual`。
   - **新断言**：断言 `bearish` 在完整保留 `needsVerify: true` 与 `verifyReason` 的同时，携带宿主注入的 `regimeAlignment: 'tailwind'`、`regimeReason`、`multipleCap: 0`、`crowdedBeforeEvent: true`。
   - **修改原因**：v0.6.0 要求 C4 规定宿主必须在所有正式榜单行上注入确定性宏观水位字段。

3. **`test/integration.test.mjs` — `包入口注册 scan、result，客户端可读取同一请求的结果`（原 L110）**
   - **原断言**：`readResultMeta(meta, requestId).bearish` 与原始输入 `result.bearish` 直接 `deepEqual`。
   - **新断言**：断言 `view.macroRegime.snapshotId === '2026-W48'`，且 `view.bearish` 携带宿主根据冻结扫描注入的 `regimeAlignment`、`regimeReason`、`multipleCap` 与 `crowdedBeforeEvent`。
   - **修改原因**：v0.6.0 要求 C2/C4 与 `readResultMeta` 客户端元数据投影新增宏观水位字段透传。

4. **`test/multi-agent.test.mjs` — `多智能体 4+1 靶向红蓝对抗：严格并发 <= 3、先产业政治后反方、支持局部重试、主裁决交叉复核并产出正式报告`（原 L437–L488、L518–L525、L601）**
   - **原断言**：
     1）`controller.send(...)` 后不经确认直接启动阶段 2 并发视角会话；
     2）阶段 3 提交 `confidence: 'medium'` 且无 `scope: 'exposure'` 披露的正式榜单行，并期望单次调用直接返回 `stage: 'final'`；
     3）运行看板 `takeawaysSection` 包含带交易所后缀的原始代码 `002371.SZ`。
   - **新断言**：
     1）断言阶段 1 扫描完成后先停在 `phase === 'confirming'`，调用 `controller.confirmScan()` 后才启动阶段 2；
     2）为正式上榜候选附上本轮扫描真实 `issuer-disclosure`（`scope: 'exposure'`）与 `confidence: 'low'`，断言首次提交返回 `stage: 'review'`，再凭 `reviewTicket` 提交 `logicReview`（`exposureAnchor: '晶圆'`）后进入 `stage: 'final'`；
     3）断言运行看板显示公司名+去后缀代码格式 `北方华创 002371`。
   - **修改原因**：分别对应 v0.6.0 要求 F0.1（默认暂停题意确认）、要求 A（移除 `!deep` 豁免且 `ep-r4` 非空正式榜单必须走 `review → logicReview → final`）及要求 F0.6（运行看板格式改为「紫金矿业 601899」）。

5. **`test/multi-agent.test.mjs` — `ep-r4 深度推演支持扩展产业链标的、主策略师纠正视角结论，以及交互式用户判断分支回传`（原 L768–L817）**
   - **原断言**：将不在 24 家展示候选内的全链扩展公司 `extraCompany` 直接放入 `bullish`（`confidence: 'medium'`、无 `evidence`），并断言单次提交直接返回 `stage: 'final'` 且 `finalMeta.bullish[0].ticker === extraCompany.ticker`。
   - **新断言**：正式榜单 `bullish` / `bearish` 使用 24 家展示候选内具备真实披露锚点（`昇腾`）的证券并通过 `reviewTicket → logicReview → final` 复核，同时将全链扩展公司 `extraCompany` 放入 `scenarioCandidates`（不含 `score`），断言 `finalMeta.scenarioCandidates[0].ticker === extraCompany.ticker`。
   - **修改原因**：v0.5.5 的旧测试恰是验证当时绕过护栏的旧行为；v0.6.0 要求 A 明确规定全链扩展公司只能进 `scenarioCandidates` 不能进正式榜单，且正式榜单必须通过公司级校验与 `logicReview` 复核。
