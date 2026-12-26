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
.mc-config .config-editing .config-switched { flex-direction: column; align-items: flex-start; gap: 0; }
.mc-config .config-editing .config-switched > .config-inherited { padding-left: 40px; font-size: 10px; color: var(--text-secondary); }
.mc-config .config-editing .config-edit { font-family: var(--mono-font); }
.mc-config .config-editing .config-edit::placeholder { font-size: 11px; color: var(--text-secondary); }
@container config-section (min-width: 640px) {
  .mc-config .config-editing .config-field { grid-template-columns: minmax(0, 1fr) minmax(320px, 1.3fr); }
}
@container config-section (max-width: 440px) {
  .mc-config .config-editing .config-field { grid-template-columns: minmax(0, 1fr); }
  .mc-config .config-editing .config-field > :is(.config-field-header, .config-field-desc, details.config-help, .config-control) { grid-column: 1; grid-row: auto; }
  .mc-config .config-editing .config-field > :is(.config-switched, .config-numeric) { width: 100%; justify-self: stretch; }
}
`;
