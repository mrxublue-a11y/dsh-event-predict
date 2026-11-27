<div align="center">

<img src="./icon.svg" alt="事件预测图标" width="72" height="72" />

# dsh-event-predict · 事件预测

**为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 打造的事件冲击与产业链因果推演插件：先冻结事实底稿，再通过「4+1 靶向红蓝对抗」输出可溯源的投研研报。**

[![简体中文](https://img.shields.io/badge/lang-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-843044.svg)](README.md) [![English](https://img.shields.io/badge/lang-English-34454f.svg)](README.en.md)
[![version](https://img.shields.io/badge/version-0.5.5-24604e.svg)](package.json) [![dsh](https://img.shields.io/badge/DSH-%3E%3D0.2.0%20%3C0.3.0-23313b.svg)](package.json) [![license](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)

</div>

---

## 这是什么？

`dsh-event-predict` 将通用聊天窗口扩展为独立的垂直投研工作台。在侧边栏「**事件预测**」中输入新闻或假设后，插件不会直接让大模型自由发散，而是通过三步严格把关的流水线完成分析：

1. **阶段 1 · 统一扫描与证据冻结**：本地扫描 **28 条产业链、199 个环节、191 条传导关系、1,671 只跨市场股票（A股/港股/美股/台股/韩股）** 与 SEC 8-K 人事公告，并按 **80 家权威财经/监管出版物白名单** 联网核验公开报道，冻结本轮可用证据底稿。
2. **阶段 2 · 「4+1 靶向红蓝对抗」独立推演**：前端编排多个隔离研究会话（上限 3 并发）。先由 **产业链、政治、历史、非主流** 四路专家各自背靠背推演；待产业链与政治视角完成后，自动解锁 **反方挑刺官** 对其核心论点与选股进行靶向攻防；每家公司拆解 **短期（1–90 天）** 与 **中长期（91–365 天）** 影响。
3. **阶段 3 · 首席策略官前提裁决与红线校验**：总策略官对五路专家（以及用户主动输入的反驳前提）逐项给出 `采纳并深化 / 部分采纳并修正 / 纠偏重构` 裁决，输出含壁垒分析与情景股价空间的榜单；Host 端用代码强制校验引文归属、历史截至日（Point-in-Time）及财务/会计推理边界，不合格即打回重写。

---

## 核心特性

- **隔离专用研究环境**：通过 [cordis.patch.yml](cordis.patch.yml) 注册独立预设 `event-predict-research`，仅开放 `event_predict_scan`、`event_predict_perspective`、`event_predict_result` 三个工具，与通用文件/命令工具完全隔离。
- **反幻觉与逻辑防跳步护栏**：
  - 禁止未证实的阴谋论或小道消息进入 `bullish` / `bearish` 榜单；
  - 自动拦截“新订单/合同负债直接当成当期收入”“行业涨价直接外推公司净利大增”“总量平稳等同累计影响归零”“单笔合同毛利外推集团净利上限”“无依据猜测恢复周数”等跳步推理；
  - 支持 `资料截至日：YYYY-MM-DD` 历史回看模式，同步过滤本地披露、图谱边、网页版本与行情数据日期，防止事后诸葛亮。
- **人机协同交互体验**：
  - **实时进展与一句话先睹为快**：运行中即展示 4+1 看板与已完成专家的核心一句话结论；
  - **按你的判断继续推演**：阅读报告后可输入自己的相反观点或纠偏前提，让整支团队围绕新前提重推并接受审视；
  - **即时单笔合同毛利核算**：输入无歧义的单笔合同不含税收入与对应营业成本，无需等待大模型即可秒算毛利与会计边界。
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
- **情景分析边界**：报告中的影响分（`-100 ~ +100`）、置信度与情景空间推演均基于已获取材料与设定前提，**不构成投资建议**，也不替代市场定价或实时交易校验。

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
└── test/                     # 28 个测试套件（共 283 项自动化测试）
```

运行全量本地构建与测试：

```sh
npm test
```

预期末行输出 `✓ all green`（当前 283 项测试全部通过）。

---

## License

[MIT](LICENSE)
