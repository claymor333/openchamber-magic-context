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
.mcp .category-chevron { display: inline-block; width: 14px; text-align: center; font-size: 10px; color: var(--text-muted); }
.mcp .category-chevron.collapsed { transform: rotate(-90deg); }
.mcp .category-page-status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 0 4px 4px; font-size: 12px; }
.mcp .category-page-status .bulk-action-link[aria-disabled="true"] { cursor: default; opacity: 0.6; }
.mcp .memory-controls { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--text-secondary); }
.mcp .mcp-dot { color: var(--text-muted); }
`;
