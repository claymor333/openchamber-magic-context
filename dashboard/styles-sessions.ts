// Styles of the Sessions tab. The shared parts of the project page are in styles-project.ts.
export const sessionStyles = `
.mcp .filter-bar { padding: 0 20px 12px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.mcp .search-input {
  flex: 1 1 200px; min-width: 0; background: var(--bg-card); border: 1px solid var(--border-control); border-radius: var(--radius-md);
  padding: 6px 10px; font: inherit; font-size: 12px; color: var(--text-primary);
}
.mcp .search-input:focus { border-color: var(--accent); }
.mcp .search-input::placeholder { color: var(--text-muted); }
.mcp .mcp-select {
  height: 28px; padding: 0 6px; background: var(--bg-card); border: 1px solid var(--border-control); border-radius: var(--radius-md);
  color: var(--text-primary); font: inherit; font-size: 12px; cursor: pointer;
}
.mcp .mcp-check { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); cursor: pointer; white-space: nowrap; user-select: none; }
.mcp .mcp-tab > .list-gap { padding: 0 20px; }
.mcp .mcp-session { display: block; width: 100%; text-align: left; font: inherit; color: inherit; }
.mcp .mcp-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mcp .mcp-session-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcp .mcp-end { padding: 8px 20px 20px; font-size: 11px; color: var(--text-muted); text-align: center; min-height: 1px; }
@media (max-width: 600px) {
  .mcp .filter-bar, .mcp .mcp-tab > .list-gap { padding-left: 10px; padding-right: 10px; }
}
`;
