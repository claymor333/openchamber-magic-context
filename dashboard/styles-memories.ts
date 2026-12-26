// Styles of the Memories tab, from the dashboard's styles.css. The shared parts of the project page are
// in styles-project.ts.
export const memoryStyles = `
.mcp :where(.mcp-memories) .memory-card { display: flex; gap: 10px; align-items: flex-start; width: 100%; text-align: left; font: inherit; color: inherit; }
.mcp :where(.mcp-memories) .memory-card-body { flex: 1 1 auto; min-width: 0; }
.mcp .mcp-memory-title { overflow-wrap: anywhere; }
.mcp .mcp-memory-id { color: var(--text-muted); margin-right: 6px; }
.mcp .mcp-embedded { color: var(--accent); }
.mcp .mcp-not-embedded { color: var(--text-muted); }
.mcp .mcp-category-name { min-width: 0; overflow-wrap: anywhere; }
.mcp .bulk-action-link { background: none; border: none; color: var(--accent); font: inherit; font-size: 12px; cursor: pointer; padding: 0; align-self: flex-start; }
.mcp .bulk-action-link:hover { text-decoration: underline; }
.mcp :where(.mcp-memories) button.category-header.clickable { width: 100%; border: none; background: transparent; cursor: pointer; text-align: left; font-family: inherit; }
.mcp :where(.mcp-memories) .category-header.clickable:hover { color: var(--text-primary); }
.mcp .category-divider { flex: 1; height: 1px; background: var(--border); }
.mcp .category-header.clickable:hover .category-divider { background: var(--border-control); }
.mcp .category-chevron { display: inline-block; width: 14px; text-align: center; font-size: 10px; color: var(--text-muted); }
.mcp .category-chevron.collapsed { transform: rotate(-90deg); }
.mcp .category-page-status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 0 4px 4px; font-size: 12px; }
.mcp .bulk-action-link[aria-disabled="true"] { cursor: default; opacity: 0.6; }
.mcp .memory-controls { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--text-secondary); }
.mcp .mcp-dot { color: var(--text-muted); }
.mcp :where(.mcp-memories) button.memory-card { cursor: pointer; }
/* Editing: the selection, its bar, and the controls of the panel. */
.mcp .mcp-memories .memory-card.selected { border-color: var(--accent); }
.mcp .mcp-memories .memory-card-checkbox { flex: 0 0 auto; display: flex; justify-content: center; min-width: 18px; padding-top: 2px; cursor: pointer; }
.mcp .mcp-memories .mcp-memory-open { flex: 1 1 auto; min-width: 0; padding: 0; border: none; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mcp .mcp-memories .tri-checkbox { width: 14px; height: 14px; margin: 0; flex-shrink: 0; accent-color: var(--accent); cursor: pointer; }
.mcp .mcp-memories .mcp-category-row { display: flex; align-items: center; gap: 8px; }
.mcp .mcp-memories .mcp-category-row > button.category-header { flex: 1; min-width: 0; }
.mcp .mcp-memories .mcp-bulk:empty { display: none; }
.mcp .mcp-memories .mcp-bulk { position: sticky; top: 0; z-index: 10; background: var(--bg-panel); }
.mcp .mcp-memories .bulk-action-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 20px; margin-bottom: 8px; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); font-size: 12px; }
.mcp .mcp-memories .bulk-action-left, .mcp .mcp-memories .bulk-action-count { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--text-secondary); }
.mcp .mcp-memories .bulk-action-right { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mcp .mcp-memories .bulk-action-bar .mcp-note { flex-basis: 100%; margin: 0; }
.mcp .mcp-memories .mcp-bulk > .mcp-write-message { margin: 0 20px 8px; }
.mcp .mcp-memories .btn[aria-disabled="true"] { cursor: default; opacity: 0.6; }
.mcp .mcp-memories .mcp-edit { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mcp .mcp-memories .mcp-edit-note { flex-basis: 100%; margin: 0; font-size: 11px; color: var(--text-secondary); }
.mcp .mcp-memories .mcp-edit > .mcp-write-message { flex-basis: 100%; margin: 0; }
.mcp .mcp-memories .mcp-editor { display: block; box-sizing: border-box; width: 100%; min-height: 150px; resize: vertical; padding: 12px; background: var(--bg-base); color: var(--text-primary); border: 1px solid var(--border-control); border-radius: var(--radius-md); font-family: var(--mono-font); font-size: 12px; line-height: 1.6; }
.mcp .mcp-memories .slide-panel > .mcp-text-actions { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 8px; }
.mcp .mcp-memories .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.mcp .mcp-memories .mcp-drafts:empty { display: none; }
.mcp .mcp-memories .mcp-drafts { display: flex; flex-direction: column; gap: 12px; margin: 0 20px 8px; }
.mcp .mcp-memories .mcp-draft { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--accent); border-radius: var(--radius-md); }
.mcp .mcp-memories .mcp-draft > p { margin: 0; }
.mcp .mcp-memories .mcp-draft > .mcp-editor { min-height: 90px; }
.mcp .mcp-memories .mcp-editor:read-only { opacity: 0.6; }
.mcp .mcp-memories .mcp-panel-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 12px; border-top: 1px solid var(--border); }
.mcp .mcp-memories .mcp-panel-actions > p { flex-basis: 100%; margin: 0; }
.mcp .mcp-memories .btn.danger { color: var(--danger); border-color: var(--danger); }
@media (max-width: 600px) { .mcp .mcp-memories .bulk-action-bar { padding-left: 10px; padding-right: 10px; } }
.mcp .slide-panel-overlay { position: fixed; inset: 0; z-index: 50; display: flex; justify-content: flex-end; }
.mcp button.slide-panel-backdrop { position: absolute; inset: 0; background: transparent; border: none; cursor: pointer; }
.mcp .slide-panel { position: relative; box-sizing: border-box; width: 420px; max-width: 90vw; background: var(--bg-panel); border-left: 1px solid var(--border); overflow-y: auto; padding: 20px; box-shadow: -8px 0 24px rgba(0, 0, 0, 0.35); font-size: 12px; }
.mcp .slide-panel > * + * { margin-top: 16px; }
.mcp .mcp-panel-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.mcp .mcp-panel-title { font-size: 15px; font-weight: 600; margin: 0; }
.mcp .slide-panel .kv-table td { vertical-align: top; }
.mcp .mcp-memory-full { background: var(--bg-base); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px; font-family: var(--mono-font); font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 200px; overflow-y: auto; }
.mcp .memory-mural-section { padding: 0 20px 12px; }
.mcp .mcp-mural { margin-top: 6px; padding: 12px; }
.mcp .mcp-mural-image { display: block; width: 100%; height: auto; max-height: 70vh; object-fit: contain; border-radius: var(--radius-sm); }
.mcp .mcp-mural .card-meta { margin-top: 8px; }
@media (max-width: 540px) { .mcp .memory-mural-section { padding-left: 10px; padding-right: 10px; } }
`;
