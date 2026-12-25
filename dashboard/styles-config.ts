// Styles of the Config view.
export const configStyles = `
.mc-settings { display: grid; grid-template-columns: minmax(0, 1fr); }
.mc-setting { padding: 4px 0; border-bottom: 1px solid var(--interactive-border, var(--oc-border)); overflow-wrap: anywhere; }
.mc-setting-head { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 0 12px; }
summary.mc-setting-head { cursor: pointer; list-style: none; }
summary.mc-setting-head .mc-setting-key::after { content: ' ⓘ'; color: var(--surface-muted-foreground, var(--oc-muted)); }
.mc-setting.unset .mc-setting-key, .mc-setting.unset .mc-setting-value { color: var(--surface-muted-foreground, var(--oc-muted)); }
.mc-setting-value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0; }
.mc-setting-about { margin: 4px 0 0; font-size: 11px; white-space: pre-wrap; }
.mc-projects { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.mc-project {
  display: grid; gap: 2px; justify-items: start; align-content: start; min-width: 0; padding: 8px 10px; cursor: pointer; font: inherit; color: inherit; text-align: left;
  background: transparent; border: 1px solid var(--interactive-border, var(--oc-border)); border-radius: var(--radius, var(--oc-radius)); overflow-wrap: anywhere;
}
.mc-project[aria-pressed="true"] { background: var(--surface-subtle, var(--oc-subtle)); border-color: var(--primary, var(--oc-primary)); }
@media (max-width: 600px) {
  .mc-setting-head { grid-template-columns: minmax(0, 1fr); }
}
`;
