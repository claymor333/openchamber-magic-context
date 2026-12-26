export const editingStyles = `
.mc-dialog-back { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, 0.55); }
.mc-dialog { display: flex; flex-direction: column; gap: 10px; width: min(420px, 100%); max-height: 100%; overflow-y: auto; padding: 16px; background: var(--bg-panel); color: var(--text-primary); border: 1px solid var(--border-light); border-radius: var(--radius-lg); box-shadow: var(--shadow-popover); overflow-wrap: anywhere; }
.mc-dialog-title { margin: 0; font-size: 14px; font-weight: 600; }
.mc-dialog p { margin: 0; font-size: 13px; }
.mc-dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.mc-dialog-actions .mc-danger { color: var(--chart-bad); border-color: var(--chart-bad); }
.mc-copies { flex-shrink: 0; border-top: 1px solid var(--border); }
.mc-copies-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 20px; font-size: 12px; color: var(--text-secondary); }
.mc-copies-failed { margin: 0; color: var(--chart-bad); }
.mc-copies > .mc-copies-failed { padding: 8px 20px; font-size: 12px; }
.mc-copies-done { margin: 0; padding: 8px 20px; font-size: 12px; color: var(--text-secondary); }
`;
