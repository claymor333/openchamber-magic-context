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
`;
