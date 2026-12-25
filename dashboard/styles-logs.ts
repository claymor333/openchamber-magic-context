// Styles of the Logs view.
export const logsStyles = `
@media (max-width: 600px) {
  .mc-logs { height: max(240px, calc(100vh - 380px)); }
}
.mc-filters { justify-content: flex-start; }
.mc-filters input[type="search"] { flex: 1 1 200px; width: auto; }
.mc-logs { height: max(240px, calc(100vh - 290px)); overflow-y: auto; overscroll-behavior: contain; border: 1px solid var(--interactive-border, var(--oc-border)); border-radius: var(--radius, var(--oc-radius)); padding: 0 8px; }
.mc-log { padding: 5px 0; border-bottom: 1px solid var(--interactive-border, var(--oc-border)); }
.mc-log-text { font-family: var(--oc-mono, monospace); font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 16em; overflow-y: auto; }
`;
