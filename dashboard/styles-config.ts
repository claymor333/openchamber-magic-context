// Styles of the Config view, ported from config-editor.css of the Magic Context dashboard v0.21.7
// (MIT License, see THIRD_PARTY_NOTICES.md). The cards and controls are in styles-shared.ts.
export const configStyles = `
.mc-config .config-editor { display: flex; flex-direction: column; gap: 12px; min-width: 0; container-type: inline-size; }
.mc-config .config-action-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 16px; padding: 14px 18px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--bg-panel); }
.mc-config .config-file-meta { flex: 1 1 280px; min-width: 0; display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--text-secondary); }
.mc-config .config-file-meta code { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--mono-font); }
.mc-config .config-file-meta span { font-size: 10px; color: var(--text-quiet); }
.mc-config .config-keys-toggle { display: flex; align-items: center; gap: 8px; min-height: 28px; border: 0; background: transparent; font-family: var(--sans-font); font-size: 11px; color: var(--text-secondary); cursor: pointer; }
.mc-config .toggle-slider { position: relative; width: 32px; height: 18px; flex-shrink: 0; border-radius: 9px; background: var(--chart-track); }
.mc-config .toggle-slider::before { content: ""; position: absolute; top: 3px; left: 3px; width: 12px; height: 12px; border-radius: 50%; background: var(--text-secondary); transition: transform var(--transition-fast); }
.mc-config .toggle-slider.on, .mc-config .config-keys-toggle[aria-pressed="true"] .toggle-slider { background: color-mix(in srgb, var(--accent) 20%, transparent); }
.mc-config .toggle-slider.on::before, .mc-config .config-keys-toggle[aria-pressed="true"] .toggle-slider::before { transform: translateX(14px); background: var(--accent); }
.mc-config .config-workspace { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 12px; }
.mc-config .config-section-index { display: flex; gap: 2px; overflow-x: auto; padding: 4px; }
.mc-config .config-index-eyebrow, .mc-config .config-section-index p { display: none; }
.mc-config .config-section-item { display: flex; flex-shrink: 0; gap: 10px; align-items: baseline; padding: 8px 12px; border: 0; border-radius: var(--radius-md); background: transparent; font-family: var(--sans-font); font-size: 12px; text-align: left; color: var(--text-secondary); cursor: pointer; }
.mc-config .config-section-number { font: 10px var(--mono-font); opacity: 0.7; }
.mc-config .config-section-item:hover { background: var(--bg-hover); color: var(--text-primary); }
.mc-config .config-section-item[aria-current="page"] { background: var(--bg-active); color: var(--accent); }
.mc-config .config-panels { min-width: 0; }
.mc-config .config-section-panel { min-width: 0; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--bg-card); }
.mc-config .config-section-panel[hidden] { display: none; }
.mc-config .config-section-panel h2 { padding-bottom: 12px; border-bottom: 1px solid var(--border); color: var(--accent); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; }
.mc-config .config-field { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 4px 24px; padding: 14px 0; border-bottom: 1px solid var(--border); }
.mc-config .config-field:last-child { border-bottom: 0; }
.mc-config .config-field-header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; min-width: 0; }
.mc-config .config-field-label { font-size: 13px; font-weight: 600; }
.mc-config .config-field-key { display: none; width: 100%; font-family: var(--mono-font); font-size: 10px; color: var(--text-secondary); overflow-wrap: anywhere; }
.mc-config .show-config-keys .config-field-key { display: block; }
.mc-config .config-restart-badge { padding: 1px 5px; border: 1px solid var(--restart-border); border-radius: var(--radius-sm); color: var(--amber); font-size: 9px; white-space: nowrap; }
.mc-config .config-field-desc { font-size: 11px; line-height: 1.4; color: var(--text-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.mc-config .config-control { display: flex; flex-wrap: wrap; align-items: center; align-self: start; gap: 8px; min-width: 0; min-height: 31px; }
.mc-config .config-input { padding: 5px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-input); }
.mc-config .config-value { min-width: 0; font-family: var(--mono-font); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.mc-config .unset .config-value { color: var(--text-secondary); }
.mc-config .config-inherited { font-size: 11px; color: var(--text-quiet); }
.mc-config .toggle-label .config-inherited { display: block; margin-top: 4px; font-size: 10px; color: var(--text-secondary); }
.mc-config .config-hint { font-size: 11px; }
.mc-config .config-field-header { position: relative; }
.mc-config .config-help-button { width: 17px; height: 17px; padding: 0; border: 1px solid var(--border-light); border-radius: 50%; background: transparent; font-family: var(--sans-font); font-size: 11px; color: var(--text-secondary); cursor: pointer; }
.mc-config .config-help-popover { position: absolute; top: 100%; left: 0; z-index: 20; box-sizing: border-box; width: min(260px, 100%); padding: 16px; background: var(--bg-panel); border: 1px solid var(--border-light); border-radius: var(--radius-lg); box-shadow: var(--shadow-popover); font-size: 12px; }
.mc-config .config-help-popover[hidden] { display: none; }
.mc-config .config-help-popover p { margin: 8px 0 12px; line-height: 1.6; color: var(--text-secondary); }
.mc-config .config-help-popover a { color: var(--accent); }
.mc-config details.config-help { font-size: 11px; line-height: 1.6; color: var(--text-secondary); }
.mc-config details.config-help summary { cursor: pointer; }
.mc-config details.config-help p, .mc-config details.config-help ul { margin: 6px 0 0; }
.mc-config .config-projects { display: flex; flex-direction: column; gap: 8px; }
.mc-config .config-count { font-size: 12px; color: var(--text-secondary); }
.mc-config .config-project { display: block; width: 100%; font-family: var(--sans-font); text-align: left; color: var(--text-primary); cursor: pointer; }
.mc-config .config-project .card-title { display: flex; align-items: center; gap: 8px; }
.mc-config .config-back { margin-bottom: 12px; }
@container (min-width: 660px) {
  .mc-config .config-workspace { grid-template-columns: 188px minmax(0, 1fr); gap: 24px; }
  .mc-config .config-section-index { position: sticky; top: 0; flex-direction: column; overflow: visible; padding: 12px 12px 12px 0; border-right: 1px solid var(--border); }
  .mc-config .config-index-eyebrow { display: block; padding: 0 12px 12px; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-secondary); }
  .mc-config .config-section-index p { display: block; margin: 24px 12px; font-size: 11px; line-height: 1.6; color: var(--text-secondary); }
  .mc-config .config-section-panel { padding: 16px 20px; }
}
@container (min-width: 900px) {
  .mc-config .config-field { grid-template-columns: minmax(0, 1fr) minmax(320px, 1.3fr); }
  .mc-config .config-field > .config-field-header { grid-column: 1; grid-row: 1; }
  .mc-config .config-field > .config-field-desc { grid-column: 1; grid-row: 2; }
  .mc-config .config-field > details.config-help { grid-column: 1; grid-row: 3; }
  .mc-config .config-field > .config-control { grid-column: 2; grid-row: 1 / span 2; }
}
.mc-config .config-form-bar { display: flex; flex-direction: column; gap: 6px; padding: 10px 0 0; }
.mc-config .config-form-notes:empty, .mc-config .config-form-status:empty, .mc-config .config-edited .config-inherited:empty { display: none; }
.mc-config .config-form-notes p, .mc-config .config-form-status { margin: 0; font-size: 12px; }
.mc-config .config-form-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mc-config .config-form-actions[hidden] { display: none; }
.mc-config .config-form-bar [aria-disabled="true"], .mc-config .config-add [aria-disabled="true"], .mc-config .config-switch[aria-disabled="true"], .mc-config .config-edited [aria-disabled="true"] { opacity: 0.5; cursor: default; }
.mc-config .config-section-item[data-unsaved]::after { content: "•"; margin-left: auto; padding-left: 6px; color: var(--accent); }
.mc-config .config-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 28px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.mc-config .config-edit { flex: 1 1 140px; min-width: 0; max-width: 100%; min-height: 30px; padding: 4px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-input); color: var(--text-primary); font: inherit; font-size: 12px; }
.mc-config .config-edit[readonly] { opacity: 0.6; }
.mc-config .config-edit[aria-invalid="true"] { border-color: var(--chart-bad); }
.mc-config .config-add { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 0 14px; border-bottom: 1px solid var(--border); }
.mc-config .config-add .config-inherited { flex: 1 0 100%; }
.mc-config .config-list { display: flex; flex-direction: column; gap: 6px; flex: 1 0 100%; }
.mc-config .config-list:empty { display: none; }
.mc-config .config-list-item { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mc-config .config-list-item code { min-width: 0; overflow-wrap: anywhere; }
.mc-config .model-pick[hidden] { display: none; }
`;
