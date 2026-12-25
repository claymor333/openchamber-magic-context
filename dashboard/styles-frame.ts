// The page frame of the Magic Context dashboard v0.21.7 (MIT License, Copyright (c) 2025 Ufuk
// Altinok, see THIRD_PARTY_NOTICES.md): the menu at the left and the status bar at the bottom. A
// narrow page keeps its tabs at the top instead.
export const frameStyles = `
body {
  background: var(--bg-base); color: var(--text-primary); font-family: var(--sans-font); line-height: 1.5;
  /* The views that still use the names of the host get the same colours. */
  --surface-background: var(--bg-base); --surface-foreground: var(--text-primary); --surface-muted-foreground: var(--text-secondary);
  --surface-subtle: var(--bg-hover); --interactive-border: var(--border); --primary: var(--accent); --status-warning: var(--amber);
}
#root { max-width: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
.mc-nav { display: none; }
.mc-top { order: 1; min-width: 0; padding: 4px 12px 0; }
.mc-info { order: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 14px; min-width: 0; padding: 4px 12px; font-size: 11px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.mc-info .mc-notice { font-size: 11px; color: inherit; }
.mc-info .mc-notice.mc-warn, .mc-info .mc-warn { color: var(--amber); }
.mc-info .mc-button { min-height: 22px; margin-left: auto; padding: 0 8px; font-size: 11px; }
.mc-statusline { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; font-size: 11px; }
.mc-status-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.mc-status-value { font-weight: 600; }
.mc-dot { width: 6px; height: 6px; border-radius: 50%; }
.mc-dot.green { background: var(--chart-good); }
.mc-dot.amber { background: var(--chart-warn); }
.mc-dot.red { background: var(--chart-bad); }
.mc-content { order: 3; display: flex; flex-direction: column; min-width: 0; min-height: 0; gap: 0; }
.mc-content > .mc-view { padding: 8px 12px 12px; }
/* A view in the look of the dashboard fills the content and places its own header and lists. */
.mc-content > .mc-view.mcs { display: flex; flex: 1; flex-direction: column; gap: 0; padding: 0; }
@media (min-width: 601px) {
  #root { height: 100vh; }
  .mc-content { flex: 1; overflow-y: auto; }
}
@media (min-width: 780px) {
  #root { display: grid; grid-template-columns: 176px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  .mc-nav { grid-column: 1; grid-row: 1; display: flex; flex-direction: column; gap: 2px; min-height: 0; overflow-y: auto; padding: 12px 8px; background: var(--bg-panel); border-right: 1px solid var(--border); }
  .mc-nav-item {
    position: relative; display: flex; align-items: center; gap: 10px; width: 100%; min-height: 34px; padding: 0 10px; border: 0; border-radius: var(--radius-md);
    background: transparent; color: var(--text-secondary); font-family: var(--sans-font); font-size: 13px; font-weight: 500; letter-spacing: 0.01em; text-align: left; cursor: pointer;
  }
  .mc-nav-item:hover { background: var(--bg-hover); color: var(--text-primary); }
  .mc-nav-item[aria-current="page"] { background: var(--bg-active); color: var(--accent); }
  .mc-nav-item[aria-current="page"]::before { content: ""; position: absolute; left: -8px; top: 9px; bottom: 9px; width: 3px; background: var(--accent); border-radius: 0 2px 2px 0; }
  .mc-nav-icon { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; flex-shrink: 0; }
  .mc-nav-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mc-top { display: none; }
  .mc-content { grid-column: 2; grid-row: 1; }
  .mc-info { grid-column: 1 / -1; grid-row: 2; min-height: 28px; padding: 2px 14px; background: var(--bg-panel); border-top: 1px solid var(--border); }
  .mc-statusline { gap: 0; }
  .mc-status-item { padding: 0 12px; }
  .mc-status-item:first-child { padding-left: 0; }
  .mc-status-item + .mc-status-item { border-left: 1px solid var(--border); }
}
`;
