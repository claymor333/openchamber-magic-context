// Styles of the Cache view.
export const cacheStyles = `
/* The Cache view. Ported from styles.css of the Magic Context dashboard v0.20.0 (MIT License,
   Copyright (c) 2025 Ufuk Altinok, see THIRD_PARTY_NOTICES.md). Every rule stays inside .mcd. */
.mcd {
  --mono-font: "JetBrains Mono", "Fira Code", "Cascadia Code", monospace;
  --sans-font: "Inter", "Geist Sans", system-ui, -apple-system, sans-serif;
  --radius-md: 6px; --radius-lg: 8px; --transition-fast: 150ms ease;
  --bg-base: #0a0a0f; --bg-panel: #13131a; --bg-card: #1c1c27; --bg-hover: #252535; --bg-active: #1e1e30;
  --border: #2a2a3a; --border-light: #333348; --border-control: var(--border); --border-control-hover: var(--border-light);
  --text-primary: #e4e4ef; --text-secondary: #8888a0; --text-muted: #555566; --text-quiet: var(--text-secondary);
  --accent: #3b82f6; --green: #22c55e; --amber: #f59e0b; --red: #ef4444; --focus-ring: var(--accent);
  --chart-good: var(--green); --chart-warn: var(--amber); --chart-bad: var(--red); --chart-info: var(--accent);
  --chart-neutral: var(--text-muted); --chart-track: var(--border-light); --chart-window: var(--text-secondary);
  --shadow-tooltip: 0 4px 14px rgba(0, 0, 0, 0.45); --shadow-popover: 0 8px 24px rgba(0, 0, 0, 0.4); --radius-sm: 4px;
  color-scheme: dark; min-width: 0; display: flex; flex-direction: column;
  background: var(--bg-base); color: var(--text-primary); font-family: var(--sans-font); font-size: 13px; line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
:root[data-theme="light"] .mcd {
  --bg-base: #f4f1ec; --bg-panel: #f9f7f3; --bg-card: #fdfcfa; --bg-hover: #eeeae3; --bg-active: #e9ecf5;
  --border: #e4dfd6; --border-light: #cfc8bd; --border-control: #8b847a; --border-control-hover: #6b655d;
  --text-primary: #1f1d1a; --text-secondary: #4d4842; --text-muted: #645e57; --text-quiet: #645e57;
  --accent: #1c4ad0; --green: #166534; --amber: #8f4206; --red: #a91d1d; --focus-ring: #1c4ad0;
  --chart-good: #15803d; --chart-warn: #c26a05; --chart-bad: #dc2626; --chart-info: #2563eb;
  --chart-neutral: #8b847a; --chart-track: #d6cfc4; --chart-window: #8b847a;
  --shadow-tooltip: 0 4px 14px rgba(41, 33, 25, 0.14); --shadow-popover: 0 8px 24px rgba(41, 33, 25, 0.12);
  color-scheme: light;
}
.mcd * { margin: 0; padding: 0; box-sizing: border-box; }
.mcd :focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.mcd .section-header { padding: 16px 20px 12px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; flex-shrink: 0; }
.mcd .section-title { font-size: 16px; font-weight: 600; letter-spacing: -0.005em; }
.mcd .section-eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-secondary); margin-bottom: 8px; }
.mcd .toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.mcd .toolbar-group { display: flex; align-items: center; gap: 6px; }
.mcd .toolbar-group + .toolbar-group { padding-left: 16px; border-left: 1px solid var(--border); }
.mcd .fsel { position: relative; }
.mcd .fsel-trigger {
  display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; background: var(--bg-card); border: 1px solid var(--border-control);
  border-radius: var(--radius-md); color: var(--text-primary); font-family: var(--sans-font); font-size: 12px; cursor: pointer; white-space: nowrap;
}
.mcd .fsel-trigger:hover { border-color: var(--border-control-hover); }
.mcd .fsel-value { flex: 1; text-align: left; }
.mcd .fsel-chevron { color: var(--text-muted); font-size: 10px; flex-shrink: 0; }
.mcd .fsel-dropdown {
  position: absolute; top: calc(100% + 4px); right: 0; min-width: max(100%, 180px); width: max-content; max-width: 360px; z-index: 50;
  background: var(--bg-panel); border: 1px solid var(--border-light); border-radius: var(--radius-lg); box-shadow: var(--shadow-popover); overflow: hidden; padding: 4px;
}
.mcd .fsel-dropdown[hidden] { display: none; }
.mcd .fsel-option {
  display: block; width: 100%; padding: 6px 10px; background: transparent; border: 0; border-radius: var(--radius-sm); color: var(--text-primary);
  font-family: var(--sans-font); font-size: 12px; text-align: left; cursor: pointer; white-space: nowrap;
}
.mcd .fsel-option:hover { background: var(--bg-hover); }
.mcd .fsel-option.active { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
.mcd ::-webkit-scrollbar { width: 6px; height: 6px; }
.mcd ::-webkit-scrollbar-track { background: transparent; }
.mcd ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
.mcd ::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }
.mcd .btn {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--radius-md);
  background: var(--bg-card); color: var(--text-primary); font-family: var(--sans-font); font-size: 12px; font-weight: 500; cursor: pointer;
}
.mcd .toolbar-btn { gap: 4px; padding: 5px 10px; }
.mcd .btn:hover { background: var(--bg-hover); border-color: var(--border-light); }
.mcd .toggle-chip {
  display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border: 1px solid var(--border-control); border-radius: var(--radius-md);
  background: var(--bg-card); color: var(--text-secondary); font-family: var(--sans-font); font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
}
.mcd .toggle-chip:hover { border-color: var(--border-control-hover); color: var(--text-primary); }
.mcd .toggle-chip[aria-pressed="true"] { background: var(--bg-active); border-color: var(--accent); color: var(--accent); }
.mcd .icon { flex-shrink: 0; display: block; }
.mcd .live-status { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--green); padding-right: 2px; }
.mcd .live-status.paused { color: var(--text-quiet); }
.mcd .live-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--chart-good); box-shadow: 0 0 0 3px color-mix(in srgb, var(--chart-good) 18%, transparent); }
.mcd .live-status.paused .live-dot { background: var(--chart-neutral); box-shadow: none; }
.mcd .num { font-variant-numeric: tabular-nums; }
.mcd .id-text { font-family: var(--mono-font); font-size: 11px; font-weight: 400; color: var(--text-quiet); letter-spacing: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcd .id-text.selectable { user-select: all; cursor: text; }
.mcd .pill { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 10px; font-size: 10px; font-weight: 500; letter-spacing: 0.02em; }
.mcd .pill.harness { font-size: 9px; line-height: 1.3; text-transform: uppercase; flex-shrink: 0; }
.mcd .pill.amber { background: color-mix(in srgb, var(--amber) 15%, transparent); color: var(--amber); }
.mcd .pill.red { background: color-mix(in srgb, var(--red) 15%, transparent); color: var(--red); }
.mcd .cache-section { padding: 0 20px 14px; flex-shrink: 0; }
.mcd .cache-card-row { display: flex; flex-wrap: nowrap; gap: 8px; }
.mcd .cache-card {
  flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: stretch; gap: 2px; padding: 10px 12px; text-align: left;
  font-family: var(--sans-font); color: var(--text-primary); background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg); cursor: pointer;
}
.mcd .cache-card:hover { border-color: var(--border-light); }
.mcd .cache-card.active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.mcd .cache-card > span { min-width: 0; white-space: nowrap; overflow: hidden; }
.mcd .cache-card-name { font-size: 13px; font-weight: 600; line-height: 18px; text-overflow: ellipsis; }
.mcd .cache-card-meta { display: flex; align-items: center; gap: 6px; height: 18px; }
.mcd .cache-card-figure { margin-top: 4px; font-size: 22px; font-weight: 600; line-height: 28px; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; text-overflow: ellipsis; }
.mcd .cache-card-figure.green { color: var(--green); }
.mcd .cache-card-figure.amber { color: var(--amber); }
.mcd .cache-card-figure.red { color: var(--red); }
.mcd .cache-card-figure.muted { color: var(--text-muted); }
.mcd .cache-card-foot { display: flex; align-items: center; gap: 8px; font-size: 11px; line-height: 16px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.mcd .cache-card-note { color: var(--text-quiet); overflow: hidden; text-overflow: ellipsis; }
.mcd .cache-card-busts { color: var(--red); font-weight: 500; }
.mcd .chart-container { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg); }
/* The dashboard's later .chart-container rule sets this chart's padding. */
.mcd .cache-chart { padding: 16px; }
.mcd .cache-chart-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 16px; margin-bottom: 10px; }
.mcd .cache-chart-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mcd .cache-chart-name { font-size: 14px; font-weight: 600; color: var(--text-primary); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcd .cache-chart-steps { font-size: 11px; color: var(--text-secondary); font-variant-numeric: tabular-nums; justify-self: end; white-space: nowrap; }
.mcd .cache-chart-sub { display: flex; flex-wrap: wrap; gap: 2px 12px; font-size: 12px; color: var(--text-secondary); min-width: 0; }
.mcd .context-fill { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-secondary); justify-self: end; white-space: nowrap; }
.mcd .context-fill-label { color: var(--text-quiet); }
.mcd .context-fill-meter { width: 72px; height: 6px; border-radius: 3px; background: var(--chart-track); overflow: hidden; }
.mcd .context-fill-value { display: block; height: 100%; border-radius: 3px; background: var(--chart-info); }
.mcd .context-fill-value.over { background: var(--chart-bad); }
.mcd .context-fill-pct { color: var(--text-primary); font-weight: 600; min-width: 30px; text-align: right; }
.mcd .ctx-chart { position: relative; height: 148px; }
/* The axis labels reach 6px under the chart, so the sideways scroller must too. */
.mcd .ctx-scroll { height: calc(100% + 6px); overflow-x: auto; overflow-y: hidden; }
.mcd .ctx-segments { display: flex; align-items: stretch; height: calc(100% - 6px); width: 100%; }
.mcd .ctx-segment { display: flex; flex-direction: column; gap: 4px; flex-shrink: 1; flex-basis: 0; min-width: 46px; }
.mcd .ctx-segment-caption { height: 14px; display: flex; align-items: center; justify-content: flex-end; gap: 5px; font-size: 10px; line-height: 14px; color: var(--text-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; }
.mcd .ctx-window-swatch { width: 14px; border-top: 1px dashed var(--chart-window); }
.mcd .ctx-segment-body { flex: 1 1 auto; min-height: 0; display: flex; align-items: stretch; gap: 6px; }
.mcd .ctx-model-divider { position: relative; width: 18px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
.mcd .ctx-model-divider::before { content: ""; position: absolute; top: 0; bottom: 0; left: 50%; width: 1px; background: var(--border-light); }
.mcd .ctx-model-divider-label { writing-mode: vertical-rl; transform: rotate(180deg); font-size: 9px; font-variant-numeric: tabular-nums; color: var(--text-secondary); background: var(--bg-card); padding: 3px 1px; white-space: nowrap; z-index: 1; }
.mcd .ctx-drop-tip {
  position: fixed; transform: translateX(-50%); z-index: 20; pointer-events: none; background: var(--bg-active); border: 1px solid var(--border-light);
  border-radius: var(--radius-md); padding: 6px 9px; box-shadow: var(--shadow-tooltip); white-space: nowrap; font-size: 11px; line-height: 1.5;
}
.mcd .ctx-drop-tip[hidden] { display: block; visibility: hidden; }
.mcd .ctx-drop-tip-title { color: var(--accent); font-weight: 600; margin-bottom: 2px; }
.mcd .ctx-drop-tip-row { color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.mcd .ctx-drop-tip-hint { color: var(--text-muted); font-size: 10px; margin-top: 2px; }
.mcd .ctx-axis { display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; width: 32px; flex-shrink: 0; font-size: 10px; line-height: 12px; font-variant-numeric: tabular-nums; color: var(--text-quiet); padding: 4px 0 0; margin-bottom: -6px; }
.mcd .ctx-segment-box { position: relative; flex: 1 1 auto; height: 100%; min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-md); background: color-mix(in srgb, var(--bg-active) 30%, transparent); padding: 10px 3px 0; }
.mcd .ctx-gridline { position: absolute; left: 0; right: 0; height: 1px; background: var(--border); pointer-events: none; }
.mcd .ctx-window-line { position: absolute; top: 0; left: -3px; right: -3px; border-top: 1px dashed var(--chart-window); pointer-events: none; z-index: 1; }
.mcd .ctx-bars { position: relative; display: flex; align-items: flex-end; gap: 1px; height: 100%; }
.mcd .ctx-bar-slot { flex: 1 1 0; min-width: 1px; max-width: 18px; height: 100%; position: relative; display: flex; flex-direction: column; justify-content: flex-end; }
.mcd .ctx-drop-line { position: absolute; top: 0; bottom: 0; left: 50%; transform: translateX(-50%); width: 2px; border: 0; background: var(--chart-info); opacity: 0.55; cursor: pointer; z-index: 1; }
.mcd .ctx-drop-line:hover { opacity: 1; width: 3px; }
.mcd .ctx-bar { width: 100%; border: 0; border-radius: 2px 2px 0 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: stretch; background: var(--chart-track); cursor: pointer; overflow: hidden; }
.mcd .ctx-bar:hover { opacity: 0.85; }
.mcd .ctx-bar.bust { background: color-mix(in srgb, var(--chart-bad) 35%, var(--chart-track)); }
.mcd .ctx-bar.full_bust { background: color-mix(in srgb, var(--chart-bad) 60%, var(--chart-track)); }
.mcd .ctx-bust-mark { position: absolute; top: -8px; left: 50%; transform: translateX(-50%); width: max(100%, 4px); height: 4px; border-radius: 2px; background: var(--chart-bad); pointer-events: none; }
.mcd .ctx-bar.overflow { box-shadow: inset 0 2px 0 0 var(--chart-bad); }
.mcd .ctx-bar.selected { outline: 1px solid var(--accent); outline-offset: 1px; }
.mcd .ctx-bar.unknown { background: repeating-linear-gradient(45deg, var(--bg-hover), var(--bg-hover) 3px, var(--bg-active) 3px, var(--bg-active) 6px); }
.mcd .ctx-bar-cached { display: block; width: 100%; flex-shrink: 0; background: var(--chart-good); border-radius: 2px 2px 0 0; }
.mcd .ctx-bar-cached.amber { background: var(--chart-warn); }
.mcd .ctx-bar-cached.red { background: var(--chart-bad); }
.mcd .ctx-bar-cached.blue { background: var(--chart-info); }
.mcd .ctx-bar-cached.gray { background: var(--chart-neutral); }
.mcd .ctx-legend { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 14px; margin-top: 8px; font-size: 11px; color: var(--text-secondary); }
.mcd .ctx-legend-item { display: inline-flex; align-items: center; gap: 5px; }
.mcd .ctx-legend-swatch { width: 10px; height: 10px; border-radius: 2px; }
.mcd .ctx-legend-swatch.cached { background: var(--chart-good); }
.mcd .ctx-legend-swatch.uncached { background: var(--chart-track); }
.mcd .ctx-legend-swatch.bust { background: var(--chart-bad); }
.mcd .ctx-legend-swatch.reclaim { width: 2px; height: 12px; border-radius: 0; background: var(--chart-info); }
.mcd .scroll-area { flex: 1; overflow-y: auto; padding: 0 20px 20px; }
.mcd .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 40px 20px; color: var(--text-muted); text-align: center; gap: 8px; }
.mcd .empty-state-icon { opacity: 0.5; }
.mcd .empty-state-small { font-size: 11px; }
.mcd .cache-turns { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg); overflow: hidden; }
.mcd .cache-turn-grid { display: grid; grid-template-columns: minmax(92px, 1fr) minmax(108px, 1.5fr) minmax(64px, 0.8fr) minmax(76px, 1fr) minmax(76px, 1fr) minmax(64px, 0.8fr) minmax(70px, 0.8fr); align-items: center; column-gap: 12px; padding: 7px 14px; font-size: 12px; }
.mcd .cache-turn-grid > .num { text-align: right; }
.mcd .cache-turn-grid > * { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcd .cache-turns-head { padding-top: 8px; padding-bottom: 8px; font-size: 11px; font-weight: 600; color: var(--text-secondary); background: var(--bg-panel); border-bottom: 1px solid var(--border); }
.mcd .cache-turn + .cache-turn { border-top: 1px solid var(--border); }
.mcd .cache-turn-main.expandable { cursor: pointer; }
.mcd .cache-turn-main.expandable:hover { background: var(--bg-hover); }
.mcd .cache-turn.tone-red > .cache-turn-main, .mcd .cache-step-row.tone-red > .cache-turn-grid { box-shadow: inset 2px 0 0 var(--chart-bad); }
.mcd .cache-cell-time { color: var(--text-secondary); }
.mcd .cache-turn-grid > .cache-cell-time { text-align: left; }
.mcd .cache-cell-hit { font-weight: 600; }
.mcd .cache-cell-muted { color: var(--text-quiet); }
.mcd .cache-cell-steps { display: inline-flex; align-items: center; gap: 3px; color: var(--text-secondary); }
.mcd .cache-status-text { color: var(--text-secondary); }
.mcd .cache-turn-cause { padding: 0 14px 8px; margin-top: -3px; font-size: 11px; overflow-wrap: anywhere; }
.mcd .cache-turn-cause.amber { color: var(--amber); }
.mcd .cache-turn-cause.red { color: var(--red); }
.mcd .cache-steps { background: var(--bg-panel); border-top: 1px solid var(--border); padding: 2px 0; }
.mcd .cache-step-row > .cache-turn-grid { padding-top: 5px; padding-bottom: 5px; font-size: 11.5px; }
.mcd .cache-step-row > .cache-turn-grid > :first-child { padding-left: 14px; }
.mcd .cache-step-row.selected { background: var(--bg-active); }
/* The dashboard uses the full width. The page chrome above it takes one line each. */
:root[data-view="cache"] #root { max-width: none; padding: 0; gap: 0; }
:root[data-view="cache"] .mc-top { display: flex; flex-direction: row-reverse; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 20px; }
:root[data-view="cache"] .mc-top .mc-header > div { display: none; }
:root[data-view="cache"] .mc-info { display: flex; flex-wrap: wrap; gap: 2px 14px; padding: 0 20px 4px; font-size: 11px; }
:root[data-view="cache"] .mc-info > * { font-size: 11px; }
:root[data-view="cache"] .mc-content { gap: 0; }
@media (min-width: 601px) {
  /* Cards and timeline stay in view and the turns scroll, as in the dashboard. */
  :root[data-view="cache"] #root { display: flex; flex-direction: column; height: 100vh; }
  :root[data-view="cache"] .mc-content { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .mcd { flex: 1; min-height: 0; }
  .mcd .scroll-area { min-height: 260px; }
}
@media (max-width: 600px) {
  /* The tabs need the full width, so Refresh takes its own line. */
  :root[data-view="cache"] .mc-top { flex-direction: column-reverse; align-items: stretch; gap: 4px; padding: 4px 12px; }
  :root[data-view="cache"] .mc-top .mc-header { justify-content: flex-end; }
  :root[data-view="cache"] .mc-info { padding: 0 12px 4px; }
  .mcd .section-header, .mcd .cache-section { padding-left: 12px; padding-right: 12px; }
  .mcd .scroll-area { padding: 0 12px 12px; }
  .mcd .toolbar-group + .toolbar-group { padding-left: 0; border-left: 0; }
  .mcd .fsel-dropdown { left: 0; right: auto; }
  .mcd .cache-card-row { overflow-x: auto; }
  .mcd .cache-card { flex: 0 0 180px; }
  .mcd .cache-chart { padding: 12px 10px 10px; }
  .mcd .cache-chart-head { grid-template-columns: minmax(0, 1fr); }
  .mcd .cache-chart-title { flex-wrap: wrap; }
  .mcd .cache-chart-steps, .mcd .context-fill { justify-self: start; }
  /* Seven columns do not fit: time, status and hit share one line, the token counts the next. */
  .mcd .cache-turn-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 2px; padding-left: 10px; padding-right: 10px; }
  .mcd .cache-turn-grid > :nth-child(7) { grid-column: 1 / -1; }
  .mcd .cache-turn-grid > :nth-child(7):empty, .mcd .cache-turns-head > .cache-cell-steps-head { display: none; }
}
`;
