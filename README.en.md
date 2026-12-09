<div align="center">

<img src="./icon.svg" alt="Event Predict Icon" width="72" height="72" />

# dsh-event-predict

**An evidence-grounded industry-chain event impact research plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), powered by a `4+1` targeted red-blue multi-agent pipeline.**

[![简体中文](https://img.shields.io/badge/lang-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-843044.svg)](README.md) [![English](https://img.shields.io/badge/lang-English-34454f.svg)](README.en.md)
[![version](https://img.shields.io/badge/version-0.6.1-24604e.svg)](package.json) [![dsh](https://img.shields.io/badge/DSH-%3E%3D0.2.0%20%3C0.3.0-23313b.svg)](package.json) [![license](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)

</div>

---

## Overview

`dsh-event-predict` transforms the standard chat client into a dedicated vertical investment research workbench inside the **事件预测 (Event Predict)** sidebar panel. Instead of letting a single LLM improvise freely, it enforces a three-stage **evidence-first, multi-agent red-blue deduction** pipeline:

1. **Stage 1 · Unified Scan, Macro Regime Freeze & Intent Confirmation**: Deterministically scans **28 industry chains, 199 segments, 191 template edges, 1,671 deduplicated tickers across CN/HK/US/TW/KR**, freezes the point-in-time **Macro Liquidity Regime Snapshot** (`data/macro-regime/2026-W48.json`), checks SEC Form 8-K governance disclosures, and optionally fetches live public articles from an **80-publisher authoritative domain whitelist**. Pauses by default at an **Intent Confirmation Card** before launching multi-agent workers (can be skipped via persisted local settings).
2. **Stage 2 · `4+1` Targeted Red-Blue Deduction**: The client controller orchestrates isolated specialist sessions (up to 3 concurrent). Four specialists (**Industry**, **Politics**, **History**, and **Non-consensus / Conspiracy**) run independently first with the frozen scan and macro liquidity digest; once **Industry** and **Politics** finish, the **Adversarial Red-Team Agent** challenges their claims and stock picks. Each stock is evaluated over **short-term (Days 1–90)** and **long-term (Days 91–365)** horizons.
3. **Stage 3 · Chief Strategist Premise Audit, Tiered Rankings & Logic Review**: The coordinator session audits specialist premises, separates **Formal Rankings (`bullish` / `bearish`)** from **Scenario Candidates (`scenarioCandidates`)**, and—whenever formal rankings are non-empty—completes a mandatory `reviewTicket → logicReview → final` company-exposure verification pass while Host code deterministically computes scores, earnings-bridge intervals, and macro tailwind/headwind tags.

---

## Key Features

- **Tool-Restricted Research Preset**: [cordis.patch.yml](cordis.patch.yml) registers an isolated `event-predict-research` preset restricted to `event_predict_scan`, `event_predict_perspective`, and `event_predict_result`—no shell or arbitrary filesystem access.
- **Formal Rankings Guardrails vs Scenario Candidates (v0.6.0)**:
  - **Formal Rankings (`bullish` / `bearish`)**: Restricted strictly to the **24 display candidates** of the current scan; empty rankings are valid conclusions; medium/high confidence requires locatable company-exposure disclosures (`scope: "exposure"`), and conditional strong-impact rows must be marked `low` confidence; non-empty formal rankings (including on the default `ep-r4` multi-agent path) must pass `logicReview` exposure-anchor, recovery-duration, and accounting checks. Supports structured **`earningsBridge`** inputs for deterministic revenue and gross-profit interval math.
  - **Scenario Candidates (`scenarioCandidates`)**: Holds full-chain expanded tickers (outside the 24 display candidates) or strong-logic / weak-disclosure watchlist ideas **without numeric `score`**, rendered in a visually subordinate AI-draft section exempt from formal ranking exposure review and excluded from hit-rate tracking.
- **Frozen Macro Liquidity Regime & Deterministic Rules (v0.6.0)**:
  - Point-in-time loader (`asOf <= cutoff`, marked `stale: true` when older than 10 days, `null` + `dataGaps` when no earlier snapshot exists) backed by real-only (`provenance === "real"`) seed data (`2026-W48`, as of `2026-11-27`);
  - Pure deterministic rules map all **28 industry chains** to styles and SW Level-1 sectors, injecting and overwriting `regimeAlignment` (`tailwind` / `headwind` / `liquidity_suppressed` / `neutral`), `multipleCap` (`0` / `p60` / `p80`, display-only), and `crowdedBeforeEvent` on every company row.
- **Evidence-First UX (v0.6.0)**:
  - Prominent amber **Hypothesis Scenario Banner** on both report top and home card whenever public search reads 0 articles, formal rankings are empty with scenario candidates only, or no perspective is `documented`;
  - Default **Company × Perspective Matrix** (`Politics / Industry / History / Adversarial × Short / Long Term`) highlighting **Perspective Divergence (`视角分歧`)** with expandable cell citations and a Card View toggle;
  - Reworked company tags (`▲/▼ + Name + Strength Tier + Evidence Grade + Regime/Crowded Icons`, numeric scores shown only in detail tables), persisted **Red-Up / Green-Up** color toggle, `Cmd/Ctrl + Enter` submit, degraded view on unresolved review (blocked from saving to history), and history `tier: "evidence" | "scenario"` badges.
- **Resumable Synthesis & Plain-Language Errors (v0.6.1)**:
  - Once all five perspectives finish, a failed or timed-out synthesis keeps the five perspectives on screen and offers **Rerun synthesis only**, reusing the frozen scan and perspectives (intermediate state kept ~2 hours);
  - Errors lead with a plain-language summary and next step; raw validator output is folded under **Technical details** with a copy button (error code + request ID);
  - Perspective revisions in the synthesis stage are merged field-by-field onto the frozen stage-2 perspectives, fixing `视角格式错误：politics/industry/…` when a model submits partial objects.
- **Price-Claim Guardrail (v0.6.1)**: Prompts no longer ask for price/valuation numbers; model-written `priceRange` is dropped by the host; phrases like "股价看高 X%", "估值修复至 N 倍" or target prices are flagged inline as **模型推测·未核**, and uncited business figures get a **数字未附出处** badge.
- **Unified Metrics & Colors (v0.6.1)**: Two metrics only—**Impact strength** (strong/medium/weak; −100..+100 score in detail tables, not a price move) and **Evidence support** (high/medium/low; 0–100 per horizon, not a probability). Red/green now mean price direction only; status uses teal and perspective colors avoid red/green.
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
- Macro liquidity regime snapshot ([data/macro-regime/2026-W48.json](data/macro-regime/2026-W48.json), as of `2026-11-27`) provides 5 liquidity scores, USD/CNY funding metrics, dominant shock classification, SW Level-1 sector returns/percentiles, northbound sector weights, and copper/crude/gold inventory states (`provenance: "real"`).
- Scenario impact scores (`-100` to `+100`), earnings-bridge intervals, multiple expansion caps, and regime alignments are deterministically computed from retrieved evidence and stated assumptions. They are **for research reference only and do not constitute investment advice or target stock prices**.

---

## Development & Testing

```sh
npm test
```

Runs `npm run build:client` (`pretest`) and executes all 29 test suites (298 automated tests), ending with `✓ all green`.

---

## License

[MIT](LICENSE)
