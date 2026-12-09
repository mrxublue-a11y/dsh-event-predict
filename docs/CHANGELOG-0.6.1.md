# Changelog · v0.6.1

发布日期：2026-12-09（基于 `v0.6.0` 迭代）

---

## 一、修复：主裁决反复报「视角格式错误」

**现象**：DeepSeek Harness 中阶段 3 一直无法完成，最终提示「主裁决未能提交完整研报。主裁决草稿/终稿未通过：视角格式错误：politics；…industry；…history；…adversarial；…conspiracy」。

**原因**：阶段 3 提示词要求模型“充实 narrative、reasoning 与 critique”，模型据此为五个视角各提交只含这几个字段的对象；宿主在 `event_predict_result.js`（五个视角都带 narrative/critique/reasoning 时）和 `report-review.js`（复核阶段一次提交全部五个视角时）把这些对象**整体替换**冻结稿，`confidence`、`mechanisms`、`title` 随之丢失。报错只写视角 id，模型无法自我修正，三次重试全部失败。

**修复**：
1. 新增 `mergePerspectivePatch`（`src/shared/contract.js`）：修订按字段覆盖冻结稿，缺失、空值或格式不合法的字段沿用原值；草稿阶段与复核阶段统一使用。只含 `id` 的修订仍会退回。
2. 新增 `perspectiveFormatProblems`：「视角格式错误」附具体字段原因（如 `confidence 须为 high/medium/low`）。
3. 阶段 3 / 复核提示词改为“按 id 只写要改的字段”，默认不提交 `perspectives`，并写明字段格式；上次失败含「视角格式错误」时追加修正办法。
4. 冻结扫描快照有效期由 30 分钟延长到 120 分钟。

## 二、失败体验

1. **合成失败保留五视角**：五路分析完成后，阶段 3 的任何失败（校验、超时、会话中断）都会以「总结报告未生成」降级展示五个冻结视角，不能存入历史。
2. **只重跑主裁决**：新增 `session.rerunSynthesis()` 与面板按钮，复用同一 `requestId`、冻结扫描与五视角，只重跑阶段 3，并把上次失败原因作为修正提示。已进入复核时沿用复核票据。有效期取冻结快照（约 115 分钟）与复核票据（约 28 分钟）中较早者。
3. **白话报错**：新增 `src/client/panel/error-copy.js`，按错误类型给出标题与下一步；原始信息折叠为「技术详情」，可复制（含错误代码与请求号）。`humanizeTurnError` 不再用笼统文案替换原因。

## 三、股价推测护栏

1. 分析师提示词改为“估值只做定性描述”，明确禁止股价空间与估值倍数区间。
2. 宿主丢弃模型提交的 `priceRange`；旧报告中的该字段保留并标为「旧版·模型推测·未核」。
3. 新增 `src/shared/price-claims.js`：摘要、视角正文、机制、壁垒与公司理由中的股价/估值目标标注「模型推测·未核」；不误标商品价格与经营数据。
4. 分期理由含具体经营数字但未附引文时显示「数字未附出处」。

## 四、指标与配色统一

1. 新增 `src/shared/metric-labels.js`，全站只用两个指标：
   - **影响强度**：强/中/弱；−100～+100 分数仅在公司明细表显示。
   - **证据支持度**：高/中/低；分期限 0–100。
   原「把握高/中、参考级」「经营判断置信度」「置信度」「方向置信度」「信心指数」「影响分」「强度」全部替换；报告首屏增加两个指标的说明。个股卡片不再直接显示数字分。
2. 新增状态色 `--ep-ok`（深青），用于完成、已核实、已采纳等状态；输入错误改为琥珀色。`--ep-red` / `--ep-green` 只用于涨跌方向。
3. 视角识别色：产业链改为靛蓝，反方改为炭灰，非主流改为灰色。

## 五、测试

- 新增 `test/price-claims.test.mjs`、`test/error-copy.test.mjs`、`test/metric-labels.test.mjs`。
- 因行为变更更新的断言：
  - `multi-agent.test.mjs`：不再断言 `priceRange` 保留展示；若存在须标为模型推测。
  - `client-ui.test.mjs`：错误区断言白话标题 + 技术详情 + 原始信息；6 处旧指标文案改为新文案；`表格对乱序输入按分数排为利好降序、利空升序，空字段显示 —`（L281）改为从明细表末列「影响强度」单元格的 `<span>` 读取数字分并同步核验 `强/弱` 强度档（因末列由纯数字改为 `强/中/弱 + 数字分`）。
- 构建补充：`scripts/build-client.mjs` 的 `sharedFiles` 补充注册 `src/shared/metric-labels.js` 与 `src/shared/price-claims.js` 以打包 `dist/client.js`。
