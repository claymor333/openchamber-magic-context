// The colours, fonts and controls that the views of the page share. Ported from styles.css of the
// Magic Context dashboard v0.21.7 (MIT License, Copyright (c) 2025 Ufuk Altinok, see
// THIRD_PARTY_NOTICES.md). The page takes dark or light from the host and has no switch of its own.
// A view gets the controls by putting `mcs` on its element. The Cache view keeps its `mcd`, and the
// project page takes the rules that are the same as its own with `mcp`.
export const sharedStyles = `
:root {
  --mono-font: "JetBrains Mono", "Fira Code", "Cascadia Code", monospace;
  --sans-font: "Inter", "Geist Sans", system-ui, -apple-system, sans-serif;
  --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --transition-fast: 150ms ease;
  --bg-base: #0a0a0f; --bg-panel: #13131a; --bg-card: #1c1c27; --bg-elevated: #262636; --bg-hover: #252535; --bg-active: #1e1e30; --bg-input: var(--bg-base);
  --border: #2a2a3a; --border-light: #333348; --border-control: var(--border); --border-control-hover: var(--border-light);
  --text-primary: #e4e4ef; --text-secondary: #8888a0; --text-muted: #555566; --text-quiet: var(--text-secondary);
  --accent: #3b82f6; --green: #22c55e; --amber: #f59e0b; --red: #ef4444; --purple: #a855f7; --indigo: #6366f1; --restart-border: #59401f; --focus-ring: var(--accent);
  --chart-good: var(--green); --chart-warn: var(--amber); --chart-bad: var(--red); --chart-info: var(--accent);
  --chart-neutral: var(--text-muted); --chart-track: var(--border-light); --chart-window: var(--text-secondary);
  --shadow-segment: 0 1px 4px #0004; --shadow-tooltip: 0 4px 14px rgba(0, 0, 0, 0.45); --shadow-popover: 0 8px 24px rgba(0, 0, 0, 0.4); --shadow-help: 0 8px 30px #0008;
}
:root[data-theme="light"] {
  --bg-base: #f4f1ec; --bg-panel: #f9f7f3; --bg-card: #fdfcfa; --bg-elevated: #fffefc; --bg-hover: #eeeae3; --bg-active: #e9ecf5; --bg-input: #fffefc;
  --border: #e4dfd6; --border-light: #cfc8bd; --border-control: #8b847a; --border-control-hover: #6b655d;
  --text-primary: #1f1d1a; --text-secondary: #4d4842; --text-muted: #645e57; --text-quiet: #645e57;
  --accent: #1c4ad0; --green: #166534; --amber: #8f4206; --red: #a91d1d; --purple: #7e22ce; --indigo: #4338ca; --restart-border: #e3c48a; --focus-ring: #1c4ad0;
  --chart-good: #15803d; --chart-warn: #c26a05; --chart-bad: #dc2626; --chart-info: #2563eb;
  --chart-neutral: #8b847a; --chart-track: #d6cfc4; --chart-window: #8b847a;
  --shadow-segment: 0 1px 3px rgba(41, 33, 25, 0.16); --shadow-tooltip: 0 4px 14px rgba(41, 33, 25, 0.14); --shadow-popover: 0 8px 24px rgba(41, 33, 25, 0.12); --shadow-help: 0 8px 30px rgba(41, 33, 25, 0.16);
}
:is(.mcd, .mcs, .mcp) * { margin: 0; padding: 0; box-sizing: border-box; }
:is(.mcd, .mcs, .mcp) :focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
:is(.mcd, .mcs) ::-webkit-scrollbar { width: 6px; height: 6px; }
:is(.mcd, .mcs) ::-webkit-scrollbar-track { background: transparent; }
:is(.mcd, .mcs) ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
:is(.mcd, .mcs) ::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }
.mcs { min-width: 0; min-height: 0; display: flex; flex-direction: column; font-size: 13px; line-height: 1.5; -webkit-font-smoothing: antialiased; }
:is(.mcd, .mcs) .section-header { padding: 16px 20px 12px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; flex-shrink: 0; }
:is(.mcd, .mcs) .section-title { font-size: 16px; font-weight: 600; letter-spacing: -0.005em; }
.mcs .section-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.mcs .filter-bar { padding: 0 20px 12px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; flex-shrink: 0; }
.mcs .search-input { flex: 1; min-width: 140px; background: var(--bg-card); border: 1px solid var(--border-control); border-radius: var(--radius-md); padding: 6px 10px; font-size: 12px; color: var(--text-primary); font-family: var(--sans-font); outline: none; }
:is(.mcs, .mcp) .search-input:focus { border-color: var(--accent); }
:is(.mcs, .mcp) .search-input::placeholder { color: var(--text-muted); }
:is(.mcd, .mcs) .fsel { position: relative; }
:is(.mcd, .mcs) .fsel-trigger {
  display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; background: var(--bg-card); border: 1px solid var(--border-control);
  border-radius: var(--radius-md); color: var(--text-primary); font-family: var(--sans-font); font-size: 12px; cursor: pointer; white-space: nowrap;
}
:is(.mcd, .mcs) .fsel-trigger:hover { border-color: var(--border-control-hover); }
:is(.mcd, .mcs) .fsel-value { flex: 1; text-align: left; }
:is(.mcd, .mcs) .fsel-chevron { color: var(--text-muted); font-size: 10px; flex-shrink: 0; }
:is(.mcd, .mcs) .fsel-dropdown {
  position: absolute; top: calc(100% + 4px); right: 0; min-width: max(100%, 180px); width: max-content; max-width: 360px; z-index: 50;
  background: var(--bg-panel); border: 1px solid var(--border-light); border-radius: var(--radius-lg); box-shadow: var(--shadow-popover); overflow: hidden; padding: 4px;
}
:is(.mcd, .mcs) .fsel-dropdown[hidden] { display: none; }
:is(.mcd, .mcs) .fsel-option {
  display: block; width: 100%; padding: 6px 10px; background: transparent; border: 0; border-radius: var(--radius-sm); color: var(--text-primary);
  font-family: var(--sans-font); font-size: 12px; text-align: left; cursor: pointer; white-space: nowrap;
}
:is(.mcd, .mcs) .fsel-option:hover { background: var(--bg-hover); }
:is(.mcd, .mcs) .fsel-option.active { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
.mcs .fsel.left .fsel-dropdown { left: 0; right: auto; }
.mcs .fsel-dropdown { max-height: 300px; overflow-y: auto; }
:is(.mcd, .mcs) .scroll-area { flex: 1; overflow-y: auto; padding: 0 20px 20px; }
:is(.mcd, .mcs, .mcp) .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 40px 20px; color: var(--text-muted); text-align: center; gap: 8px; }
:is(.mcd, .mcs, .mcp) .empty-state-icon { opacity: 0.5; }
:is(.mcs, .mcp) .empty-state-icon { font-size: 32px; }
.mcs .list-gap { display: flex; flex-direction: column; gap: 8px; }
:is(.mcs, .mcp) .category-header { display: flex; align-items: center; gap: 8px; padding: 8px 0; font-size: 11px; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.05em; }
:is(.mcs, .mcp) .category-count { color: var(--text-muted); font-weight: 400; }
.mcs .card { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 12px 14px; }
:is(.mcs, .mcp) .card:hover { border-color: var(--border-light); }
.mcs .card-title { font-size: 13px; font-weight: 500; color: var(--text-primary); margin-bottom: 4px; white-space: pre-wrap; overflow-wrap: anywhere; }
:is(.mcs, .mcp) .card-meta { font-size: 11px; color: var(--text-secondary); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; overflow-wrap: anywhere; }
.mcs .muted { color: var(--text-muted); }
:is(.mcs, .mcp) .mono { font-family: var(--mono-font); font-size: 11.5px; }
.mcs .pill { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 10px; font-size: 10px; font-weight: 500; letter-spacing: 0.02em; }
:is(.mcs, .mcp) .pill.green { background: color-mix(in srgb, var(--green) 15%, transparent); color: var(--green); }
:is(.mcs, .mcp) .pill.blue { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
:is(.mcs, .mcp) .pill.gray { background: color-mix(in srgb, var(--text-secondary) 15%, transparent); color: var(--text-secondary); }
:is(.mcs, .mcp) .pill.amber { background: color-mix(in srgb, var(--amber) 15%, transparent); color: var(--amber); }
.mcs .btn { display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: var(--radius-md); font-size: 12px; font-weight: 500; font-family: var(--sans-font); cursor: pointer; border: 1px solid var(--border); background: var(--bg-card); color: var(--text-primary); }
:is(.mcs, .mcp) .btn:hover { background: var(--bg-hover); border-color: var(--border-light); }
.mcs .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
:is(.mcs, .mcp) .btn.sm { padding: 3px 8px; font-size: 11px; }
.mcs .tab-pills { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 20px 12px; flex-shrink: 0; }
.mcs .tab-pill { padding: 4px 12px; border-radius: 12px; font-size: 12px; font-weight: 500; cursor: pointer; border: none; background: transparent; color: var(--text-secondary); font-family: var(--sans-font); }
:is(.mcs, .mcp) .tab-pill:hover { background: var(--bg-hover); color: var(--text-primary); }
:is(.mcs, .mcp) .tab-pill.active { background: var(--bg-active); color: var(--accent); font-weight: 600; }
.mcs .note { margin: 0 20px 12px; padding: 7px 10px; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 12px; color: var(--text-secondary); }
.mcs .scroll-area .note { margin: 0 0 8px; }
@media (max-width: 600px) {
  .mcs .section-header, .mcs .filter-bar, .mcs .tab-pills { padding-left: 12px; padding-right: 12px; }
  .mcs .scroll-area { padding: 0 12px 12px; }
  .mcs .note { margin-left: 12px; margin-right: 12px; }
}
`;
