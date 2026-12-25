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
`;
