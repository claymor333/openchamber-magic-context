// Styles of the Cache view.
export const cacheStyles = `
/* The Cache view. Ported from styles.css of the Magic Context dashboard v0.20.0 (MIT License,
   Copyright (c) 2025 Ufuk Altinok, see THIRD_PARTY_NOTICES.md). Every rule stays inside .mcd. */
/* The colours, fonts, reset, pickers, scroll area and empty state are in styles-shared.ts. */
.mcd {
  min-width: 0; display: flex; flex-direction: column;
  background: var(--bg-base); color: var(--text-primary); font-family: var(--sans-font); font-size: 13px; line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.mcd .section-eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-secondary); margin-bottom: 8px; }
.mcd .toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.mcd .toolbar-group { display: flex; align-items: center; gap: 6px; }
.mcd .toolbar-group + .toolbar-group { padding-left: 16px; border-left: 1px solid var(--border); }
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
.mcd .pill.blue { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
.mcd .pill.green { background: color-mix(in srgb, var(--green) 15%, transparent); color: var(--green); }
.mcd .cache-card-unmanaged { font-size: 11px; color: var(--text-quiet); white-space: nowrap; flex-shrink: 0; }
.mcd .pill.amber { background: color-mix(in srgb, var(--amber) 15%, transparent); color: var(--amber); }
.mcd .pill.red { background: color-mix(in srgb, var(--red) 15%, transparent); color: var(--red); }
.mcd .cache-section { padding: 0 20px 14px; flex-shrink: 0; }
.mcd .cache-scan-note { font-size: 11px; color: var(--text-muted); }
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
.mcd .cache-turn-cause.secondary { color: var(--text-secondary); }
.mcd .cache-turn-cause.red { color: var(--red); }
.mcd .cache-steps { background: var(--bg-panel); border-top: 1px solid var(--border); padding: 2px 0; }
.mcd .cache-step-row > .cache-turn-grid { padding-top: 5px; padding-bottom: 5px; font-size: 11.5px; }
.mcd .cache-step-row > .cache-turn-grid > :first-child { padding-left: 14px; }
.mcd .cache-step-row.selected { background: var(--bg-active); }
@media (min-width: 601px) {
  /* Cards and timeline stay in view and the turns scroll, as in the dashboard. */
  .mcd { flex: 1; min-height: 0; }
  .mcd .scroll-area { min-height: 260px; }
}
@media (max-width: 600px) {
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
