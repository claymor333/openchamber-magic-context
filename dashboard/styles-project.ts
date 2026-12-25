// Styles of the project page and the parts that its tabs share.
export const projectStyles = `
/* Ported from styles.css of the Magic Context dashboard v0.21.7 (MIT License, Copyright (c) 2025
   Ufuk Altinok, see THIRD_PARTY_NOTICES.md). Every rule of the project page stays inside .mcp. */
.mc-item.mc-card { position: relative; }
.mc-card:hover { background: var(--surface-subtle, var(--oc-subtle)); }
.mc-open { position: absolute; inset: 0; width: 100%; padding: 0; border: 0; border-radius: inherit; background: transparent; cursor: pointer; }
.mcp {
  --mono-font: "JetBrains Mono", "Fira Code", "Cascadia Code", monospace;
  --sans-font: "Inter", "Geist Sans", system-ui, -apple-system, sans-serif;
  --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --transition-fast: 150ms ease;
  --bg-base: #0a0a0f; --bg-panel: #13131a; --bg-card: #1c1c27; --bg-hover: #252535; --bg-active: #1e1e30;
  --border: #2a2a3a; --border-light: #333348; --border-control: var(--border); --checkbox-border: var(--border-light);
  --text-primary: #e4e4ef; --text-secondary: #8888a0; --text-muted: #555566; --text-quiet: var(--text-secondary);
  --accent: #3b82f6; --on-accent: #fff; --green: #22c55e; --amber: #f59e0b; --red: #ef4444; --purple: #a855f7; --indigo: #6366f1;
  --danger: #e5484d; --success: #16a34a; --badge-neutral-bg: var(--text-muted); --badge-neutral-text: var(--text-primary);
  --error-bg: #3a1c1c; --error-border: #6b2c2c; --error-text: #ef4444; --shadow-popover: 0 8px 24px rgba(0, 0, 0, 0.4);
  --chart-good: var(--green); --chart-warn: var(--amber); --chart-bad: var(--red); --chart-info: var(--accent); --chart-neutral: var(--text-muted);
  --chart-system: #c084fc; --chart-system-text: #fff; --chart-compartments: #4a9eff; --chart-compartments-text: #fff;
  --chart-facts: #f0b429; --chart-facts-text: #1a1a1a; --chart-memories: #48bb78; --chart-memories-text: #fff;
  --chart-conversation: #a0aec0; --chart-conversation-text: #1a1a1a;
  color-scheme: dark; min-width: 0; display: flex; flex-direction: column; border-radius: var(--radius-lg);
  background: var(--bg-base); color: var(--text-primary); font-family: var(--sans-font); font-size: 13px; line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
:root[data-theme="light"] .mcp {
  --bg-base: #f4f1ec; --bg-panel: #f9f7f3; --bg-card: #fdfcfa; --bg-hover: #eeeae3; --bg-active: #e9ecf5;
  --border: #e4dfd6; --border-light: #cfc8bd; --border-control: #8b847a; --checkbox-border: #8b847a;
  --text-primary: #1f1d1a; --text-secondary: #4d4842; --text-muted: #645e57; --text-quiet: #645e57;
  --accent: #1c4ad0; --on-accent: #ffffff; --green: #166534; --amber: #8f4206; --red: #a91d1d; --purple: #7e22ce; --indigo: #4338ca;
  --danger: #a91d1d; --success: #15803d; --badge-neutral-bg: #e8e3db; --badge-neutral-text: #3d3933;
  --error-bg: #fbeeeb; --error-border: #efc6bf; --error-text: #a91d1d; --shadow-popover: 0 8px 24px rgba(41, 33, 25, 0.12);
  --chart-good: #15803d; --chart-warn: #c26a05; --chart-bad: #dc2626; --chart-info: #2563eb; --chart-neutral: #8b847a;
  --chart-system: #9333ea; --chart-system-text: #ffffff; --chart-compartments: #2563eb; --chart-compartments-text: #ffffff;
  --chart-facts: #f2b739; --chart-facts-text: #1a1a1a; --chart-memories: #15803d; --chart-memories-text: #ffffff;
  --chart-conversation: #c4bcb1; --chart-conversation-text: #1a1a1a;
  color-scheme: light;
}
.mcp * { margin: 0; padding: 0; box-sizing: border-box; }
.mcp [hidden] { display: none !important; }
.mcp :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.mcp .project-detail-bar { display: flex; align-items: center; gap: 8px; padding: 14px 20px 12px; flex-wrap: wrap; border-bottom: 1px solid var(--border); }
.mcp .project-detail-title { font-size: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; max-width: 40%; }
.mcp .project-detail-tabs { display: flex; flex-wrap: wrap; gap: 2px; margin-left: auto; }
.mcp .project-tab { background: transparent; border: none; border-bottom: 2px solid transparent; color: var(--text-secondary); font: inherit; font-size: 13px; padding: 6px 12px; cursor: pointer; }
.mcp .project-tab:hover { color: var(--text-primary); }
.mcp .project-tab.active { color: var(--accent); border-bottom-color: var(--accent); }
.mcp .project-detail-body { display: flex; flex-direction: column; min-width: 0; padding-top: 12px; }
.mcp .btn { display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: var(--radius-md); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; border: 1px solid var(--border); background: var(--bg-card); color: var(--text-primary); }
.mcp .btn:hover { background: var(--bg-hover); border-color: var(--border-light); }
.mcp .btn.sm { padding: 3px 8px; font-size: 11px; }
.mcp .card { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 12px 14px; min-width: 0; }
.mcp .card:hover { border-color: var(--border-light); }
.mcp button.card { cursor: pointer; }
.mcp .card-title { font-size: 13px; font-weight: 500; margin-bottom: 4px; }
.mcp .card-meta { font-size: 11px; color: var(--text-secondary); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; overflow-wrap: anywhere; }
.mcp .pill { display: inline-flex; flex-shrink: 0; align-items: center; padding: 1px 6px; border-radius: 10px; font-size: 10px; font-weight: 500; letter-spacing: 0.02em; }
.mcp .pill.harness { font-size: 9px; line-height: 1.3; text-transform: uppercase; }
.mcp .pill.green { background: color-mix(in srgb, var(--green) 15%, transparent); color: var(--green); }
.mcp .pill.blue { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
.mcp .pill.gray { background: color-mix(in srgb, var(--text-secondary) 15%, transparent); color: var(--text-secondary); }
.mcp .pill.purple { background: color-mix(in srgb, var(--purple) 15%, transparent); color: var(--purple); }
.mcp .pill.indigo { background: color-mix(in srgb, var(--indigo) 15%, transparent); color: var(--indigo); }
.mcp .pill.amber { background: color-mix(in srgb, var(--amber) 15%, transparent); color: var(--amber); }
.mcp .pill.red { background: color-mix(in srgb, var(--red) 15%, transparent); color: var(--red); }
.mcp .id-text { font-family: var(--mono-font); font-size: 11px; font-weight: 400; color: var(--text-quiet); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcp .id-text.selectable { user-select: all; cursor: text; }
.mcp .list-gap { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.mcp .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 40px 20px; color: var(--text-muted); text-align: center; gap: 8px; }
.mcp .empty-state-icon { font-size: 32px; opacity: 0.5; }
.mcp .mcp-note { padding: 7px 9px; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 12px; color: var(--text-secondary); }
@media (max-width: 600px) {
  .mcp .project-detail-bar { padding: 10px; }
  .mcp .project-detail-title { max-width: 60%; }
}
`;
