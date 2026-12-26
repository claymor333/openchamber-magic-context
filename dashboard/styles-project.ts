// Styles of the project page and the parts that its tabs share.
export const projectStyles = `
/* Ported from styles.css of the Magic Context dashboard v0.21.7 (MIT License, Copyright (c) 2025
   Ufuk Altinok, see THIRD_PARTY_NOTICES.md). Every rule of the project page stays inside .mcp. The colours, fonts, and
   controls that it shares with the other views are in styles-shared.ts. */
.mc-item.mc-card { position: relative; }
.mc-card:hover { background: var(--surface-subtle, var(--oc-subtle)); }
.mc-open { position: absolute; inset: 0; width: 100%; padding: 0; border: 0; border-radius: inherit; background: transparent; cursor: pointer; }
/* The workspace menu of a card, with editing on. Its button and list are above the button that opens the project. */
.mc-card.has-menu .mc-item-head { padding-right: 30px; }
.mc-menu-button { position: absolute; top: 5px; right: 5px; z-index: 1; min-width: 28px; height: 26px; padding: 0 4px; border: 0; border-radius: var(--radius-md); background: transparent; color: var(--text-secondary); font: inherit; font-size: 15px; cursor: pointer; }
.mc-menu-button:hover, .mc-menu-button[aria-expanded="true"] { background: var(--bg-hover); color: var(--text-primary); }
.mc-menu { position: absolute; top: 34px; right: 5px; z-index: 20; display: flex; flex-direction: column; min-width: 180px; max-width: calc(100% - 10px); padding: 4px; border: 1px solid var(--border-light); border-radius: var(--radius-lg); background: var(--bg-panel); color: var(--text-primary); box-shadow: var(--shadow-popover); font-size: 12px; text-align: left; }
.mc-menu-title { padding: 4px 8px; color: var(--text-secondary); font-weight: 600; }
.mc-menu-item { display: flex; gap: 6px; width: 100%; padding: 6px 8px; border: 0; border-radius: var(--radius-md); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.mc-menu-item:hover { background: var(--bg-hover); }
.mc-menu-item[aria-disabled="true"] { cursor: default; color: var(--text-quiet); }
.mc-menu-item[aria-disabled="true"]:hover { background: transparent; }
.mc-menu-check { width: 12px; flex-shrink: 0; }
.mc-menu-text { display: flex; flex-direction: column; min-width: 0; }
.mc-menu-hint { font-size: 11px; }
.mc-menu-note { padding: 6px 8px; color: var(--text-secondary); font-size: 11px; max-width: 260px; }
.mc-menu-button:focus-visible, .mc-menu-item:focus-visible, .mc-menu-note:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.mc-project-error { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--red) 45%, transparent); border-radius: var(--radius-md); background: color-mix(in srgb, var(--red) 12%, transparent); color: var(--red); }
.mcp {
  --checkbox-border: var(--border-light);
  --on-accent: #fff;
  --danger: #e5484d; --success: #16a34a; --badge-neutral-bg: var(--text-muted); --badge-neutral-text: var(--text-primary);
  --error-bg: #3a1c1c; --error-border: #6b2c2c; --error-text: #ef4444;
  --chart-system: #c084fc; --chart-system-text: #fff; --chart-compartments: #4a9eff; --chart-compartments-text: #fff;
  --chart-facts: #f0b429; --chart-facts-text: #1a1a1a; --chart-memories: #48bb78; --chart-memories-text: #fff;
  --chart-conversation: #a0aec0; --chart-conversation-text: #1a1a1a;
  color-scheme: dark; min-width: 0; display: flex; flex-direction: column; border-radius: var(--radius-lg);
  background: var(--bg-base); color: var(--text-primary); font-family: var(--sans-font); font-size: 13px; line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
:root[data-theme="light"] .mcp {
  --checkbox-border: #8b847a;
  --on-accent: #ffffff;
  --danger: #a91d1d; --success: #15803d; --badge-neutral-bg: #e8e3db; --badge-neutral-text: #3d3933;
  --error-bg: #fbeeeb; --error-border: #efc6bf; --error-text: #a91d1d;
  --chart-system: #9333ea; --chart-system-text: #ffffff; --chart-compartments: #2563eb; --chart-compartments-text: #ffffff;
  --chart-facts: #f2b739; --chart-facts-text: #1a1a1a; --chart-memories: #15803d; --chart-memories-text: #ffffff;
  --chart-conversation: #c4bcb1; --chart-conversation-text: #1a1a1a;
  color-scheme: light;
}
.mcp [hidden] { display: none !important; }
.mcp .project-detail-bar { display: flex; align-items: center; gap: 8px; padding: 14px 20px 12px; flex-wrap: wrap; border-bottom: 1px solid var(--border); }
.mcp .project-detail-title { font-size: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; max-width: 40%; }
.mcp .project-detail-tabs { display: flex; flex-wrap: wrap; gap: 2px; margin-left: auto; }
.mcp .project-tab { background: transparent; border: none; border-bottom: 2px solid transparent; color: var(--text-secondary); font: inherit; font-size: 13px; padding: 6px 12px; cursor: pointer; }
.mcp .project-tab:hover { color: var(--text-primary); }
.mcp .project-tab.active { color: var(--accent); border-bottom-color: var(--accent); }
.mcp .project-detail-body { display: flex; flex-direction: column; min-width: 0; padding-top: 12px; }
.mcp .btn { display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: var(--radius-md); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; border: 1px solid var(--border); background: var(--bg-card); color: var(--text-primary); }
.mcp .card { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 12px 14px; min-width: 0; }
.mcp button.card { cursor: pointer; }
.mcp .card-title { font-size: 13px; font-weight: 500; margin-bottom: 4px; }
.mcp .pill { display: inline-flex; flex-shrink: 0; align-items: center; padding: 1px 6px; border-radius: 10px; font-size: 10px; font-weight: 500; letter-spacing: 0.02em; }
.mcp .pill.harness { font-size: 9px; line-height: 1.3; text-transform: uppercase; }
.mcp .pill.purple { background: color-mix(in srgb, var(--purple) 15%, transparent); color: var(--purple); }
.mcp .pill.indigo { background: color-mix(in srgb, var(--indigo) 15%, transparent); color: var(--indigo); }
.mcp .pill.red { background: color-mix(in srgb, var(--red) 15%, transparent); color: var(--red); }
.mcp .id-text { font-family: var(--mono-font); font-size: 11px; font-weight: 400; color: var(--text-quiet); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcp .id-text.selectable { user-select: all; cursor: text; }
.mcp .list-gap { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.mcp .mcp-note { padding: 7px 9px; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 12px; color: var(--text-secondary); }
/* Used by more than one tab: the filter bar, the list padding, the scrolling box, and the table of fields. */
.mcp .filter-bar { padding: 0 20px 12px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.mcp .search-input {
  flex: 1 1 200px; min-width: 0; background: var(--bg-card); border: 1px solid var(--border-control); border-radius: var(--radius-md);
  padding: 6px 10px; font: inherit; font-size: 12px; color: var(--text-primary);
}
.mcp .mcp-select {
  height: 28px; padding: 0 6px; background: var(--bg-card); border: 1px solid var(--border-control); border-radius: var(--radius-md);
  color: var(--text-primary); font: inherit; font-size: 12px; cursor: pointer;
}
.mcp .mcp-tab > .list-gap { padding: 0 20px; }
/* What stays in view under a wide table measures this box with cqw: a menu can take a part of the window. */
.mcp .mcp-scroll { overflow-x: auto; min-width: 0; container-type: inline-size; }
.mcp .kv-table { width: 100%; border-collapse: collapse; }
.mcp .kv-table th { padding: 4px 12px 6px 0; font-size: 11px; font-weight: 600; text-align: left; color: var(--text-secondary); border-bottom: 1px solid var(--border); white-space: nowrap; }
.mcp .kv-table td { padding: 4px 0; font-size: 12px; border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; color: var(--text-primary); overflow-wrap: anywhere; }
.mcp .kv-table td:first-child { color: var(--text-secondary); padding-right: 12px; white-space: nowrap; width: 1%; }
@media (max-width: 600px) {
  .mcp .project-detail-bar { padding: 10px; }
  .mcp .filter-bar, .mcp .mcp-tab > .list-gap { padding-left: 10px; padding-right: 10px; }
  .mcp .project-detail-title { max-width: 60%; }
}
`;
