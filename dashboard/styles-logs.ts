// Styles of the Logs view, after the Logs page of the Magic Context dashboard v0.21.7
// (MIT License, see THIRD_PARTY_NOTICES.md).
export const logsStyles = `
.mc-logs-view .mc-live { font-size: 12px; color: var(--green); }
.mc-logs-view .filter-bar .search-input { font-family: var(--sans-font); }
.mc-logs-view .mc-log-caption { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; padding: 0 20px 6px; font-size: 10px; color: var(--text-quiet); }
.mc-logs-view .mc-log-caption[hidden], .mc-logs-view .mc-log-files-wrap[hidden], .mc-logs-view .mc-log-tooltip[hidden] { display: none; }
.mc-logs-view .mc-log-files-wrap { display: inline-flex; align-items: center; gap: 6px; }
.mc-logs-view .mc-log-files-wrap::before { content: "·"; }
.mc-logs-view .mc-log-files-button { padding: 4px 0; border: 0; background: none; font: inherit; color: inherit; text-decoration: underline dotted; text-underline-offset: 3px; cursor: pointer; }
.mc-logs-view .mc-log-tooltip { position: absolute; z-index: 5; top: 100%; left: 20px; display: flex; flex-direction: column; gap: 4px; max-width: calc(100% - 40px); box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-elevated); box-shadow: 0 4px 16px rgb(0 0 0 / 25%); font-size: 11px; color: var(--text-primary); overflow-wrap: anywhere; user-select: text; }
.mc-logs-view .note { margin: 0 20px 8px; }
.mc-logs-view .mc-logs { display: block; flex: none; height: max(240px, calc(100vh - 260px)); overscroll-behavior: contain; font-family: var(--mono-font); font-size: 11px; line-height: 1.7; }
.mc-logs-view .mc-log { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 0 8px; padding: 3px 0; border-bottom: 1px solid var(--border); }
.mc-logs-view .mc-log-time { flex-shrink: 0; white-space: nowrap; color: var(--text-quiet); }
.mc-logs-view .mc-log-session { flex-shrink: 0; color: var(--accent); }
.mc-logs-view .mc-log-component { flex-shrink: 0; min-width: 60px; color: var(--text-secondary); }
.mc-logs-view [data-component="event"] { color: var(--accent); }
.mc-logs-view [data-component="transform"] { color: var(--green); }
.mc-logs-view [data-component="dreamer"] { color: var(--indigo); }
.mc-logs-view [data-component="historian"] { color: var(--purple); }
.mc-logs-view [data-component="nudge"], .mc-logs-view [data-component="note-nudge"] { color: var(--amber); }
.mc-logs-view .mc-log-text { flex: 1 1 100%; min-width: 0; max-height: 16em; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.mc-logs-view .mc-log-cache { display: flex; flex-shrink: 0; align-items: center; gap: 4px; }
.mc-logs-view .mc-cache-bar { width: 60px; height: 6px; overflow: hidden; border-radius: 3px; background: var(--chart-track); }
.mc-logs-view .mc-cache-fill { display: block; height: 100%; }
.mc-logs-view .mc-cache-fill.green { background: var(--green); }
.mc-logs-view .mc-cache-fill.amber { background: var(--amber); }
.mc-logs-view .mc-cache-fill.red { background: var(--red); }
.mc-logs-view .mc-cache-share { font-size: 10px; color: var(--text-quiet); }
.mc-logs-view .mc-log-files { font-size: 11px; overflow-wrap: anywhere; }
@media (max-width: 779px) {
  .mc-logs-view .filter-bar .search-input { flex-basis: 100%; }
}
@media (min-width: 780px) {
  .mc-content > .mc-view.mcs.mc-logs-view { min-height: 0; }
  .mc-logs-view .mc-logs { flex: 1; height: auto; min-height: 0; }
  .mc-logs-view .mc-log { flex-wrap: nowrap; }
  .mc-logs-view .mc-log-text { flex: 1 1 0; }
}
`;
