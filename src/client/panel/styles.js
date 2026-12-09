// Local tokens and selectors keep this sidebar independent of the surrounding app.
export const PANEL_CSS = `
[data-event-predict-panel] {
  --ep-bg:#e9edef; --ep-surface:#fdfdfb; --ep-inset:#f0f3f3;
  --ep-text:#18242c; --ep-subtle:#34454f; --ep-muted:#52636e;
  --ep-line:#bbc5c8; --ep-red:#b4232c; --ep-green:#186a4b;
  /* red/green mean price direction only; status uses --ep-ok, problems use amber */
  --ep-ok:#2b6178; --ep-ok-bg:#eaf2f5; --ep-ok-border:#9fbccb;
  --ep-ink:#23313b; --ep-accent:#1f4f63;
  --ep-amber-bg:#fff8e6; --ep-amber-pill:#fde68a; --ep-amber-border:#d97706; --ep-amber-ink:#854d0e;
  --ep-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  --ep-serif:"Songti SC","STSong","Noto Serif CJK SC","Source Han Serif SC",Georgia,serif;
  container:event-predict / inline-size; color-scheme:light;
  display:flex; flex-direction:column; height:100%; min-height:0; max-width:100%; overflow-x:hidden;
  background:var(--ep-bg); color:var(--ep-text);
  font:15px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
  font-variant-numeric:tabular-nums; overflow-wrap:anywhere;
}
[data-event-predict-panel], [data-event-predict-panel] * { box-sizing:border-box; }
[data-event-predict-panel] .ep-page { width:100%; max-width:1060px; min-width:0; min-height:0; flex:1; margin:auto; overflow-y:auto; overflow-x:hidden; padding:22px clamp(14px,3.6%,40px) 42px; scrollbar-gutter:stable; }
[data-event-predict-panel] :is(h1,h2,h3,h4,p,dl,dd) { margin:0; }
[data-event-predict-panel] h1 { font-size:21px; font-weight:700; letter-spacing:.03em; }
[data-event-predict-panel] h2 { font-size:17px; line-height:1.45; }
[data-event-predict-panel] h3 { font-size:14px; }
[data-event-predict-panel] .ep-mono, [data-event-predict-panel] time { font-family:var(--ep-mono); }
[data-event-predict-panel] .ep-positive { color:var(--ep-green); }
[data-event-predict-panel] .ep-negative { color:var(--ep-red); }
[data-event-predict-panel] .ep-tone-red { color:var(--ep-red); }
[data-event-predict-panel] .ep-tone-green { color:var(--ep-green); }
[data-event-predict-panel] .ep-tone-neutral { color:var(--ep-subtle); }
[data-event-predict-panel] :is(.ep-tip,.ep-empty,.ep-history-meta,.ep-quiet-text) { color:var(--ep-muted); font-size:13px; }
[data-event-predict-panel] :is(button,textarea) { font:inherit; color:inherit; }
[data-event-predict-panel] button {
  min-height:34px; padding:5px 11px; border:1px solid var(--ep-line); border-radius:4px;
  background:transparent; color:var(--ep-subtle); cursor:pointer; max-width:100%;
}
[data-event-predict-panel] button:not(:disabled):hover { border-color:var(--ep-muted); color:var(--ep-text); background:var(--ep-inset); }
[data-event-predict-panel] button:disabled { opacity:.5; cursor:default; }
[data-event-predict-panel] :is(button,textarea,summary):focus-visible { outline:2px solid var(--ep-accent); outline-offset:2px; }
[data-event-predict-panel] button.ep-primary { background:var(--ep-accent); border-color:var(--ep-accent); color:#fff; font-weight:700; }
[data-event-predict-panel] button.ep-primary:not(:disabled):hover { color:#fff; background:#163b4b; }
[data-event-predict-panel] textarea {
  display:block; width:100%; min-height:112px; padding:12px 14px; resize:vertical; line-height:1.7;
  background:var(--ep-inset); border:1px solid var(--ep-line); border-radius:5px;
}
[data-event-predict-panel] textarea::placeholder { color:var(--ep-muted); }
[data-event-predict-panel] :is(.ep-mast,.ep-input-head,.ep-result-head) { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px 12px; align-items:center; min-width:0; }
[data-event-predict-panel] .ep-mast { border-bottom:2px solid var(--ep-ink); padding-bottom:12px; margin-bottom:18px; }
[data-event-predict-panel] .ep-brand { display:flex; align-items:center; gap:9px; min-width:0; }
[data-event-predict-panel] .ep-brand svg { color:var(--ep-accent); flex:none; }
[data-event-predict-panel] .ep-mast-controls { display:flex; flex-wrap:wrap; gap:6px; align-items:center; min-width:0; }
[data-event-predict-panel] .ep-setting-btn { font-size:12px; min-height:30px; padding:3px 9px; background:var(--ep-surface); }
[data-event-predict-panel] .ep-setting-btn[aria-checked="true"],
[data-event-predict-panel] .ep-setting-btn[aria-pressed="true"] { border-color:var(--ep-accent); color:var(--ep-accent); font-weight:600; background:#edf4f7; }
[data-event-predict-panel] .ep-input { background:var(--ep-surface); border:1px solid var(--ep-line); border-top:3px solid var(--ep-ink); border-radius:2px; padding:clamp(14px,3.2%,28px); min-width:0; }
[data-event-predict-panel] .ep-input-head { margin-bottom:10px; }
[data-event-predict-panel] .ep-input-head label { font:700 24px/1.35 var(--ep-serif); }
[data-event-predict-panel] .ep-input-meta { display:flex; flex-wrap:wrap; gap:6px 10px; align-items:center; }
[data-event-predict-panel] .ep-input-error { margin:8px 0; color:var(--ep-amber-ink); font-weight:600; }
[data-event-predict-panel] :is(.ep-examples,.ep-run-row,.ep-actions) { display:flex; flex-wrap:wrap; gap:7px; align-items:center; min-width:0; }
[data-event-predict-panel] .ep-examples { margin-top:10px; }
[data-event-predict-panel] .ep-example { font-size:12px; min-height:30px; padding:3px 8px; }
[data-event-predict-panel] .ep-run-row { margin-top:16px; padding-top:12px; border-top:1px solid var(--ep-line); gap:8px; }
[data-event-predict-panel] .ep-status { margin-top:12px; border-inline-start:3px solid var(--ep-muted); padding-inline-start:10px; color:var(--ep-subtle); }
[data-event-predict-panel] .ep-status[data-phase="error"] { border-color:var(--ep-amber-border); }
[data-event-predict-panel] .ep-status[data-phase="confirming"] { border-color:var(--ep-amber-border); color:var(--ep-amber-ink); font-weight:600; }
[data-event-predict-panel] .ep-status[data-phase="success"] { border-color:var(--ep-ok); }
[data-event-predict-panel] .ep-error-notice { display:grid; gap:6px; color:inherit; }
[data-event-predict-panel] .ep-metric-legend { margin-top:6px; font-size:12px; }
[data-event-predict-panel] .ep-tag-strength { font-weight:600; }
[data-event-predict-panel] .ep-error-title { font-size:14px; }
[data-event-predict-panel] .ep-error-hint { margin:0; color:var(--ep-subtle); }
[data-event-predict-panel] .ep-error-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:4px; }
[data-event-predict-panel] .ep-error-detail summary { cursor:pointer; color:var(--ep-subtle); font-size:12px; }
[data-event-predict-panel] .ep-error-detail code { display:block; margin:6px 0; padding:8px; white-space:pre-wrap; word-break:break-all; font-size:12px; background:var(--ep-inset); border-radius:4px; }
[data-event-predict-panel] .ep-price-flag { background:transparent; color:inherit; text-decoration:underline dotted; text-decoration-color:var(--ep-amber-border); text-underline-offset:3px; }
[data-event-predict-panel] .ep-price-flag-tag, [data-event-predict-panel] .ep-uncited-badge { margin-inline-start:3px; padding:0 4px; border:1px solid var(--ep-amber-border); border-radius:3px; color:var(--ep-amber-ink); font-size:10px; font-weight:600; white-space:nowrap; vertical-align:middle; }

/* Amber warning badges & Evidence Status Banner (F0.2 & F0.5) */
[data-event-predict-panel] .ep-amber-badge {
  display:inline-flex; align-items:center; gap:4px; font-size:12px; font-weight:700;
  color:var(--ep-amber-ink); background:var(--ep-amber-bg); border:1px solid var(--ep-amber-border);
  border-radius:4px; padding:1px 7px; line-height:1.45;
}
[data-event-predict-panel] .ep-evidence-tier-badge {
  display:inline-flex; align-items:center; font-size:12px; font-weight:600;
  color:#1f4f63; background:#edf4f7; border:1px solid #9dc0cf; border-radius:4px; padding:1px 7px; line-height:1.45;
}
[data-event-predict-panel] .ep-evidence-banner {
  margin:14px 0 8px; padding:12px 14px; border:1.5px solid var(--ep-amber-border);
  border-inline-start:5px solid var(--ep-amber-border); border-radius:6px;
  background:var(--ep-amber-bg); color:var(--ep-amber-ink); display:grid; gap:5px; min-width:0;
}
[data-event-predict-panel] .ep-evidence-banner-head { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
[data-event-predict-panel] .ep-evidence-banner-pill {
  font-size:11px; font-weight:700; letter-spacing:.04em; padding:2px 7px; border-radius:3px;
  background:var(--ep-amber-pill); color:#713f12; border:1px solid #eab308;
}
[data-event-predict-panel] .ep-evidence-banner-title { font-size:16px; font-weight:800; color:#78350f; }
[data-event-predict-panel] .ep-summary .ep-evidence-banner-desc,
[data-event-predict-panel] .ep-evidence-banner-desc { margin:0; font-size:13.5px; color:#78350f; line-height:1.55; }

/* Stage 1 Intent Confirmation Card (F0.1) */
[data-event-predict-panel] .ep-confirm-card {
  margin-top:12px; padding:14px 16px; border:1.5px solid var(--ep-amber-border);
  border-top:4px solid var(--ep-amber-border); border-radius:6px; background:#fffdf7;
  display:grid; gap:12px; min-width:0;
}
[data-event-predict-panel] .ep-confirm-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-start; gap:8px; }
[data-event-predict-panel] .ep-confirm-title { font:700 17px/1.35 var(--ep-serif); color:var(--ep-ink); }
[data-event-predict-panel] .ep-confirm-grid {
  display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:8px 12px;
  padding:10px 12px; background:var(--ep-surface); border:1px solid var(--ep-line); border-radius:5px; min-width:0;
}
[data-event-predict-panel] .ep-confirm-grid > div { min-width:0; }
[data-event-predict-panel] .ep-confirm-grid dt { font-size:12px; color:var(--ep-muted); }
[data-event-predict-panel] .ep-confirm-grid dd { font-size:13.5px; font-weight:600; color:var(--ep-ink); margin-top:2px; }
[data-event-predict-panel] .ep-confirm-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }

/* Summary & First-Screen Layout (F0.3) */
[data-event-predict-panel] .ep-result-head { margin:14px 0 10px; }
[data-event-predict-panel] .ep-result { display:grid; grid-template-columns:minmax(0,1fr); gap:18px; min-width:0; }
[data-event-predict-panel] .ep-edit-input > summary { cursor:pointer; color:var(--ep-subtle); }
[data-event-predict-panel] .ep-edit-input[open] > summary { margin-bottom:8px; }
[data-event-predict-panel] .ep-summary { min-width:0; padding:4px clamp(13px,3%,28px) 16px; border:1px solid var(--ep-line); border-top:3px solid var(--ep-ink); border-radius:2px; background:var(--ep-surface); }
[data-event-predict-panel] .ep-verdict { display:grid; gap:6px; padding:14px 0 8px; min-width:0; }
[data-event-predict-panel] .ep-summary-event { font:700 clamp(21px,3vw,29px)/1.3 var(--ep-serif); letter-spacing:-.015em; color:var(--ep-ink); }
[data-event-predict-panel] .ep-summary p { margin-top:6px; white-space:pre-line; color:var(--ep-subtle); }
[data-event-predict-panel] .ep-summary .ep-verdict-boundary { margin:0; color:var(--ep-muted); font-size:14px; }
[data-event-predict-panel] .ep-section-label { color:var(--ep-muted); font-size:12.5px; font-weight:650; }

/* Four Metrics Grid */
[data-event-predict-panel] .ep-four-metrics {
  display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px 10px;
  margin:4px 0 12px; padding:10px 12px; background:var(--ep-inset);
  border:1px solid var(--ep-line); border-radius:5px; min-width:0;
}
[data-event-predict-panel] .ep-four-metrics > div { min-width:0; padding-inline-start:10px; border-inline-start:1px solid var(--ep-line); }
[data-event-predict-panel] .ep-four-metrics > div:first-child { padding-inline-start:0; border-inline-start:0; }
[data-event-predict-panel] .ep-four-metrics dt { color:var(--ep-muted); font-size:12px; }
[data-event-predict-panel] .ep-four-metrics dd { font-size:14.5px; font-weight:700; color:var(--ep-ink); margin-top:2px; }

/* Macro Regime Card (C5) */
[data-event-predict-panel] .ep-macro-card {
  margin:10px 0 12px; padding:11px 13px; border:1px solid #a9c0cb;
  border-inline-start:4px solid #1f4f63; border-radius:5px; background:#f6fafc; display:grid; gap:8px; min-width:0;
}
[data-event-predict-panel] .ep-macro-card.ep-macro-stale { border-inline-start-color:var(--ep-amber-border); }
[data-event-predict-panel] .ep-macro-card.ep-macro-empty { border-inline-start-color:var(--ep-line); background:var(--ep-inset); }
[data-event-predict-panel] .ep-macro-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:6px 10px; }
[data-event-predict-panel] .ep-macro-title-group { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; }
[data-event-predict-panel] .ep-macro-shock { margin:0; font-size:13px; color:var(--ep-ink); }
[data-event-predict-panel] .ep-macro-scores {
  display:grid; grid-template-columns:repeat(auto-fit,minmax(92px,1fr)); gap:6px;
  padding:8px 10px; background:var(--ep-surface); border:1px solid var(--ep-line); border-radius:4px;
}
[data-event-predict-panel] .ep-macro-score-cell { min-width:0; }
[data-event-predict-panel] .ep-macro-score-cell dt { font-size:11.5px; color:var(--ep-muted); }
[data-event-predict-panel] .ep-macro-score-cell dd { font-size:15px; font-weight:700; color:var(--ep-ink); }
[data-event-predict-panel] .ep-macro-details > summary { cursor:pointer; font-size:12.5px; font-weight:600; color:var(--ep-accent); padding:2px 0; }
[data-event-predict-panel] .ep-macro-detail-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:8px; margin-top:8px; }
[data-event-predict-panel] .ep-macro-group { padding:8px 10px; background:var(--ep-surface); border:1px solid var(--ep-line); border-radius:4px; min-width:0; }
[data-event-predict-panel] .ep-macro-group h4 { font-size:12.5px; color:var(--ep-ink); margin-bottom:4px; }
[data-event-predict-panel] .ep-macro-group ul { margin:0; padding-inline-start:16px; font-size:12.5px; color:var(--ep-subtle); display:grid; gap:3px; }
[data-event-predict-panel] .ep-macro-source { margin-top:6px; }

/* Company Tags (F0.4 & F0.5) */
[data-event-predict-panel] .ep-tag-wrap,
[data-event-predict-panel] .ep-summary-pill-wrap { display:flex; flex-wrap:wrap; gap:6px; min-width:0; }
[data-event-predict-panel] .ep-company-tag {
  display:inline-flex; flex-wrap:wrap; align-items:center; gap:4px 5px;
  min-height:30px; padding:3px 9px; border-radius:5px; font-size:12.5px; line-height:1.4;
  border:1px solid var(--ep-line); background:var(--ep-surface); max-width:100%;
}
[data-event-predict-panel] .ep-company-tag.ep-tone-red { color:#9f1d24; background:#fdf2f2; border-color:#e6adad; }
[data-event-predict-panel] .ep-company-tag.ep-tone-red:is(button):hover { background:#fae3e3; border-color:var(--ep-red); }
[data-event-predict-panel] .ep-company-tag.ep-tone-green { color:#145a3e; background:#eef9f3; border-color:#9ed3b5; }
[data-event-predict-panel] .ep-company-tag.ep-tone-green:is(button):hover { background:#def3e7; border-color:var(--ep-green); }
[data-event-predict-panel] .ep-company-tag.ep-company-tag-scenario { border-style:dashed; opacity:.92; }
[data-event-predict-panel] .ep-tag-arrow { font-weight:800; }
[data-event-predict-panel] .ep-tag-name { font-weight:700; }
[data-event-predict-panel] .ep-tag-strength {
  font-size:11px; font-weight:700; padding:0 5px; border-radius:3px;
  background:rgba(24,36,44,.08); color:currentColor;
}
[data-event-predict-panel] .ep-tag-evidence {
  font-size:11px; padding:0 5px; border-radius:3px;
  background:rgba(255,255,255,.78); border:1px solid rgba(24,36,44,.16); color:var(--ep-ink);
}
[data-event-predict-panel] .ep-tag-evidence[data-evidence-grade="缺证"] { color:var(--ep-amber-ink); background:var(--ep-amber-bg); border-color:var(--ep-amber-border); }
[data-event-predict-panel] .ep-tag-regime { font-size:11px; font-family:var(--ep-mono); padding:0 4px; border-radius:3px; background:rgba(31,79,99,.1); color:#1f4f63; }
[data-event-predict-panel] .ep-tag-crowded { font-size:11px; font-weight:700; padding:0 4px; border-radius:3px; background:var(--ep-amber-bg); color:var(--ep-amber-ink); border:1px solid var(--ep-amber-border); }

/* Formal Rankings vs Scenario Section (A & F0.3) */
[data-event-predict-panel] .ep-formal-rankings {
  margin:10px 0; padding:10px 12px; border:1px solid var(--ep-line);
  border-inline-start:4px solid var(--ep-ink); border-radius:5px; background:var(--ep-surface); display:grid; gap:8px; min-width:0;
}
[data-event-predict-panel] .ep-summary-companies-head { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:4px 10px; font-size:13px; color:var(--ep-ink); }
[data-event-predict-panel] .ep-scenario-section {
  margin:10px 0; padding:10px 12px; border:1px dashed var(--ep-line);
  border-radius:5px; background:#f5f7f8; display:grid; gap:7px; min-width:0;
}
[data-event-predict-panel] .ep-scenario-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline; gap:4px 8px; }
[data-event-predict-panel] .ep-scenario-title { font-size:13px; font-weight:650; color:var(--ep-subtle); }
[data-event-predict-panel] .ep-scenario-details > summary { cursor:pointer; font-size:12.5px; color:var(--ep-muted); padding:2px 0; }
[data-event-predict-panel] .ep-scenario-list { list-style:none; margin:6px 0 0; padding:0; display:grid; gap:6px; }
[data-event-predict-panel] .ep-scenario-item { padding:8px 10px; background:var(--ep-surface); border:1px dashed var(--ep-line); border-radius:4px; min-width:0; }
[data-event-predict-panel] .ep-scenario-item-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-bottom:4px; }

/* Priority Verification in Amber (F0.5) */
[data-event-predict-panel] .ep-priority { margin:0; }
[data-event-predict-panel] [data-priority] {
  background:var(--ep-amber-bg); border:1px solid #f2c97d; border-inline-start:4px solid var(--ep-amber-border);
  border-radius:5px; padding:12px 14px 8px; margin:10px 0; min-width:0;
}
[data-event-predict-panel] [data-priority] > h3 { color:var(--ep-amber-ink); letter-spacing:.04em; }
[data-event-predict-panel] .ep-priority .ep-verification-question { margin-top:4px; color:var(--ep-text); font:650 18px/1.5 var(--ep-serif); }
[data-event-predict-panel] .ep-verification-fields > div { display:grid; grid-template-columns:9em minmax(0,1fr); gap:2px 8px; margin-top:6px; }
[data-event-predict-panel] .ep-verification-fields dt { color:var(--ep-muted); font-size:13px; }
[data-event-predict-panel] .ep-verification-fields dd { white-space:pre-line; }

[data-event-predict-panel] .ep-source-event { border-top:1px solid var(--ep-line); border-bottom:1px solid var(--ep-line); margin-top:10px; }
[data-event-predict-panel] .ep-source-event > summary { display:flex; gap:9px; align-items:center; padding:9px 0; min-height:40px; cursor:pointer; color:var(--ep-subtle); font-size:14px; min-width:0; }
[data-event-predict-panel] .ep-source-event > summary::before { content:"›"; font:700 19px/1 var(--ep-mono); }
[data-event-predict-panel] .ep-source-event[open] > summary::before { transform:rotate(90deg); }
[data-event-predict-panel] .ep-source-event > summary > span:first-child { white-space:nowrap; font-weight:650; }
[data-event-predict-panel] .ep-source-event .ep-event-snippet { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--ep-muted); min-width:0; }
[data-event-predict-panel] .ep-source-event[open] .ep-event-snippet { display:none; }
[data-event-predict-panel] .ep-source-event > p { margin:0 0 12px; }
[data-event-predict-panel] [data-logic-review] { border-bottom:1px solid var(--ep-line); }
[data-event-predict-panel] :is(.ep-overall,[data-logic-review],.ep-verification-detail) > summary { padding:6px 0; cursor:pointer; color:var(--ep-subtle); font-weight:600; }
[data-event-predict-panel] :is(.ep-overall,[data-logic-review],.ep-verification-detail)[open] { padding-bottom:10px; }
[data-event-predict-panel] [data-logic-review] > p, [data-event-predict-panel] .ep-overall > p { max-width:78ch; }
[data-event-predict-panel] details.ep-overall { border:0; }
[data-event-predict-panel] .ep-overall > summary { display:inline-block; padding:2px 0; }
[data-event-predict-panel] .ep-overall > summary::-webkit-details-marker { display:none; }
[data-event-predict-panel] .ep-model-label { display:block; margin-bottom:2px; }
[data-event-predict-panel] .ep-overview-toggle { display:inline-block; color:var(--ep-accent); font-size:13.5px; }
[data-event-predict-panel] .ep-overview-toggle::before { content:"›"; display:inline-block; margin-inline-end:5px; }
[data-event-predict-panel] .ep-overall[open] .ep-overview-toggle::before { transform:rotate(90deg); }
[data-event-predict-panel] .ep-pricing-note { margin-top:8px; }

[data-event-predict-panel] a { color:#26576c; text-decoration:underline; text-underline-offset:.16em; }
[data-event-predict-panel] .ep-event-evidence { margin:12px 0; padding:12px 14px; border:1px solid var(--ep-line); background:var(--ep-surface); overflow-wrap:anywhere; }
[data-event-predict-panel] .ep-research-compact { margin:10px 0; padding:8px 12px; border-radius:5px; background:var(--ep-inset); }
[data-event-predict-panel] .ep-research-compact[data-public-research=read] { border-inline-start:3px solid var(--ep-ok); background:var(--ep-ok-bg); }
[data-event-predict-panel] .ep-research-compact > summary { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; font-size:13px; color:var(--ep-subtle); cursor:pointer; }
[data-event-predict-panel] .ep-research-status-line { font-weight:600; color:var(--ep-ink); }
[data-event-predict-panel] .ep-research-toggle { color:var(--ep-muted); font-size:12px; }
[data-event-predict-panel] .ep-research-detail { margin-top:8px; padding-top:8px; border-top:1px solid var(--ep-line); }
[data-event-predict-panel] .ep-event-evidence-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 12px; }
[data-event-predict-panel] .ep-event-evidence h3 { font:650 17px/1.5 var(--ep-serif); }
[data-event-predict-panel] .ep-search-state, [data-event-predict-panel] .ep-fact-state { color:var(--ep-subtle); font-size:13px; }
[data-event-predict-panel] [data-fact-status=supported] { color:var(--ep-ok); font-weight:600; }
[data-event-predict-panel] [data-fact-status=disputed] { color:var(--ep-amber-ink); }
[data-event-predict-panel] .ep-event-evidence ol { list-style:none; padding:0; margin:6px 0; }
[data-event-predict-panel] .ep-event-evidence li { border-top:1px solid var(--ep-line); padding:7px 0; }
[data-event-predict-panel] .ep-event-evidence p { white-space:pre-line; margin:3px 0; }
[data-event-predict-panel] .ep-event-evidence summary { cursor:pointer; font-size:14px; color:var(--ep-subtle); padding:4px 0; }
[data-event-predict-panel] .ep-event-evidence blockquote { margin:5px 0 5px 4px; padding-inline-start:9px; border-inline-start:2px solid var(--ep-line); }
[data-event-predict-panel] .ep-event-evidence a { color:var(--ep-subtle); text-decoration:underline; text-underline-offset:2px; }
[data-event-predict-panel] .ep-search-note, [data-event-predict-panel] .ep-cite-byline, [data-event-predict-panel] .ep-source-register p { font-size:13px; color:var(--ep-muted); }
[data-event-predict-panel] .ep-governance { margin:12px 0; padding:12px 14px; border-inline-start:3px solid var(--ep-ink); background:var(--ep-inset); }
[data-event-predict-panel] .ep-governance h3 { font:650 17px/1.5 var(--ep-serif); }
[data-event-predict-panel] .ep-governance ol { list-style:none; padding:0; margin:8px 0; }
[data-event-predict-panel] .ep-governance li { padding:8px 0; border-top:1px solid var(--ep-line); }
[data-event-predict-panel] .ep-governance p { margin:2px 0; }
[data-event-predict-panel] .ep-governance-dates, [data-event-predict-panel] .ep-governance-ticker { color:var(--ep-muted); font-size:13px; }
[data-event-predict-panel] .ep-governance-ticker { margin-inline-start:8px; font-family:var(--ep-mono); }
[data-event-predict-panel] .ep-governance summary { cursor:pointer; color:var(--ep-subtle); font-size:14px; padding:4px 0; }
[data-event-predict-panel] .ep-governance blockquote { margin:4px 0; color:var(--ep-subtle); }

[data-event-predict-panel] .ep-lens-mode { font-size:12px; color:var(--ep-subtle); background:var(--ep-inset); border:1px solid var(--ep-line); padding:1px 5px; border-radius:3px; }
[data-event-predict-panel] .ep-lens-mode[data-mode=insufficient] { color:var(--ep-amber-ink); background:var(--ep-amber-bg); border-color:var(--ep-amber-border); }
[data-event-predict-panel] .ep-lens-mode.ep-tone-red { color:var(--ep-red); background:#fdf2f2; border-color:#e6adad; }
[data-event-predict-panel] .ep-lens-mode.ep-tone-green { color:var(--ep-green); background:#eef9f3; border-color:#9ed3b5; }
[data-event-predict-panel] .ep-badge { display:inline-block; color:var(--ep-amber-ink); background:var(--ep-amber-bg); border:1px solid var(--ep-amber-border); border-radius:3px; padding:1px 6px; font-size:12px; }

/* Company × Perspective Matrix (F0.7) */
[data-event-predict-panel] .ep-companies { min-width:0; display:grid; gap:10px; border-top:2px solid var(--ep-ink); padding:15px 0 4px; }
[data-event-predict-panel] .ep-companies-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:8px 12px; min-width:0; }
[data-event-predict-panel] .ep-view-switcher { display:inline-flex; flex-wrap:wrap; gap:4px; }
[data-event-predict-panel] .ep-view-switcher button { min-height:30px; padding:3px 10px; font-size:12.5px; background:var(--ep-surface); }
[data-event-predict-panel] .ep-view-switcher button[data-active="true"] { background:var(--ep-accent); border-color:var(--ep-accent); color:#fff; font-weight:600; }
[data-event-predict-panel] .ep-company-matrix { display:grid; gap:8px; min-width:0; }
[data-event-predict-panel] .ep-company-matrix[hidden],
[data-event-predict-panel] .ep-stock-synthesis[hidden] { display:none !important; }
[data-event-predict-panel] .ep-matrix-scroll { width:100%; max-width:100%; min-width:0; overflow-x:auto; border:1px solid var(--ep-line); border-radius:5px; background:var(--ep-surface); }
[data-event-predict-panel] .ep-matrix-table { width:100%; min-width:620px; border-collapse:collapse; margin:0; }
[data-event-predict-panel] .ep-matrix-table :is(th,td) { padding:7px 6px; border-bottom:1px solid var(--ep-line); border-inline-end:1px solid #dde3e5; text-align:center; vertical-align:middle; }
[data-event-predict-panel] .ep-matrix-table :is(th,td):last-child { border-inline-end:0; text-align:center; white-space:normal; }
[data-event-predict-panel] .ep-matrix-table thead th { background:#f3f6f7; color:var(--ep-ink); font-size:12px; font-weight:650; }
[data-event-predict-panel] .ep-matrix-company-col,
[data-event-predict-panel] .ep-matrix-company-cell { text-align:start !important; min-width:128px; background:var(--ep-surface); }
[data-event-predict-panel] .ep-matrix-company-head { display:flex; flex-direction:column; gap:1px; }
[data-event-predict-panel] .ep-matrix-row-divergent > th,
[data-event-predict-panel] .ep-matrix-row-divergent > td { background:#fffbeb; }
[data-event-predict-panel] .ep-divergence-badge { margin-top:4px; font-size:11px; }
[data-event-predict-panel] .ep-matrix-cell-empty { color:var(--ep-muted); font-size:12px; }
[data-event-predict-panel] .ep-matrix-cell-btn {
  display:inline-flex; align-items:center; justify-content:center; gap:3px;
  min-height:28px; min-width:52px; padding:2px 6px; border-radius:4px; font-size:12px; font-weight:700;
  border:1px solid var(--ep-line); background:var(--ep-surface);
}
[data-event-predict-panel] .ep-matrix-cell-btn.ep-tone-red { color:var(--ep-red); background:#fdf2f2; border-color:#e6adad; }
[data-event-predict-panel] .ep-matrix-cell-btn.ep-tone-green { color:var(--ep-green); background:#eef9f3; border-color:#9ed3b5; }
[data-event-predict-panel] .ep-matrix-cell-btn.ep-tone-neutral { color:var(--ep-subtle); background:var(--ep-inset); }
[data-event-predict-panel] .ep-matrix-cell-btn.ep-matrix-cell-open { outline:2px solid var(--ep-accent); }
[data-event-predict-panel] .ep-matrix-detail-drawer {
  width:100%; min-width:0; padding:10px 12px; border:1px solid var(--ep-line);
  border-inline-start:3px solid var(--ep-accent); border-radius:5px; background:#f7fafb;
}
[data-event-predict-panel] .ep-matrix-detail-drawer[hidden] { display:none !important; }
[data-event-predict-panel] .ep-matrix-detail-box { display:grid; gap:5px; font-size:13px; color:var(--ep-ink); min-width:0; }
[data-event-predict-panel] .ep-matrix-detail-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; }
[data-event-predict-panel] .ep-matrix-citations { margin:4px 0 0; padding-inline-start:18px; display:grid; gap:3px; font-size:12.5px; }

/* Company Tables & Earnings Bridge (C5 & D) */
[data-event-predict-panel] .ep-table-block { overflow-x:auto; min-width:0; }
[data-event-predict-panel] .ep-company-group { margin:10px 0 14px; }
[data-event-predict-panel] .ep-company-group > h3 { color:var(--ep-subtle); }
[data-event-predict-panel] .ep-table-block table { width:100%; min-width:600px; border-collapse:collapse; margin-top:6px; }
[data-event-predict-panel] .ep-table-block :is(th,td) { padding:8px; border-bottom:1px solid var(--ep-line); text-align:start; vertical-align:top; }
[data-event-predict-panel] .ep-table-block th { color:var(--ep-muted); font-size:12px; background:var(--ep-surface); }
[data-event-predict-panel] .ep-table-block :is(td,th):last-child { text-align:end; white-space:nowrap; }
[data-event-predict-panel] .ep-row-regime-badges { display:flex; flex-wrap:wrap; gap:4px; margin-top:5px; align-items:center; }
[data-event-predict-panel] .ep-earnings-bridge { margin-top:6px; padding:6px 8px; border-radius:4px; background:#eef5f8; border:1px solid #b6ceda; font-size:12.5px; }
[data-event-predict-panel] .ep-earnings-bridge-incomplete { background:var(--ep-inset); border-color:var(--ep-line); }

[data-event-predict-panel] .ep-rating { border-top:1px solid var(--ep-line); margin-top:8px; }
[data-event-predict-panel] .ep-rating > summary { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:9px 0; cursor:pointer; }
[data-event-predict-panel] .ep-rating > summary::-webkit-details-marker { display:none; }
[data-event-predict-panel] .ep-rating-grade { font-weight:700; color:var(--ep-ink); background:var(--ep-inset); border:1px solid var(--ep-line); padding:0 7px; border-radius:3px; }
[data-event-predict-panel] .ep-rating-toggle { margin-inline-start:auto; color:var(--ep-accent); font-size:14px; }
[data-event-predict-panel] .ep-rating-toggle::after { content:"⌄"; display:inline-block; margin-inline-start:5px; }
[data-event-predict-panel] .ep-rating[open] .ep-rating-toggle::after { transform:rotate(180deg); }
[data-event-predict-panel] .ep-rating-sources { border-inline-start:2px solid var(--ep-line); padding:3px 10px; margin:6px 0 12px; }
[data-event-predict-panel] .ep-rating-sources a { display:inline-block; margin-top:4px; }
[data-event-predict-panel] .ep-rating-sources q { color:var(--ep-subtle); }
[data-event-predict-panel] .ep-rating > p { margin:0 0 10px; max-width:78ch; }
[data-event-predict-panel] .ep-evidence > summary { cursor:pointer; color:var(--ep-subtle); }
[data-event-predict-panel] .ep-evidence ul { margin:4px 0; padding-inline-start:1.2em; }
[data-event-predict-panel] .ep-evidence a { color:var(--ep-text); text-decoration:underline; }
[data-event-predict-panel] .ep-more-companies > summary { cursor:pointer; color:var(--ep-subtle); padding:8px 0; }
[data-event-predict-panel] .ep-note-block { padding:12px 14px; border-inline-start:2px solid var(--ep-line); background:var(--ep-surface); min-width:0; }
[data-event-predict-panel] .ep-note-block li + li { margin-top:4px; }

/* History List & Tier Badges (F0.9) */
[data-event-predict-panel] .ep-history { margin-top:24px; border-top:2px solid var(--ep-ink); padding-top:14px; min-width:0; }
[data-event-predict-panel] .ep-history-item { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px 16px; padding:12px 0; border-bottom:1px solid var(--ep-line); min-width:0; }
[data-event-predict-panel] .ep-history-item > div:first-child { flex:1 1 220px; min-width:0; }
[data-event-predict-panel] .ep-history-event-row { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; }
[data-event-predict-panel] .ep-history-event { font-weight:600; }
[data-event-predict-panel] .ep-history-meta { font-variant-numeric:tabular-nums; margin-top:3px; }
[data-event-predict-panel] .ep-feedback { position:sticky; bottom:0; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:10px 12px; margin-top:12px; background:var(--ep-surface); border:1px solid var(--ep-line); border-radius:5px; }

/* Unresolved Degraded View (F0.8) */
[data-event-predict-panel] .ep-unresolved-degraded {
  margin:14px 0 18px; padding:14px 16px; border:1.5px solid var(--ep-amber-border);
  border-radius:6px; background:var(--ep-surface); display:grid; gap:12px; min-width:0;
}
[data-event-predict-panel] .ep-supplemental-materials {
  padding:12px 14px; background:var(--ep-amber-bg); border:1px solid #f2c97d; border-radius:5px; display:grid; gap:8px;
}
[data-event-predict-panel] .ep-supplemental-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; }
[data-event-predict-panel] .ep-supplemental-materials ul { margin:0; padding-inline-start:20px; display:grid; gap:4px; font-size:13.5px; color:var(--ep-ink); }
[data-event-predict-panel] .ep-degraded-perspectives { display:grid; gap:8px; }

/* Perspectives & Cards */
[data-event-predict-panel] .ep-section-heading { font:700 23px/1.4 var(--ep-serif); margin-bottom:4px; }
[data-event-predict-panel] .ep-perspectives { border-top:2px solid var(--ep-ink); padding:15px 0 4px; min-width:0; }
[data-event-predict-panel] .ep-perspective { border:1px solid var(--ep-line); border-inline-start:4px solid var(--ep-line); border-radius:5px; background:var(--ep-surface); margin-top:8px; padding:0; min-width:0; }
[data-event-predict-panel] .ep-perspective > summary { padding:10px 12px; cursor:pointer; font-weight:650; }
[data-event-predict-panel] .ep-perspective summary > span { margin-inline-end:10px; }
[data-event-predict-panel] .ep-perspective[open] { background:var(--ep-surface); padding:0 14px; }
[data-event-predict-panel] .ep-perspective[open] > summary { border-bottom:1px solid var(--ep-line); margin-bottom:10px; padding-inline:0; }
[data-event-predict-panel] .ep-perspective-body { padding:4px 0 16px; color:var(--ep-subtle); white-space:normal; min-width:0; }
[data-event-predict-panel] .ep-perspective-body p { white-space:pre-line; }
[data-event-predict-panel] :is(.ep-perspective-body,.ep-note-block) ul { padding-inline-start:20px; margin:6px 0 0; }
[data-event-predict-panel] .ep-lens-narrative { padding:10px 0; max-width:74ch; }
[data-event-predict-panel] .ep-perspective > summary .ep-critique-preview { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; margin:3px 0 0 15px; color:var(--ep-subtle); font-weight:400; line-height:1.5; }
[data-event-predict-panel] .ep-perspective[open] > summary .ep-critique-preview { display:none; }
[data-event-predict-panel] .ep-critique { margin-bottom:12px; padding:10px 12px; background:var(--ep-inset); border-inline-start:2px solid var(--ep-ink); }
[data-event-predict-panel] .ep-critique :is(h3,h4) { margin:0; color:var(--ep-ink); font-size:14px; }
[data-event-predict-panel] .ep-critique-branches { display:grid; gap:8px; margin:8px 0; }
[data-event-predict-panel] .ep-critique-branches > div { border-block-start:1px solid var(--ep-line); padding-top:5px; min-width:0; }
@container event-predict (min-width:730px) {
  [data-event-predict-panel] .ep-critique-branches { grid-template-columns:1fr 1fr; gap:14px; }
}
[data-event-predict-panel] .ep-lens-companies { margin-bottom:12px; border-top:1px solid var(--ep-line); padding-top:9px; }
[data-event-predict-panel] .ep-lens-companies h3 { color:var(--ep-ink); font-size:15px; margin:0 0 6px; }
[data-event-predict-panel] .ep-perspective-body .ep-lens-company-list { list-style:none; margin:0; padding:0; }
[data-event-predict-panel] .ep-lens-company { padding:8px 12px; background:var(--ep-inset); border-inline-start:2px solid var(--ep-line); }
[data-event-predict-panel] .ep-lens-company + .ep-lens-company { margin-top:6px; }
[data-event-predict-panel] .ep-lens-company-title { display:flex; flex-wrap:wrap; align-items:baseline; gap:3px 8px; color:var(--ep-ink); overflow-wrap:anywhere; }
[data-event-predict-panel] .ep-lens-company p { margin:5px 0 0; overflow-wrap:anywhere; }
[data-event-predict-panel] .ep-impact-periods { display:grid; gap:10px; margin-top:10px; min-width:0; }
@container event-predict (min-width:680px) {
  [data-event-predict-panel] .ep-impact-periods { grid-template-columns:1fr 1fr; gap:10px; align-items:start; }
}
[data-event-predict-panel] .ep-impact-period { min-width:0; padding:9px 11px; border-block-start:1px solid var(--ep-line); background:var(--ep-surface); }
[data-event-predict-panel] .ep-impact-head { display:flex; gap:5px 10px; flex-wrap:wrap; align-items:baseline; color:var(--ep-ink); }
[data-event-predict-panel] .ep-impact-head h4 { margin:0; font-size:14px; }
[data-event-predict-panel] .ep-impact-direction { font-weight:650; }
[data-event-predict-panel] .ep-impact-confidence { font-size:13px; color:var(--ep-subtle); white-space:nowrap; }
[data-event-predict-panel] .ep-impact-confidence strong { color:var(--ep-ink); font-size:15px; }
[data-event-predict-panel] .ep-impact-sources > summary { font-size:13px; color:var(--ep-accent); padding:4px 0; }
[data-event-predict-panel] .ep-impact-sources li { font-size:13px; overflow-wrap:anywhere; }
[data-event-predict-panel] .ep-lens-links:not(:empty) { display:flex; flex-wrap:wrap; gap:0 8px; margin-top:4px; }
[data-event-predict-panel] .ep-lens-links button { padding:2px 0; color:var(--ep-accent); border:0; background:transparent; text-decoration:underline; text-underline-offset:.18em; font-size:13px; }
[data-event-predict-panel] .ep-reasoning { border-top:1px solid var(--ep-line); margin-bottom:10px; }
[data-event-predict-panel] .ep-reasoning p { padding:8px 0; border-bottom:1px solid var(--ep-line); }
[data-event-predict-panel] .ep-steps { margin:8px 0 12px; padding:8px 12px; background:var(--ep-inset); border-inline-start:2px solid var(--ep-line); }
[data-event-predict-panel] .ep-steps h4 { margin:0 0 4px; color:var(--ep-ink); font-size:14px; }
[data-event-predict-panel] .ep-steps ol { margin:4px 0 2px; padding-inline-start:22px; }

/* Card View (Company Synthesis) */
[data-event-predict-panel] .ep-stock-synthesis { display:grid; gap:10px; margin:8px 0 14px; min-width:0; }
[data-event-predict-panel] .ep-synthesis-header { display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:8px 12px; }
[data-event-predict-panel] .ep-synthesis-toolbar { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
[data-event-predict-panel] .ep-synthesis-toolbar button { min-height:28px; padding:2px 9px; font-size:12px; border-radius:4px; background:var(--ep-surface); }
[data-event-predict-panel] .ep-synthesis-toolbar button[data-active=true] { background:#1f4f63; border-color:#1f4f63; color:#fff; font-weight:600; }
[data-event-predict-panel] .ep-synthesis-title { font:700 16px/1.4 var(--ep-serif); color:var(--ep-ink); }
[data-event-predict-panel] .ep-stock-list { display:grid; gap:10px; min-width:0; }
[data-event-predict-panel] .ep-stock-card { background:var(--ep-surface); border:1px solid var(--ep-line); border-top:3px solid var(--ep-ink); border-radius:5px; padding:10px 14px; min-width:0; }
[data-event-predict-panel] .ep-stock-card.ep-tone-red { border-top-color:var(--ep-red); border-inline-start:3px solid var(--ep-red); background:#fffafa; }
[data-event-predict-panel] .ep-stock-card.ep-tone-green { border-top-color:var(--ep-green); border-inline-start:3px solid var(--ep-green); background:#f6fcf8; }
[data-event-predict-panel] .ep-stock-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:6px 12px; cursor:pointer; list-style:none; }
[data-event-predict-panel] .ep-stock-head::-webkit-details-marker { display:none; }
[data-event-predict-panel] .ep-stock-card[open] > .ep-stock-head { padding-bottom:8px; border-bottom:1px solid var(--ep-line); margin-bottom:8px; }
[data-event-predict-panel] .ep-stock-dir-badge { font-size:12px; font-weight:700; padding:1px 7px; border-radius:3px; border:1px solid var(--ep-line); font-family:var(--ep-mono); }
[data-event-predict-panel] .ep-stock-dir-badge.ep-tone-red { color:var(--ep-red); background:#fdf2f2; border-color:#e6adad; }
[data-event-predict-panel] .ep-stock-dir-badge.ep-tone-green { color:var(--ep-green); background:#eef9f3; border-color:#9ed3b5; }
[data-event-predict-panel] .ep-dir-mixed { color:var(--ep-subtle); background:var(--ep-inset); border-color:var(--ep-line); }
[data-event-predict-panel] .ep-stock-identity { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 8px; min-width:0; }
[data-event-predict-panel] .ep-stock-badges { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; }
[data-event-predict-panel] .ep-stock-body { display:grid; gap:10px; }
[data-event-predict-panel] .ep-stock-lenses { display:grid; gap:10px; }
[data-event-predict-panel] .ep-stock-lens { padding:8px 10px; background:var(--ep-surface); border:1px solid var(--ep-line); border-inline-start:3px solid var(--ep-line); border-radius:0 4px 4px 0; min-width:0; }
[data-event-predict-panel] .ep-stock-lens[data-lens-id=politics] { border-inline-start-color:#2d5a88; }
[data-event-predict-panel] .ep-stock-lens[data-lens-id=industry] { border-inline-start-color:#4b4f9c; }
[data-event-predict-panel] .ep-stock-lens[data-lens-id=history] { border-inline-start-color:#8c5a18; }
[data-event-predict-panel] .ep-stock-lens[data-lens-id=adversarial] { border-inline-start-color:#2f3a44; }
[data-event-predict-panel] .ep-stock-lens-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline; gap:4px 10px; margin-bottom:4px; }
[data-event-predict-panel] .ep-stock-lens-head button { padding:2px 0; color:var(--ep-accent); border:0; background:transparent; text-decoration:underline; text-underline-offset:.18em; font-size:13px; min-height:auto; }
[data-event-predict-panel] .ep-stock-lens p { margin:4px 0 0; overflow-wrap:anywhere; }

[data-event-predict-panel] .ep-report-nav { display:flex; flex-wrap:wrap; column-gap:14px; align-items:center; margin-top:8px; }
[data-event-predict-panel] .ep-report-nav button { background:transparent; border:0; padding-inline:0; color:var(--ep-accent); font-weight:600; }
[data-event-predict-panel] .ep-report-nav button:hover { text-decoration:underline; text-underline-offset:.2em; }
[data-event-predict-panel] .ep-report-nav .ep-quiet { margin-inline-start:auto; color:var(--ep-muted); font-weight:400; }
[data-event-predict-panel] .ep-given-calculation { background:#edf3f4; border-block:1px solid #adbec3; padding:12px 16px; margin:8px 0 14px; }
[data-event-predict-panel] .ep-calc-pair { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:4px 16px; }
[data-event-predict-panel] .ep-calc-pair h3 { color:var(--ep-ink); }
[data-event-predict-panel] .ep-calc-value { color:var(--ep-ink); font:700 23px/1.25 var(--ep-serif); }
[data-event-predict-panel] .ep-given-calculation p { margin:4px 0; color:var(--ep-subtle); font-size:14px; }
[data-event-predict-panel] .ep-given-calculation summary { color:#285061; padding:4px 0; font-weight:600; cursor:pointer; }

/* Running Agent Board */
[data-event-predict-panel] .ep-agent-board { margin-top:10px; padding:10px 12px; border:1px solid var(--ep-line); background:var(--ep-surface); border-radius:6px; min-width:0; }
[data-event-predict-panel] .ep-agent-head { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:4px 12px; margin-bottom:8px; }
[data-event-predict-panel] .ep-agent-grid { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:6px; }
[data-event-predict-panel] .ep-agent-card { padding:6px 8px; border:1px solid var(--ep-line); background:var(--ep-inset); border-radius:4px; display:flex; flex-direction:column; gap:2px; min-width:0; }
[data-event-predict-panel] .ep-agent-name { font-size:13px; font-weight:600; color:var(--ep-ink); }
[data-event-predict-panel] .ep-agent-state { font-size:12px; color:var(--ep-muted); }
[data-event-predict-panel] .ep-agent-card[data-status=running], [data-event-predict-panel] .ep-agent-card[data-status=polishing], [data-event-predict-panel] .ep-agent-card[data-status=retrying], [data-event-predict-panel] .ep-agent-card[data-status=review] { border-color:#8aa4b0; background:#edf3f5; }
[data-event-predict-panel] .ep-agent-card[data-status=running] .ep-agent-state, [data-event-predict-panel] .ep-agent-card[data-status=polishing] .ep-agent-state, [data-event-predict-panel] .ep-agent-card[data-status=retrying] .ep-agent-state, [data-event-predict-panel] .ep-agent-card[data-status=review] .ep-agent-state { color:#1f4f63; font-weight:600; }
[data-event-predict-panel] .ep-agent-card[data-status=done] { border-color:var(--ep-ok-border); background:var(--ep-ok-bg); }
[data-event-predict-panel] .ep-agent-card[data-status=done] .ep-agent-state { color:var(--ep-ok); font-weight:600; }
[data-event-predict-panel] .ep-agent-card[data-status=error] { border-color:var(--ep-amber-border); background:var(--ep-amber-bg); }
[data-event-predict-panel] .ep-agent-card[data-status=error] .ep-agent-state { color:var(--ep-amber-ink); font-weight:600; }
[data-event-predict-panel] .ep-stage-steps { list-style:none; margin:0 0 8px; padding:0; display:flex; flex-wrap:wrap; gap:6px; }
[data-event-predict-panel] .ep-stage-steps li { font-size:12px; padding:3px 8px; border-radius:4px; border:1px solid var(--ep-line); background:var(--ep-inset); color:var(--ep-muted); }
[data-event-predict-panel] .ep-stage-steps li[data-step-state=active] { border-color:#8aa4b0; background:#edf3f5; color:#1f4f63; font-weight:600; }
[data-event-predict-panel] .ep-stage-steps li[data-step-state=done] { border-color:var(--ep-ok-border); background:var(--ep-ok-bg); color:var(--ep-ok); font-weight:600; }
[data-event-predict-panel] .ep-live-takeaways { margin-top:10px; padding-top:10px; border-top:1px solid var(--ep-line); }
[data-event-predict-panel] .ep-takeaways-heading { font-size:13px; color:var(--ep-ink); margin:0 0 6px; font-weight:650; }
[data-event-predict-panel] .ep-takeaway-scan { font-size:13px; color:var(--ep-subtle); margin:0 0 6px; }
[data-event-predict-panel] .ep-takeaway-list { list-style:none; margin:0; padding:0; display:grid; gap:6px; }
[data-event-predict-panel] .ep-takeaway-item { padding:7px 9px; border-inline-start:2px solid #8aa4b0; background:var(--ep-inset); border-radius:0 4px 4px 0; }
[data-event-predict-panel] .ep-takeaway-meta { display:flex; flex-wrap:wrap; align-items:center; gap:5px; font-size:13px; color:var(--ep-ink); }
[data-event-predict-panel] .ep-takeaway-tag { font-size:11px; color:var(--ep-subtle); background:var(--ep-surface); border:1px solid var(--ep-line); border-radius:3px; padding:0 5px; }
[data-event-predict-panel] .ep-takeaway-text { margin:3px 0 0; font-size:13px; color:var(--ep-subtle); line-height:1.5; }
[data-event-predict-panel] .ep-takeaway-stocks { margin:3px 0 0; font-size:12px; color:#1f4f63; font-weight:600; }

[data-event-predict-panel] .ep-perspectives-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; }
[data-event-predict-panel] .ep-pipeline-badge { font-size:12px; color:#1f4f63; background:#edf3f5; border:1px solid #a9c0cb; padding:1px 7px; border-radius:3px; font-weight:600; }
[data-event-predict-panel] .ep-user-thesis { margin:8px 0; padding:8px 12px; background:#edf3f5; border-inline-start:3px solid #1f4f63; border-radius:0 4px 4px 0; font-size:13px; color:var(--ep-ink); }
[data-event-predict-panel] .ep-premise-audit { margin:12px 0; padding:12px 14px; border:1px solid var(--ep-line); background:var(--ep-surface); border-radius:6px; }
[data-event-predict-panel] .ep-premise-audit h3 { margin:0 0 4px; color:var(--ep-ink); font-size:15px; }
[data-event-predict-panel] .ep-audit-list { display:grid; gap:8px; margin-top:8px; }
[data-event-predict-panel] .ep-audit-item { padding:9px 11px; border:1px solid var(--ep-line); background:var(--ep-inset); border-radius:4px; border-inline-start:3px solid #8aa4b0; }
[data-event-predict-panel] .ep-audit-item[data-audit-verdict=corrected] { border-inline-start-color:var(--ep-amber-border); background:var(--ep-amber-bg); }
[data-event-predict-panel] .ep-audit-item[data-audit-verdict=adopted] { border-inline-start-color:var(--ep-ok); background:var(--ep-ok-bg); }
[data-event-predict-panel] .ep-audit-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; margin-bottom:4px; }
[data-event-predict-panel] .ep-audit-badge { font-size:12px; font-weight:600; padding:1px 6px; border-radius:3px; border:1px solid var(--ep-line); background:var(--ep-surface); color:var(--ep-ink); }
[data-event-predict-panel] .ep-audit-item p { margin:3px 0 0; font-size:13px; line-height:1.5; }
[data-event-predict-panel] .ep-company-moat, [data-event-predict-panel] .ep-company-price { margin:5px 0 0; font-size:13px; color:var(--ep-subtle); }
[data-event-predict-panel] .ep-company-price strong { color:#1f4f63; }
[data-event-predict-panel] .ep-stock-thesis { margin-top:8px; padding:8px 10px; background:#edf3f5; border-inline-start:2px solid #1f4f63; border-radius:0 4px 4px 0; font-size:13px; }
[data-event-predict-panel] .ep-stock-thesis p { margin:3px 0 0; }
[data-event-predict-panel] .ep-premise-override { margin:12px 0 4px; padding:10px 12px; border:1px dashed #8aa4b0; background:#f7fafb; border-radius:6px; display:grid; gap:8px; }
[data-event-predict-panel] .ep-premise-override-head { display:grid; gap:2px; font-size:13px; color:var(--ep-ink); }
[data-event-predict-panel] .ep-premise-input { width:100%; min-height:66px; padding:8px 10px; border:1px solid var(--ep-line); border-radius:4px; font:inherit; font-size:13px; resize:vertical; background:var(--ep-surface); color:var(--ep-ink); }
[data-event-predict-panel] .ep-premise-actions { display:flex; justify-content:flex-end; }
[data-event-predict-panel] .ep-narrative-structured { display:grid; gap:8px; margin-bottom:10px; }
[data-event-predict-panel] .ep-narrative-block { padding:9px 12px; border:1px solid var(--ep-line); border-inline-start:3px solid #2b6178; background:var(--ep-inset); border-radius:0 5px 5px 0; }
[data-event-predict-panel] .ep-narrative-heading { margin:0 0 5px; font-size:13px; font-weight:700; color:#1f4f63; letter-spacing:.02em; }
[data-event-predict-panel] .ep-narrative-block p { margin:0; font-size:13.5px; line-height:1.65; color:var(--ep-ink); }
[data-event-predict-panel] .ep-narrative-steps { margin:0; padding-inline-start:18px; display:grid; gap:4px; font-size:13.5px; line-height:1.6; color:var(--ep-ink); }
[data-event-predict-panel] .ep-narrative-paragraphs { display:grid; gap:6px; margin-bottom:8px; }
[data-event-predict-panel] .ep-impact-bullets { margin:4px 0 0; padding-inline-start:18px; display:grid; gap:3px; line-height:1.55; }
[data-event-predict-panel] .ep-clause-list { margin:4px 0 0; padding-inline-start:18px; display:grid; gap:4px; line-height:1.55; }
[data-event-predict-panel] .ep-branch { padding:8px 10px; border-radius:4px; border:1px solid var(--ep-line); background:var(--ep-inset); }
[data-event-predict-panel] .ep-branch-yes { border-inline-start:3px solid var(--ep-ok); background:var(--ep-ok-bg); }
[data-event-predict-panel] .ep-branch-no { border-inline-start:3px solid var(--ep-amber-border); background:var(--ep-amber-bg); }
[data-event-predict-panel] .ep-reasoning-drawer { margin-top:10px; border-top:1px dashed var(--ep-line); padding-top:6px; }
[data-event-predict-panel] .ep-reasoning-drawer > summary { font-size:12.5px; color:var(--ep-muted); cursor:pointer; padding:4px 0; font-weight:600; }

/* Live Home Card */
[data-event-predict-panel] .ep-live-card { margin:14px 0 18px; padding:14px 16px; border:1px solid var(--ep-ok-border); border-top:3px solid #1f4f63; border-radius:6px; background:var(--ep-surface); display:grid; gap:10px; box-shadow:0 1px 4px rgba(15,35,45,.06); min-width:0; }
[data-event-predict-panel] .ep-card-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; }
[data-event-predict-panel] .ep-card-badges { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
[data-event-predict-panel] .ep-card-status { font-size:12px; font-weight:700; color:var(--ep-ok); background:var(--ep-ok-bg); border:1px solid var(--ep-ok-border); border-radius:3px; padding:1px 7px; }
[data-event-predict-panel] .ep-tag { font-size:12px; color:var(--ep-subtle); background:var(--ep-inset); border:1px solid var(--ep-line); border-radius:3px; padding:1px 6px; }
[data-event-predict-panel] .ep-card-event { margin:0; font:700 17px/1.45 var(--ep-serif); color:var(--ep-ink); }
[data-event-predict-panel] .ep-card-summary { margin:0; font-size:13.5px; line-height:1.6; color:var(--ep-subtle); display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
[data-event-predict-panel] .ep-card-signals { display:flex; flex-wrap:wrap; gap:6px; }
[data-event-predict-panel] .ep-card-actions { display:flex; flex-wrap:wrap; gap:8px; padding-top:4px; align-items:center; }

[data-event-predict-panel] .ep-perspective-nav { position:sticky; top:0; z-index:5; display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:8px 10px; margin:8px 0 10px; background:rgba(253,253,251,.95); backdrop-filter:blur(4px); border:1px solid var(--ep-line); border-radius:6px; box-shadow:0 1px 4px rgba(24,36,44,.06); min-width:0; }
[data-event-predict-panel] .ep-perspective-tab { display:inline-flex; align-items:center; gap:6px; min-height:30px; padding:3px 10px; font-size:12.5px; font-weight:600; background:var(--ep-surface); border:1px solid var(--ep-line); border-radius:4px; }
[data-event-predict-panel] .ep-perspective-tab[data-active=true] { background:#1f4f63; border-color:#1f4f63; color:#fff; }
[data-event-predict-panel] .ep-lens-dot { width:8px; height:8px; border-radius:50%; background:var(--ep-muted); flex:none; }
[data-event-predict-panel] [data-perspective-tab=politics] .ep-lens-dot { background:#2d5a88; }
[data-event-predict-panel] [data-perspective-tab=industry] .ep-lens-dot { background:#4b4f9c; }
[data-event-predict-panel] [data-perspective-tab=history] .ep-lens-dot { background:#8c5a18; }
[data-event-predict-panel] [data-perspective-tab=conspiracy] .ep-lens-dot { background:#7a7f87; }
[data-event-predict-panel] [data-perspective-tab=adversarial] .ep-lens-dot { background:#2f3a44; }
[data-event-predict-panel] .ep-nav-controls { margin-inline-start:auto; display:flex; flex-wrap:wrap; gap:6px; }
[data-event-predict-panel] .ep-nav-controls button { min-height:28px; padding:2px 8px; font-size:12px; color:var(--ep-muted); }
[data-event-predict-panel] .ep-perspective[data-perspective-id=politics] { border-inline-start-color:#2d5a88; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=politics] > summary { background:#f3f7fb; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=industry] { border-inline-start-color:#4b4f9c; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=industry] > summary { background:#f4f4fb; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=history] { border-inline-start-color:#8c5a18; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=history] > summary { background:#fbf6ee; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=conspiracy] { border-inline-start-color:#7a7f87; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=conspiracy] > summary { background:#f6f6f7; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=adversarial] { border-inline-start-color:#2f3a44; }
[data-event-predict-panel] .ep-perspective[data-perspective-id=adversarial] > summary { background:#f2f3f5; }

/* Responsive layout: 800px / 360px zero horizontal overflow */
@container event-predict (max-width:760px) {
  [data-event-predict-panel] .ep-four-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); }
  [data-event-predict-panel] .ep-four-metrics > div:nth-child(2n+1) { padding-inline-start:0; border-inline-start:0; }
  [data-event-predict-panel] .ep-table-block table { display:block; min-width:0; }
  [data-event-predict-panel] .ep-table-block thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  [data-event-predict-panel] .ep-table-block tbody { display:grid; gap:8px; }
  [data-event-predict-panel] .ep-table-block tbody tr { display:grid; gap:4px 8px; grid-template-columns:minmax(0,1fr) auto auto; grid-template-areas:"name name score" "ticker market market" "mechanism mechanism mechanism" "watch watch watch" "proof proof proof"; border:1px solid var(--ep-line); border-radius:6px; padding:10px 12px; }
  [data-event-predict-panel] .ep-table-block td { border:0; padding:0; }
  [data-event-predict-panel] .ep-table-block .ep-name { grid-area:name; font-weight:650; }
  [data-event-predict-panel] .ep-table-block .ep-score { grid-area:score; }
  [data-event-predict-panel] .ep-table-block .ep-ticker { grid-area:ticker; }
  [data-event-predict-panel] .ep-table-block .ep-mechanism { grid-area:mechanism; }
  [data-event-predict-panel] .ep-table-block .ep-watch { grid-area:watch; }
  [data-event-predict-panel] .ep-table-block .ep-proof { grid-area:proof; }
  [data-event-predict-panel] .ep-table-block td[data-label]::before { content:attr(data-label); color:var(--ep-muted); margin-inline-end:8px; font-size:12px; }
}
@container event-predict (max-width:480px) {
  [data-event-predict-panel] .ep-page { padding:10px 10px 28px; scrollbar-gutter:auto; }
  [data-event-predict-panel] .ep-mast { margin-bottom:12px; }
  [data-event-predict-panel] h1 { font-size:18px; }
  [data-event-predict-panel] .ep-input { padding:11px; }
  [data-event-predict-panel] .ep-input textarea { min-height:140px; }
  [data-event-predict-panel] .ep-input-head label { font-size:21px; }
  [data-event-predict-panel] :is(button,summary,.ep-example) { min-height:38px; }
  [data-event-predict-panel] .ep-summary { padding:4px 11px 14px; }
  [data-event-predict-panel] .ep-summary-event { font-size:20px; }
  [data-event-predict-panel] .ep-macro-scores { grid-template-columns:repeat(2,minmax(0,1fr)); }
  [data-event-predict-panel] .ep-macro-detail-grid { grid-template-columns:minmax(0,1fr); }
  [data-event-predict-panel] .ep-confirm-grid { grid-template-columns:minmax(0,1fr); }
  [data-event-predict-panel] [data-priority] { padding:10px 11px 6px; }
  [data-event-predict-panel] .ep-priority .ep-verification-question { font-size:16px; }
  [data-event-predict-panel] .ep-verification-fields > div { grid-template-columns:minmax(0,1fr); }
  [data-event-predict-panel] .ep-nav-controls { margin-inline-start:0; }
}
`
