// Styles of the User Directives view. The cards and controls are in styles-shared.ts.
export const directivesStyles = `
.mc-directives .mc-counts { font-size: 12px; color: var(--text-secondary); }
.mc-directives .card-id { margin-right: 6px; }
.mc-directives .mc-candidates { margin-top: 24px; }
.mc-directives .card-actions, .mc-directives .mc-write-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
.mc-directives .btn.danger { background: #dc2626; border-color: var(--red); color: #fff; }
:root[data-theme="light"] .mc-directives .btn.danger { background: #991b1b; }
.mc-directives .btn[aria-disabled="true"] { opacity: 0.5; cursor: default; }
.mc-directives .code-editor { display: block; width: 100%; min-height: 80px; margin: 4px 0 8px; padding: 12px; background: var(--bg-base); border: 1px solid var(--border-control); border-radius: var(--radius-md); font-family: var(--mono-font); font-size: 12px; line-height: 1.6; color: var(--text-primary); resize: vertical; }
.mc-directives .mc-hint { flex-basis: 100%; font-size: 11px; color: var(--text-secondary); overflow-wrap: anywhere; }
.mc-directives .mc-hint:empty { display: none; }
.mc-directives .mc-stored { margin: 4px 0; padding: 6px 8px; border-left: 3px solid var(--amber); white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
.mc-directives .mc-write-message { flex-basis: 100%; margin-top: 6px; font-size: 12px; color: var(--red); overflow-wrap: anywhere; }
.mc-directives .mc-orphan { margin-bottom: 12px; }
`;
