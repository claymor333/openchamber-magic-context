// The Config page while it can change a file: the rows of config-editor.css of the Magic Context
// dashboard v0.21.7 (MIT License, see THIRD_PARTY_NOTICES.md). Every rule is below `.config-editing`,
// so that the page with editing off stays as it was. The panel of the page is narrower here than in
// the dashboard, so the two columns start below the dashboard's 640 px.
export const configEditStyles = `
.mc-config .config-editing .config-form-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
.mc-config .config-editing .config-form-bar[hidden] { display: none; }
.mc-config .config-editing .config-save { min-width: 110px; justify-content: center; }
.mc-config .config-editing .config-save[aria-disabled="true"] { opacity: 0.45; }
.mc-config .config-editing .config-said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.mc-config .config-editing .config-section-panel { container: config-section / inline-size; }
.mc-config .config-editing .config-field { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 4px 24px; padding: 14px 0; border-bottom: 1px solid var(--border); }
.mc-config .config-editing .config-field:last-child { border-bottom: 0; }
.mc-config .config-editing .config-field > .config-field-header { grid-column: 1; grid-row: 1; }
.mc-config .config-editing .config-field > .config-field-desc { grid-column: 1; grid-row: 2; }
.mc-config .config-editing .config-field > details.config-help { grid-column: 1; grid-row: 3; }
.mc-config .config-editing .config-field > .config-control { grid-column: 2; grid-row: 1 / span 3; align-self: start; }
.mc-config .config-editing .config-field > :is(.config-switched, .config-numeric) { width: 156px; justify-self: end; }
.mc-config .config-editing .config-field > .config-control.config-wide { grid-column: 1 / -1; grid-row: auto; }
.mc-config .config-editing .config-harness-tabs { display: flex; flex-wrap: wrap; gap: 4px; padding-top: 12px; }
.mc-config .config-editing .config-harness-tab { padding: 4px 12px; border: 0; border-radius: 12px; background: transparent; color: var(--text-secondary); font: 500 12px var(--sans-font); cursor: pointer; }
.mc-config .config-editing .config-harness-tab:hover { background: var(--bg-hover); color: var(--text-primary); }
.mc-config .config-editing .config-harness-tab[aria-pressed="true"] { background: var(--bg-active); color: var(--accent); font-weight: 600; }
.mc-config .config-editing .config-harness-tab[data-unsaved]::after { content: "•"; padding-left: 4px; color: var(--accent); }
.mc-config .config-editing .config-agent-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 14px 0; }
.mc-config .config-editing .config-agent-grid[hidden] { display: none; }
.mc-config .config-editing .config-agent-card { min-width: 0; padding: 4px 16px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-panel); }
.mc-config .config-editing .config-agent-card h3 { margin: 0; padding-top: 12px; font-size: 12px; }
.mc-config .config-editing .config-switched { flex-direction: column; align-items: flex-start; gap: 0; }
.mc-config .config-editing .config-field > .config-switched:has(> .toggle-slider) { flex-direction: row; gap: 8px; }
.mc-config .config-editing .config-switched > .config-inherited { padding-left: 40px; font-size: 10px; color: var(--text-secondary); }
.mc-config .config-editing .config-edit { font-family: var(--mono-font); }
.mc-config .config-editing .config-edit::placeholder { font-size: 11px; color: var(--text-secondary); }
.mc-config .config-editing .config-tasks > :is(.config-field-label, .config-field-desc) { display: block; margin-top: 4px; }
.mc-config .config-editing .config-task-note { margin: 8px 0; font-size: 11px; color: var(--text-secondary); }
.mc-config .config-editing .config-task-table { width: 100%; margin-top: 12px; border-collapse: collapse; text-align: left; table-layout: fixed; }
.mc-config .config-editing .config-task-table th { padding: 8px; border-bottom: 1px solid var(--border-light); font-size: 10px; font-weight: 500; text-align: left; color: var(--text-secondary); }
.mc-config .config-editing .config-task-table th:first-child { width: 34%; }
.mc-config .config-editing .config-task-table th:nth-child(2) { width: 22%; }
.mc-config .config-editing .config-task-table th:last-child { width: 60px; }
.mc-config .config-editing .config-task-table td { padding: 8px; border-bottom: 1px solid var(--border); font-size: 11px; vertical-align: top; overflow-wrap: anywhere; }
.mc-config .config-editing .config-task-table tr[hidden] { display: none; }
.mc-config .config-editing .config-task-table .config-field-desc { display: block; margin-top: 4px; font-size: 10px; }
.mc-config .config-editing .config-task-table .config-control { display: flex; flex-wrap: wrap; min-width: 0; }
.mc-config .config-editing .config-task-table .config-edit { width: 100%; min-width: 0; }
.mc-config .config-editing .config-schedule-btn { padding: 3px 0; border: 0; background: transparent; color: var(--text-primary); font: 600 12px var(--sans-font); text-align: left; cursor: pointer; }
.mc-config .config-editing .config-schedule-btn::after { content: " ⌄"; color: var(--text-secondary); }
.mc-config .config-editing .config-schedule-btn:hover { background: var(--bg-hover); }
.mc-config .config-editing .config-schedule-btn[data-unsaved]::before { content: "• "; color: var(--accent); }
.mc-config .config-editing .config-task-table .config-task-detail > td { padding: 12px 16px; background: var(--bg-panel); }
.mc-config .config-editing .config-task-edit-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
.mc-config .config-editing .config-task-param { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.mc-config .config-editing .config-task-param > .config-edit { flex: none; }
.mc-config .config-editing .config-task-title { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mc-config .config-editing .config-inherited.invalid { color: var(--red); }
.mc-config .config-editing .config-overrides { padding: 14px 0; border-bottom: 1px solid var(--border); }
.mc-config .config-editing .config-overrides > summary { font-size: 12px; cursor: pointer; }
.mc-config .config-editing .config-overrides > summary .config-inherited { margin-left: 8px; }
@container config-section (min-width: 640px) {
  .mc-config .config-editing .config-field { grid-template-columns: minmax(0, 1fr) minmax(320px, 1.3fr); }
}
@container config-section (max-width: 440px) {
  .mc-config .config-editing .config-field { grid-template-columns: minmax(0, 1fr); }
  .mc-config .config-editing .config-field > :is(.config-field-header, .config-field-desc, details.config-help, .config-control) { grid-column: 1; grid-row: auto; }
  .mc-config .config-editing .config-field > :is(.config-switched, .config-numeric) { width: 100%; justify-self: stretch; }
  .mc-config .config-editing .config-field > .config-control { order: 1; }
  .mc-config .config-editing .config-task-table thead { display: none; }
  .mc-config .config-editing .config-task-table :is(tbody, tr, td) { display: block; }
  .mc-config .config-editing .config-task-table td { border-bottom: 0; padding: 4px 0; }
  .mc-config .config-editing .config-task-table .config-task-row { padding: 8px 0; border-bottom: 1px solid var(--border); }
  .mc-config .config-editing .config-task-table .config-task-detail > td { padding: 12px; }
}
`;
