// Styles of the Dreamer tab. Ported from styles.css of the Magic Context dashboard v0.21.7 (MIT
// License, see THIRD_PARTY_NOTICES.md), including where one of its rules wins over another.
export const dreamerStyles = `
.mcp .mcp-dreamer { padding: 0 20px 20px; min-width: 0; }
.mcp .status-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; display: inline-block; }
.mcp .status-dot.green { background: var(--chart-good); }
.mcp .status-dot.amber { background: var(--chart-warn); }
.mcp .status-dot.red { background: var(--chart-bad); }
.mcp .status-dot.gray { background: var(--chart-neutral); opacity: 0.5; }
.mcp .dreamer-note { margin-bottom: 12px; }
.mcp .dreamer-embedded { margin-bottom: 24px; }
.mcp .dreamer-embedded-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.mcp .dreamer-project-identity { font-family: var(--mono-font); font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; max-width: 100%; }
.mcp .dreamer-unread { margin-bottom: 14px; }
.mcp .dreamer-task-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr)); gap: 12px; }
.mcp .dreamer-task-card { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg-card); min-height: 184px; min-width: 0; }
.mcp .dreamer-task-card.off { opacity: 0.62; }
.mcp .dreamer-task-card.on:hover { border-color: color-mix(in srgb, var(--accent) 50%, var(--border)); }
.mcp .dreamer-task-card-top { display: flex; align-items: flex-start; gap: 10px; }
.mcp .dreamer-task-icon { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; flex: 0 0 32px; border-radius: 8px; background: var(--bg-hover); color: var(--text-secondary); }
.mcp .dreamer-task-icon.light-green { color: var(--green); background: color-mix(in srgb, var(--green) 14%, transparent); }
.mcp .dreamer-task-icon.light-red { color: var(--red); background: color-mix(in srgb, var(--red) 14%, transparent); }
.mcp .dreamer-task-card-titles { flex: 1; min-width: 0; }
.mcp .dreamer-task-card-label { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text-primary); }
.mcp .dreamer-task-card-name { font-family: var(--mono-font); font-size: 10px; color: var(--text-secondary); opacity: 0.7; overflow-wrap: anywhere; }
.mcp .dreamer-task-card-desc { font-size: 11px; line-height: 1.45; color: var(--text-secondary); }
.mcp .dreamer-task-card-foot { font-size: 11px; color: var(--text-secondary); margin-top: auto; }
.mcp .dreamer-task-card-next { opacity: 0.75; }
.mcp .dreamer-task-card-disabled { font-style: italic; opacity: 0.7; }
:root[data-theme="light"] .mcp .dreamer-task-card-name,
:root[data-theme="light"] .mcp .dreamer-task-card-next,
:root[data-theme="light"] .mcp .dreamer-task-card-disabled { opacity: 1; color: var(--text-muted); }
.mcp .dreamer-task-card-error { display: flex; align-items: flex-start; gap: 6px; padding: 6px 8px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--red) 35%, transparent); background: color-mix(in srgb, var(--red) 10%, transparent); color: var(--red); font-size: 11px; }
.mcp .dreamer-task-card-error.resumable { color: var(--amber); border-color: color-mix(in srgb, var(--amber) 35%, transparent); background: color-mix(in srgb, var(--amber) 10%, transparent); }
.mcp .dreamer-task-card-error svg { flex: 0 0 13px; margin-top: 1px; }
.mcp .dreamer-task-card-error-text { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; min-width: 0; }
.mcp .dreamer-hint { font-size: 11px; }
.mcp .dreamer-hint code { font-family: var(--mono-font); }
.mcp .kv-table.dream-run-flat-table td, .mcp .kv-table.dream-run-flat-table th { padding: 5px 12px 5px 0; white-space: nowrap; vertical-align: top; overflow-wrap: normal; }
.mcp .kv-table.dream-run-flat-table td { color: var(--text-primary); }
.mcp .kv-table.dream-run-flat-table td:first-child { color: var(--text-secondary); width: auto; }
.mcp .dream-run-flat-table td.dream-run-task-detail { max-width: 360px; overflow: hidden; text-overflow: ellipsis; }
.mcp .dream-run-flat-table td.dream-run-task-detail.neutral { color: var(--text-secondary); }
/* In the dashboard the rule of the last column wins over the error colour. */
.mcp .dream-run-flat-table td.dream-run-task-detail.error { color: var(--text-secondary); }
.mcp .dream-run-flat-row.clickable { cursor: pointer; }
.mcp .dream-run-flat-row.clickable:hover td { background: var(--bg-hover); }
.mcp .dream-run-flat-mem { border: 0; background: transparent; cursor: pointer; color: var(--text-secondary); font-family: var(--mono-font); font-size: 11px; }
.mcp .dream-run-status { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 999px; font-size: 12px; font-weight: 700; }
.mcp .dream-run-status.success { background: color-mix(in srgb, var(--green) 15%, transparent); color: var(--green); }
.mcp .dream-run-status.error { background: color-mix(in srgb, var(--red) 15%, transparent); color: var(--red); }
.mcp .kv-table.dream-run-flat-table tr.dream-run-flat-detail-row td { white-space: normal; padding: 4px 0 10px; }
/* The table is wider than a narrow page. What a run changed stays in view. */
.mcp .dreamer-detail { position: sticky; left: 0; max-width: min(1030px, 100cqw); }
.mcp .dream-run-memory-detail { margin-top: 10px; display: flex; flex-direction: column; gap: 12px; }
.mcp .dream-run-memory-detail-empty { margin-top: 8px; font-size: 11px; color: var(--text-muted); }
.mcp .dream-run-memory-detail-error { color: var(--danger); }
.mcp .dream-run-memory-detail-retry { margin-left: 6px; padding: 1px 8px; font: inherit; font-size: 11px; cursor: pointer; border: 1px solid var(--border); border-radius: 4px; background: transparent; color: inherit; }
.mcp .dream-run-memory-group-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); margin-bottom: 4px; }
.mcp .dream-run-memory-item { display: flex; gap: 8px; align-items: baseline; padding: 3px 0; font-size: 12px; border-top: 1px solid var(--border); }
.mcp .dream-run-memory-cat { flex: 0 0 auto; font-family: var(--mono-font); font-size: 10px; color: var(--text-muted); min-width: 120px; }
.mcp .dream-run-memory-content { color: var(--text-secondary); white-space: pre-wrap; word-break: break-word; min-width: 0; }
@media (max-width: 600px) {
  .mcp .mcp-dreamer { padding-left: 10px; padding-right: 10px; }
  .mcp .dream-run-memory-item { flex-direction: column; gap: 2px; }
}
.mcp .dreamer-toggle { position: relative; flex-shrink: 0; width: 34px; height: 20px; margin-left: auto; padding: 0; border: 1px solid var(--border-light); border-radius: 999px; background: var(--bg-subtle, transparent); cursor: pointer; }
.mcp .dreamer-toggle.on { background: var(--chart-good); border-color: var(--chart-good); }
.mcp .dreamer-toggle-knob { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--text-secondary); }
.mcp .dreamer-toggle.on .dreamer-toggle-knob { left: 16px; background: var(--bg-panel); }
.mcp .dreamer-toggle[aria-disabled="true"] { opacity: 0.5; cursor: default; }
.mcp .dreamer-arm-note { font-size: 11px; color: var(--chart-warn, var(--text-primary)); }
.mcp .dreamer-gear { flex-shrink: 0; min-width: 28px; min-height: 28px; padding: 0 6px; border: 1px solid var(--border); border-radius: var(--radius-md, 6px); background: transparent; color: var(--text-secondary); cursor: pointer; }
.mcp .dreamer-save-status { margin: 4px 0; font-size: 12px; color: var(--text-secondary); }
.mcp .dreamer-save-status:empty { display: none; }
.mcp .dreamer-editor { display: flex; flex-direction: column; gap: 8px; padding: 0 20px 12px; }
.mcp .dreamer-editor p { margin: 0; }
.mcp .dreamer-edit-row { display: flex; flex-wrap: wrap; gap: 6px 12px; padding: 8px 0; border-top: 1px solid var(--border); }
.mcp .dreamer-edit-name { display: flex; flex: 1 1 160px; flex-direction: column; min-width: 0; font-size: 12px; }
.mcp .dreamer-edit-name code { color: var(--text-secondary); font-size: 11px; overflow-wrap: anywhere; }
.mcp .dreamer-edit-fields { display: flex; flex: 3 1 260px; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; font-size: 12px; }
.mcp .dreamer-input { min-width: 0; max-width: 100%; min-height: 28px; padding: 2px 8px; border: 1px solid var(--border-light); border-radius: var(--radius-md, 6px); background: var(--bg-panel); color: var(--text-primary); font: inherit; }
.mcp .dreamer-input[readonly], .mcp .dreamer-input:disabled { opacity: 0.6; }
.mcp .dreamer-cron-human { color: var(--text-secondary); }
.mcp .dreamer-cron-human.invalid { color: var(--chart-bad); }
.mcp .dreamer-edit-threshold { display: flex; flex: 1 0 100%; flex-wrap: wrap; align-items: center; gap: 6px; }
.mcp .dreamer-edit-threshold input { width: 110px; }
.mcp .dreamer-edit-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.mcp .dreamer-edit-actions [aria-disabled="true"] { opacity: 0.5; cursor: default; }
.mcp .dreamer-harness { display: flex; flex-wrap: wrap; gap: 6px; }
.mcp .dreamer-harness [aria-pressed="true"] { border-color: var(--accent); }
.mcp .dreamer-edit-model { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 1 0 100%; }
.mcp .dreamer-edit-model .dreamer-input { flex: 1 1 140px; min-width: 0; }
`;
