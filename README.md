<div align="center">

<img src="./icon.svg" alt="事件预测图标" width="72" height="72" />

# dsh-event-predict · 事件预测

**为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 打造的事件冲击与产业链因果推演插件：先冻结事实底稿，再通过「4+1 靶向红蓝对抗」输出可溯源的投研研报。**

[![简体中文](https://img.shields.io/badge/lang-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-843044.svg)](README.md) [![English](https://img.shields.io/badge/lang-English-34454f.svg)](README.en.md)
[![version](https://img.shields.io/badge/version-0.6.0-24604e.svg)](package.json) [![dsh](https://img.shields.io/badge/DSH-%3E%3D0.2.0%20%3C0.3.0-23313b.svg)](package.json) [![license](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)

</div>

---

## 这是什么？

`dsh-event-predict` 将通用聊天窗口扩展为独立的垂直投研工作台。在侧边栏「**事件预测**」中输入新闻或假设后，插件不会直接让大模型自由发散，而是通过三步严格把关的流水线完成分析：

1. **阶段 1 · 统一扫描、宏观水位冻结与题意确认**：本地扫描 **28 条产业链、199 个环节、191 条传导关系、1,671 只跨市场股票（A股/港股/美股/台股/韩股）**、按研究时点冻结 **宏观流动性水位快照（如 `2026-W48`）** 与 SEC 8-K 人事公告，并按 **80 家权威财经/监管出版物白名单** 联网核验公开报道。扫描完成后默认弹出 **「题意确认」卡** 供用户核对产业链、研究窗口、截至日与候选范围（可在设置中开启跳过确认）。
2. **阶段 2 · 「4+1 靶向红蓝对抗」独立推演**：前端编排多个隔离研究会话（上限 3 并发）。先由 **产业链、政治、历史、非主流** 四路专家结合冻结扫描与宏观水位摘要各自背靠背推演；待产业链与政治视角完成后，自动解锁 **反方挑刺官** 对其核心论点与选股进行靶向攻防；每家公司拆解 **短期（1–90 天）** 与 **中长期（91–365 天）** 影响。
3. **阶段 3 · 首席策略官前提裁决、榜单分级与终稿复核**：总策略官审查五路专家前提并实施 **「正式榜单 vs 情景推演区」分级**；当正式榜单（`bullish` / `bearish`）非空时，强制进入 `reviewTicket → logicReview → final` 上榜公司复核阶段，由代码确定性计算影响分、盈利桥区间与宏观水位顺逆风。

---

## 核心特性

- **隔离专用研究环境**：通过 [cordis.patch.yml](cordis.patch.yml) 注册独立预设 `event-predict-research`，仅开放 `event_predict_scan`、`event_predict_perspective`、`event_predict_result` 三个工具，与通用文件/命令工具完全隔离。
- **正式榜单硬护栏 vs 情景推演区分级（v0.6.0）**：
  - **正式榜单（`bullish` / `bearish`）**：严格限定在本轮扫描的 **24 家展示候选** 之内；允许空榜；中高置信度必须具备可定位的公司敞口披露（`scope: "exposure"`），纯条件强影响必须标注低置信；正式榜单非空时（含默认 `ep-r4` 多智能体路径）必须通过 `logicReview` 敞口锚点、恢复期断言与财务会计防跳步复核；支持附带结构化 **盈利桥（`earningsBridge`）** 假设与出处，由代码确定性计算营收与毛利变动区间。
  - **情景推演区（`scenarioCandidates`）**：承接全链扩展覆盖公司（24 家展示候选之外）或“传导逻辑清晰但尚缺公司级敞口披露”的观察标的；**不含数字 `score`**，在 UI 中明确标示「AI 初稿，未经证据复核，不进入榜单与命中统计」，不受正式榜单敞口复核护栏约束。
- **冻结宏观流动性水位与确定性顺逆风规则（v0.6.0）**：
  - 内置 `data/macro-regime/` 时点快照（种子期次 `2026-W48`，截至 `2026-11-27`，仅消费 `provenance === "real"` 实测字段），按 `asOf <= cutoff` 自动匹配时点并在超 10 天时标记 `stale: true`（早于最早快照时返回 `null` 并写入 `dataGaps`）；
  - 由纯函数代码将 **28 条产业链** 映射至成长/商品/价值红利/防御消费等风格及申万一级行业，确定性计算并覆盖每家公司的顺逆风（`tailwind` / `headwind` / `liquidity_suppressed` / `neutral`）、估值扩张上限（`0` / `p60` / `p80`，仅展示不反推股价）与事件前行业拥挤度（`crowdedBeforeEvent`）。
- **证据强弱与结论强弱同等醒目（v0.6.0 交互）**：
  - 公开检索零原文、正式榜单为空仅含情景区、或五视角均无 `documented` 直接证据时，首屏与首页卡片同步显示醒目琥珀色 **「假设情景推演」** 横幅；
  - 默认展示 **公司 × 视角短中长期矩阵**（同期限多空不一致自动高亮标注 **「视角分歧」**，点击单元格展开理由与引文，可一键切换卡片视图）；
  - 公司标签统一为 `▲/▼ + 公司名 + 强度档（强/中/弱）+ 证据等级（已披露/条件推断/缺证）+ 水位与拥挤图标`（数字分仅在详情表展示），支持本机 **红涨绿跌 / 绿涨红跌** 切换与 `Cmd/Ctrl + Enter` 快捷提交；
  - 复核未通过时降级保留已完成视角与情景区、列出「可补充的材料」并支持一键带回输入框（禁存历史）；历史记录区分 `tier: "evidence" | "scenario"`（仅正式榜单非空时自动入库）。
- **本地事务存档与事后复盘**：使用浏览器 `IndexedDB` + `BroadcastChannel` 多窗口同步保存最多 50 份研报（支持从早期 `localStorage` 自动迁移），内置 **经营事实复核** 账本与 **26 个归档窗口/手录市场表现核对**。

---

## 安装与启用

> 环境要求：**DeepSeek Harness `>=0.2.0 <0.3.0`**，**Node.js `>=22`**。仓库已预构建 [dist/client.js](dist/client.js) 与全部本地数据快照，安装即用，无需额外编译或构建授权。

### 方式一：通过 `dsh` CLI 从 GitHub 安装（推荐）

```sh
# 桌面端 profile
dsh plugin --profile desktop add github:mrxublue-a11y/dsh-event-predict

# 或 Web 端 profile
dsh plugin --profile web add github:mrxublue-a11y/dsh-event-predict
```

### 方式二：在 DeepSeek Harness 客户端内安装

1. 打开 DeepSeek Harness → **插件管理（Plugins）** → **添加插件（Add plugin）**；
2. 输入 `github:mrxublue-a11y/dsh-event-predict` 安装并启用；
3. 如桌面后端正在运行，建议完整退出并重新打开应用，确保主进程与界面同步加载最新预设与工具。

---

## 使用流程与界面展示

### 1. 输入事件或选择示例，实时查看 4+1 红蓝对抗进展
在左侧边栏点击 **「事件预测」**，粘贴新闻或点击内置 5 个典型示例（如 `BIS云算力新规`、`铜精矿紧缺减产` 等），点击 **「开始预测」** 后即可看到三步进度条、各路专家实时状态及阶段性一句话发现：

<img src="./docs/images/01-running-board.png" alt="事件输入与4+1红蓝对抗实时看板" width="100%" />

### 2. 首页卡片速览与本地历史记录
推演完成后自动存入本机历史，首页展示结构化摘要卡片与核心 **▲ 利好 / ▼ 利空** 公司胶囊，方便快速浏览或连续分析下一条事件：

<img src="./docs/images/02-home-card.png" alt="首页最新预测结果卡片与过往预测记录" width="100%" />

### 3. 研报首屏：策略总览、产业链图谱、前提裁决与用户纠偏
点开完整研报，首屏集中呈现多步因果裁决、可点击跳转的核心标的胶囊、可展开的树状产业链图谱与关系出处、优先核验问题、总策略官对五路专家的逐项裁决，以及底部的 **「按我的判断继续推演」** 互动纠偏框：

<img src="./docs/images/03-detail-overview.png" alt="研报首屏总览、产业链图谱、前提裁决与用户纠偏入口" width="100%" />

### 4. 五视角结构化演绎与短/中长期分期分析
切换五视角导航标签或全部展开，每个视角均按 **核心判断 → 因果传导 → 定价权落点 → 何时看错** 拆解，并附正反验真清单与公司 **短期（1–90 天）/ 中长期（91–365 天）** 分期评估：

<img src="./docs/images/04-five-perspectives.png" alt="五视角结构化演绎与短中长期分期公司影响" width="100%" />

### 5. 按个股横向聚合研判与多空筛选
在 **「相关个股深度研判」** 区域按全部、▲只看利好、▼只看利空筛选标的，横向对比各视角对同一家公司的壁垒、定价权及情景股价空间判断，底部还可继续展开多空榜单与事后复盘面板：

<img src="./docs/images/05-company-synthesis.png" alt="相关个股深度研判聚合卡片与筛选工具栏" width="100%" />

---

## 可选配置

如需为联网核验扩展可信出版物域名白名单，可在你的 DSH profile `cordis.patch.yml` 中覆盖 `event-predict` 条目的 `trustedPublishers`：

```yaml
- id: event-predict
  name: 'dsh-event-predict'
  config:
    trustedPublishers:
      - host: example.com
        name: Example Financial Press
```

> 仅支持填写明确域名与出版方名称；内网及保留后缀域名会被自动忽略。

---

## 数据范围与边界说明

- **本地产业链宇宙**（[data/coverage-manifest.json](data/coverage-manifest.json)）：截至 `2026-11-27` 收录 **28 条产业链、199 个环节、191 条模板关系边、1,671 只去重证券（CN/HK/US/TW/KR）**、59 个实体别名、8 类外生事件本体、7 个历史先例与 SEC 8-K 治理披露快照。
- **宏观水位快照**（[data/macro-regime/2026-W48.json](data/macro-regime/2026-W48.json)）：收录截至 `2026-11-27` 的五维流动性打分、美元/人民币利率与流动性指标、主导冲击、申万一级行业涨跌与分位、北向行业权重及铜/原油/黄金供需库存实测快照（全部 `provenance: "real"`）。
- **情景分析边界**：报告中的影响分（`-100 ~ +100`）、盈利桥营收/毛利变动区间、估值倍数扩张上限与顺逆风判断均由代码依据冻结材料与明示假设确定性计算，**不构成投资建议**，也不反推目标股价。

---

## 目录结构与本地测试

```text
├── cordis.patch.yml          # DSH 组合包配置层与隔离研究预设声明
├── index.js                  # Host 插件入口
├── package.json              # Bundle 与 Client 清单
├── data/                     # 预打包产业链、公司覆盖、别名、先例与行情源快照
├── dist/client.js            # 预构建的浏览器端插件包
├── docs/                     # 契约说明、详情页文档与 README 展示截图
├── locale/                   # 中英文显示元数据
├── preview/                  # 离线单文件报告预览示例
├── scripts/                  # Client 打包、市场案例生成与 KB 同步脚本
├── src/
│   ├── client/               # React 面板 UI、4+1 编排器、IndexedDB 历史与复盘视图
│   ├── core/                 # 确定性事件扫描、实体识别与人事披露检索
│   ├── host/                 # 三大工具注册、联网信源核验、快照与逻辑/事实审计
│   └── shared/               # Host 与 Client 共享契约、防跳步校验与合同毛利算术
└── test/                     # 29 个测试套件（共 298 项自动化测试）
```

运行全量本地构建与测试：

```sh
npm test
```

预期末行输出 `✓ all green`（当前 298 项测试全部通过）。

---

## License

[MIT](LICENSE)
