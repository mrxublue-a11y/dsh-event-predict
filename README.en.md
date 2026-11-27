<div align="center">

<img src="./icon.svg" alt="Event Predict Icon" width="72" height="72" />

# dsh-event-predict

**An evidence-grounded industry-chain event impact research plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), powered by a `4+1` targeted red-blue multi-agent pipeline.**

[![简体中文](https://img.shields.io/badge/lang-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-843044.svg)](README.md) [![English](https://img.shields.io/badge/lang-English-34454f.svg)](README.en.md)
[![version](https://img.shields.io/badge/version-0.5.5-24604e.svg)](package.json) [![dsh](https://img.shields.io/badge/DSH-%3E%3D0.2.0%20%3C0.3.0-23313b.svg)](package.json) [![license](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)

</div>

---

## Overview

`dsh-event-predict` transforms the standard chat client into a dedicated vertical investment research workbench inside the **事件预测 (Event Predict)** sidebar panel. Instead of letting a single LLM improvise freely, it enforces a three-stage **evidence-first, multi-agent red-blue deduction** pipeline:

1. **Stage 1 · Unified Scan & Evidence Freeze**: Deterministically scans **28 industry chains, 199 segments, 191 template edges, 1,671 deduplicated tickers across CN/HK/US/TW/KR**, and local SEC Form 8-K governance disclosures, while optionally fetching live public articles from an **80-publisher authoritative domain whitelist**. The retrieved evidence and candidate universe are frozen in a session-bound snapshot.
2. **Stage 2 · `4+1` Targeted Red-Blue Deduction**: The client controller orchestrates isolated specialist sessions (up to 3 concurrent). Four specialists (**Industry**, **Politics**, **History**, and **Non-consensus / Conspiracy**) run independently first; once **Industry** and **Politics** finish, the **Adversarial Red-Team Agent** receives their claims and stock picks to challenge weak assumptions and trace counter-scenarios. Each stock is evaluated separately over **short-term (Days 1–90)** and **long-term (Days 91–365)** horizons.
3. **Stage 3 · Chief Strategist Premise Audit & Guardrails**: The coordinator session audits each specialist (and any user-submitted thesis override) with explicit `adopted` / `partially_adopted` / `corrected` rulings, synthesizes `bullish` and `bearish` rankings with competitive moat and scenario valuation ranges, and passes strict Host-side semantic, accounting, citation, and point-in-time (`researchCutoff`) checks before rendering.

---

## Key Features

- **Tool-Restricted Research Preset**: [cordis.patch.yml](cordis.patch.yml) registers an isolated `event-predict-research` preset restricted to `event_predict_scan`, `event_predict_perspective`, and `event_predict_result`—no shell or arbitrary filesystem access.
- **Code-Enforced Anti-Hallucination & Accounting Guardrails**:
  - Conspiracy / non-consensus hypotheses are isolated into `lowConfidence` and strictly barred from entering company rankings;
  - Rejects common analytical leaps such as equating new orders or contract liabilities with immediate revenue recognition, treating sector price hikes as guaranteed company net-profit gains, equating stable group totals with zero net impact, extrapolating single-contract gross profit as a group net-profit cap, or guessing unverified recovery durations;
  - Supports **Point-in-Time historical backtesting** via `资料截至日：YYYY-MM-DD`, filtering local disclosures, chain edges, web publication/modification dates, and market quote versions.
- **Interactive Human-in-the-Loop UX**:
  - **Live 4+1 Kanban & Early Takeaways**: Streams one-sentence specialist conclusions and affected tickers as each agent settles;
  - **Continue With Your Own Thesis**: Users can challenge any conclusion directly on the report page to trigger a re-run centered on their premise;
  - **Instant Zero-LLM Contract Gross Profit Calculator**: Automatically computes exact gross profit and accounting boundary reminders when an unambiguous single contract's ex-tax revenue and matching cost are entered.
- **Local Transaction Persistence & Post-Facto Review**: Stores up to 50 reports in `IndexedDB` with cross-window `BroadcastChannel` sync (auto-migrating legacy `localStorage` data), plus built-in **Operational Fact Follow-Up** ledgers and **26 archived / manual relative market return benchmarks**.

---

## Installation

> Requires **DeepSeek Harness `>=0.2.0 <0.3.0`** and **Node.js `>=22`**. Prebuilt [dist/client.js](dist/client.js) and local knowledge snapshots are committed in the repository—no build step or `allowBuilds` permission is needed.

### Install via `dsh` CLI

```sh
# Desktop profile
dsh plugin --profile desktop add github:mrxublue-a11y/dsh-event-predict

# Web profile
dsh plugin --profile web add github:mrxublue-a11y/dsh-event-predict
```

### Install via DeepSeek Harness UI

1. Open DeepSeek Harness → **Plugins** → **Add plugin**;
2. Enter `github:mrxublue-a11y/dsh-event-predict`, install, and enable it;
3. Restart the desktop application if it is already running so both the Host tools/preset and Client panel reload cleanly.

---

## Walkthrough & UI Previews

1. **Event Input & Live 4+1 Red-Blue Kanban**: Pick one of 5 built-in scenarios or paste custom news, and watch specialists complete in real time with early one-sentence takeaways.
   ![Live 4+1 Kanban](./docs/images/01-running-board.png)
2. **Home Result Card & Local History**: Completed runs auto-save to local history with top bullish/bearish ticker pills on the home card.
   ![Home Result Card](./docs/images/02-home-card.png)
3. **Executive Overview, Industry Map, Premise Audit & Thesis Override**: Inspect the causal verdict, jump pills, expandable industry chain tree, Chief Strategist audit rulings, and submit your own counter-thesis.
   ![Detail Overview](./docs/images/03-detail-overview.png)
4. **Structured Five-Perspective Deduction & Phased Horizons**: Compare 4-part plain-language reasoning, confirm/refute checklists, and short-term (`1–90d`) vs long-term (`91–365d`) company impacts.
   ![Five Perspectives](./docs/images/04-five-perspectives.png)
5. **Per-Stock Aggregation & Bull/Bear Filtering**: Aggregate multi-perspective views per ticker with moat, scenario price range, and direction filters.
   ![Company Synthesis](./docs/images/05-company-synthesis.png)

---

## Optional Configuration

To extend the live web verification whitelist with additional domains, override `trustedPublishers` in your profile's `cordis.patch.yml`:

```yaml
- id: event-predict
  name: 'dsh-event-predict'
  config:
    trustedPublishers:
      - host: example.com
        name: Example Financial Press
```

---

## Scope & Limitations

- Local knowledge snapshot ([data/coverage-manifest.json](data/coverage-manifest.json), as of `2026-11-27`) covers **28 industry chains, 199 nodes, 191 template edges, 1,671 deduplicated tickers (CN/HK/US/TW/KR)**, 59 entity aliases, 8 exogenous event types, 7 historical precedents, and SEC 8-K governance disclosures.
- Scenario impact scores (`-100` to `+100`), confidence ratings, and valuation ranges are conditioned on retrieved evidence and stated assumptions. They are **for research reference only and do not constitute investment advice**.

---

## Development & Testing

```sh
npm test
```

Runs `npm run build:client` (`pretest`) and executes all 28 test suites (283 automated tests), ending with `✓ all green`.

---

## License

[MIT](LICENSE)
