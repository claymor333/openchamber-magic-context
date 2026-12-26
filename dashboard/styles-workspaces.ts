// Styles of the Workspaces view, after the Workspaces page of the Magic Context dashboard v0.21.7
// (MIT License, see THIRD_PARTY_NOTICES.md). The cards, pills, and headings are in styles-shared.ts.
export const workspacesStyles = `
.mc-workspaces { --checkbox-border: var(--border-light); }
:root[data-theme="light"] .mc-workspaces { --checkbox-border: var(--border-control); }
.mc-workspaces .ws-label { display: block; font-size: 11px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.mc-workspaces .ws-name { font-size: 14px; font-weight: 500; overflow-wrap: anywhere; }
.mc-workspaces .category-header { margin: 14px 0 8px; padding: 8px 0 0; }
.mc-workspaces .share-categories-row { display: flex; flex-wrap: wrap; gap: 8px 18px; list-style: none; }
.mc-workspaces .share-category-label { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; line-height: 1; }
.mc-workspaces .ws-mark { position: relative; flex-shrink: 0; width: 14px; height: 14px; border: 1px solid var(--checkbox-border); border-radius: 3px; background: var(--bg-card); }
.mc-workspaces [data-shared="true"] .ws-mark { border-color: var(--accent); background: var(--accent); }
.mc-workspaces [data-shared="true"] .ws-mark::after { content: ""; position: absolute; top: 1px; left: 4px; width: 3px; height: 7px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
.mc-workspaces .ws-hidden-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.mc-workspaces .share-category-label { position: relative; }
.mc-workspaces .ws-member { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 6px; padding: 8px 10px; }
.mc-workspaces .ws-member .pill { max-width: 100%; overflow-wrap: anywhere; }
.mc-workspaces .ws-member-meta { min-width: 0; font-size: 12px; color: var(--text-muted); overflow-wrap: anywhere; }
.mc-workspaces .ws-not-ready { max-width: 480px; margin: 40px auto; }
.mc-workspaces .note { margin: 0 0 12px; }
.mc-workspaces .mc-unsaved { margin-bottom: 12px; }
/* With editing on. */
.mc-workspaces [hidden], .mc-workspaces .btn[hidden] { display: none; }
.mc-workspaces .btn[aria-disabled="true"], .mc-workspaces .btn[disabled] { opacity: 0.5; cursor: default; }
.mc-workspaces .btn.danger { background: #dc2626; border-color: var(--red); color: #fff; }
:root[data-theme="light"] .mc-workspaces .btn.danger { background: #991b1b; }
.mc-workspaces .btn.ghost { background: transparent; border-color: transparent; color: var(--text-secondary); }
.mc-workspaces .btn.ghost:hover { background: var(--bg-hover); color: var(--text-primary); }
.mc-workspaces .ws-create { display: flex; flex-wrap: wrap; gap: 8px; }
.mc-workspaces .ws-create .search-input { max-width: 240px; }
.mc-workspaces .ws-hint { font-size: 12px; color: var(--text-secondary); }
.mc-workspaces .ws-create-hint { margin: 6px 0 16px; }
.mc-workspaces .ws-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 8px; }
.mc-workspaces .ws-head-name { display: grid; gap: 6px; min-width: min(220px, 100%); }
.mc-workspaces .ws-name-input { width: 100%; max-width: 260px; }
.mc-workspaces .ws-unsaved { font-size: 12px; color: var(--text-muted); }
.mc-workspaces .ws-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.mc-workspaces .ws-head + .ws-hint { margin-top: 8px; }
.mc-workspaces .share-category-label { cursor: pointer; user-select: none; }
.mc-workspaces .share-category-label input { appearance: none; -webkit-appearance: none; position: relative; flex-shrink: 0; width: 14px; height: 14px; border: 1px solid var(--checkbox-border); border-radius: 3px; background: var(--bg-card); cursor: pointer; }
.mc-workspaces .share-category-label input:hover, .mc-workspaces .share-category-label input:checked { border-color: var(--accent); }
.mc-workspaces .share-category-label input:checked { background: var(--accent); }
.mc-workspaces .share-category-label input:checked::after { content: ""; position: absolute; top: 1px; left: 4px; width: 3px; height: 7px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
.mc-workspaces .ws-push { margin-left: auto; }
.mc-workspaces .ws-member[data-removed] { opacity: 0.62; }
.mc-workspaces .ws-member[data-removed] .pill, .mc-workspaces .ws-member[data-removed] .ws-member-meta { text-decoration: line-through; }
.mc-workspaces .ws-member .search-input { flex: 0 1 140px; }
.mc-workspaces .ws-add { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
.mc-workspaces .ws-add .search-input { max-width: 160px; }
.mc-workspaces .ws-add-button { margin-top: 8px; }
.mc-workspaces .ws-error { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 0 0 12px; padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--red) 45%, transparent); border-radius: var(--radius-md); background: color-mix(in srgb, var(--red) 12%, transparent); color: var(--red); font-size: 12px; overflow-wrap: anywhere; }
`;
