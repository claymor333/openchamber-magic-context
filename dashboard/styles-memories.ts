// Styles of the Memories tab, from the dashboard's styles.css. The shared parts of the project page are
// in styles-project.ts, and the filter bar in styles-sessions.ts.
export const memoryStyles = `
.mcp .memory-card { display: flex; gap: 10px; align-items: flex-start; width: 100%; text-align: left; font: inherit; color: inherit; }
.mcp .memory-card-body { flex: 1 1 auto; min-width: 0; }
.mcp .mcp-memory-title { overflow-wrap: anywhere; }
.mcp .mcp-memory-id { color: var(--text-muted); margin-right: 6px; }
.mcp .mono { font-family: var(--mono-font); font-size: 11.5px; }
.mcp .mcp-embedded { color: var(--accent); }
.mcp .mcp-not-embedded { color: var(--text-muted); }
.mcp .mcp-category-name { min-width: 0; overflow-wrap: anywhere; }
.mcp .bulk-action-link { background: none; border: none; color: var(--accent); font: inherit; font-size: 12px; cursor: pointer; padding: 0; align-self: flex-start; }
.mcp .bulk-action-link:hover { text-decoration: underline; }
.mcp button.category-header.clickable { width: 100%; border: none; background: transparent; cursor: pointer; text-align: left; font-family: inherit; }
.mcp .category-header.clickable:hover { color: var(--text-primary); }
.mcp .category-divider { flex: 1; height: 1px; background: var(--border); }
.mcp .category-header.clickable:hover .category-divider { background: var(--border-control); }
.mcp .category-chevron { display: inline-block; width: 14px; text-align: center; font-size: 10px; color: var(--text-muted); }
.mcp .category-chevron.collapsed { transform: rotate(-90deg); }
.mcp .category-page-status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 0 4px 4px; font-size: 12px; }
.mcp .category-page-status .bulk-action-link[aria-disabled="true"] { cursor: default; opacity: 0.6; }
.mcp .memory-controls { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--text-secondary); }
.mcp .mcp-dot { color: var(--text-muted); }
.mcp button.memory-card { cursor: pointer; }
.mcp .slide-panel-overlay { position: fixed; inset: 0; z-index: 50; display: flex; justify-content: flex-end; }
.mcp button.slide-panel-backdrop { position: absolute; inset: 0; background: transparent; border: none; cursor: pointer; }
.mcp .slide-panel { position: relative; box-sizing: border-box; width: 420px; max-width: 90vw; background: var(--bg-panel); border-left: 1px solid var(--border); overflow-y: auto; padding: 20px; box-shadow: -8px 0 24px rgba(0, 0, 0, 0.35); font-size: 12px; }
.mcp .slide-panel > * + * { margin-top: 16px; }
.mcp .mcp-panel-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.mcp .mcp-panel-title { font-size: 15px; font-weight: 600; margin: 0; }
.mcp .kv-table { width: 100%; border-collapse: collapse; }
.mcp .kv-table td { padding: 4px 0; font-size: 12px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; vertical-align: top; }
.mcp .kv-table td:first-child { color: var(--text-secondary); padding-right: 12px; white-space: nowrap; width: 1%; }
.mcp .mcp-memory-full { background: var(--bg-base); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px; font-family: var(--mono-font); font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 200px; overflow-y: auto; }
.mcp .memory-mural-section { padding: 0 20px 12px; }
.mcp .mcp-mural { margin-top: 6px; padding: 12px; }
.mcp .mcp-mural-image { display: block; width: 100%; height: auto; max-height: 70vh; object-fit: contain; border-radius: var(--radius-sm); }
.mcp .mcp-mural .card-meta { margin-top: 8px; }
@media (max-width: 540px) { .mcp .memory-mural-section { padding-left: 10px; padding-right: 10px; } }
`;
