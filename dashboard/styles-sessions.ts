// Styles of the Sessions tab. The shared parts of the project page are in styles-project.ts.
export const sessionStyles = `
.mcp .filter-bar { padding: 0 20px 12px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.mcp .search-input {
  flex: 1 1 200px; min-width: 0; background: var(--bg-card); border: 1px solid var(--border-control); border-radius: var(--radius-md);
  padding: 6px 10px; font: inherit; font-size: 12px; color: var(--text-primary);
}
.mcp .search-input:focus { border-color: var(--accent); }
.mcp .search-input::placeholder { color: var(--text-muted); }
.mcp .mcp-select {
  height: 28px; padding: 0 6px; background: var(--bg-card); border: 1px solid var(--border-control); border-radius: var(--radius-md);
  color: var(--text-primary); font: inherit; font-size: 12px; cursor: pointer;
}
.mcp .mcp-check { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); cursor: pointer; white-space: nowrap; user-select: none; }
.mcp .mcp-tab > .list-gap { padding: 0 20px; }
.mcp .mcp-session { display: block; width: 100%; text-align: left; font: inherit; color: inherit; }
.mcp .mcp-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mcp .mcp-session-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcp .mcp-end { padding: 8px 20px 20px; font-size: 11px; color: var(--text-muted); text-align: center; min-height: 1px; }
.mcp .section-header { display: flex; align-items: center; gap: 8px; padding: 4px 20px 12px; min-width: 0; }
.mcp .mcp-heading { min-width: 0; font-size: 16px; font-weight: 600; letter-spacing: -0.005em; overflow-wrap: anywhere; }
.mcp .tab-pills { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 20px 12px; }
.mcp .tab-pill { padding: 4px 12px; border-radius: 12px; font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; border: none; background: transparent; color: var(--text-secondary); }
.mcp .tab-pill:hover { background: var(--bg-hover); color: var(--text-primary); }
.mcp .tab-pill.active { background: var(--bg-active); color: var(--accent); font-weight: 600; }
.mcp .mcp-summary { margin: 0 20px 12px; padding: 10px 14px; }
.mcp .mcp-part { padding: 0 20px 20px; }
.mcp .mcp-timeline { padding: 0 28px 12px 20px; min-width: 0; }
.mcp .timeline-bar { display: flex; height: 24px; border-radius: var(--radius-sm); overflow: hidden; background: var(--bg-card); border: 1px solid var(--border); }
.mcp .timeline-segment { height: 100%; min-width: 2px; border: none; cursor: pointer; }
.mcp .timeline-segment:hover { opacity: 0.8; }
.mcp .timeline-segment:focus-visible { outline-offset: -2px; }
.mcp .mcp-comp-toggle { display: block; width: 100%; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mcp .mcp-comp-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.mcp .mcp-comp-title { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; }
.mcp .mcp-seq { color: var(--text-muted); font-variant-numeric: tabular-nums; }
.mcp .mcp-dates, .mcp .mcp-arrow, .mcp .mcp-tier-label { font-size: 11px; font-weight: 400; color: var(--text-muted); }
.mcp .mcp-tiers { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 10px; }
.mcp .mcp-tier { border: none; font-family: inherit; cursor: pointer; }
.mcp .mcp-tier.empty { opacity: 0.45; }
.mcp .mcp-comp-body { margin-top: 10px; padding: 10px; background: var(--bg-base); border-radius: var(--radius-md); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.mcp .mcp-line { white-space: pre-wrap; color: var(--text-secondary); margin-bottom: 2px; min-height: 1.6em; }
.mcp .mcp-line.user { font-weight: 600; color: var(--text-primary); }
/* Stored text keeps its line breaks and never widens the page. */
.mcp .mcp-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; line-height: 1.6; }
.mcp .category-header { display: flex; align-items: center; gap: 8px; padding: 8px 0; font-size: 11px; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.05em; }
.mcp .category-count { color: var(--text-muted); font-weight: 400; }
.mcp .mcp-smart { border-left: 3px solid var(--accent); }
.mcp .mcp-trigger { margin-top: 8px; font-size: 11px; color: var(--text-secondary); overflow-wrap: anywhere; }
.mcp .mcp-trigger-label { font-weight: 500; margin-right: 4px; }
.mcp .mcp-note-state { margin-top: 6px; flex-wrap: wrap; }
.mcp .mcp-status { text-transform: uppercase; background: var(--badge-neutral-bg); color: var(--badge-neutral-text); }
.mcp .mcp-status.ready { background: var(--success); color: var(--on-accent); }
.mcp .mcp-reason { font-size: 11px; font-style: italic; color: var(--text-secondary); overflow-wrap: anywhere; }
.mcp .mcp-scroll { overflow-x: auto; min-width: 0; }
.mcp .kv-table { width: 100%; border-collapse: collapse; }
.mcp .kv-table th { padding: 4px 12px 6px 0; font-size: 11px; font-weight: 600; text-align: left; color: var(--text-secondary); border-bottom: 1px solid var(--border); white-space: nowrap; }
.mcp .kv-table td { padding: 4px 0; font-size: 12px; border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; color: var(--text-primary); overflow-wrap: anywhere; }
.mcp .kv-table td:first-child { color: var(--text-secondary); padding-right: 12px; white-space: nowrap; width: 1%; }
.mcp .historian-table th, .mcp .historian-table td { padding: 5px 10px 5px 0; vertical-align: top; }
.mcp .historian-table td:nth-child(n+2):nth-child(-n+6) { white-space: nowrap; }
.mcp .historian-table td.historian-error-cell { width: 1%; text-align: center; white-space: nowrap; }
.mcp .historian-error-icon { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border: 0; border-radius: 50%; background: var(--danger); color: #fff; font-size: 11px; font-weight: 700; cursor: pointer; }
.mcp .historian-error-text { position: sticky; left: 0; max-width: min(640px, 80vw); white-space: pre-wrap; overflow-wrap: anywhere; padding: 8px 10px; border: 1px solid var(--error-border); border-radius: var(--radius-md); background: var(--error-bg); color: var(--error-text); user-select: text; }
.mcp .historian-fallback { margin-left: 5px; vertical-align: middle; }
.mcp .mcp-breakdown { display: flex; height: 32px; border-radius: 8px; overflow: hidden; margin: 12px 0 20px; }
.mcp .mcp-segment { display: flex; align-items: center; justify-content: center; overflow: hidden; font-size: 11px; font-weight: 600; }
.mcp .mcp-tone.system { background: var(--chart-system); color: var(--chart-system-text); }
.mcp .mcp-tone.compartments { background: var(--chart-compartments); color: var(--chart-compartments-text); }
.mcp .mcp-tone.facts { background: var(--chart-facts); color: var(--chart-facts-text); }
.mcp .mcp-tone.memories { background: var(--chart-memories); color: var(--chart-memories-text); }
.mcp .mcp-tone.conversation { background: var(--chart-conversation); color: var(--chart-conversation-text); }
.mcp .mcp-legend-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; font-size: 13px; }
.mcp .mcp-swatch { width: 12px; height: 12px; border-radius: 3px; flex: 0 0 12px; }
.mcp .mcp-legend-label { flex: 1; display: flex; gap: 4px; min-width: 0; }
.mcp .mcp-legend-row .num { display: flex; gap: 4px; font-weight: 500; font-variant-numeric: tabular-nums; }
.mcp .mcp-legend-row.total { border-top: 1px solid var(--border); padding-top: 8px; margin-bottom: 0; font-weight: 600; }
.mcp .mcp-muted { color: var(--text-muted); font-size: 12px; font-weight: 400; }
.mcp .mcp-message-head { margin-bottom: 6px; flex-wrap: wrap; }
.mcp .mcp-time { font-size: 11px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.mcp .mcp-message-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; line-height: 1.6; color: var(--text-primary); }
.mcp .mcp-message-text.other { color: var(--text-secondary); font-style: italic; }
.mcp .mcp-group { display: block; width: 100%; text-align: left; font: inherit; color: inherit; border-left: 3px solid var(--accent); }
.mcp .mcp-group .mcp-row { flex-wrap: wrap; }
.mcp .mcp-group .mcp-session-title { flex-basis: 12em; }
.mcp .mcp-group .mcp-session-title { font-weight: 500; }
.mcp .mcp-group-hint { display: block; margin-top: 4px; font-size: 11px; font-style: italic; color: var(--text-secondary); }
.mcp .mcp-older { align-self: center; }
@media (max-width: 600px) {
  .mcp .filter-bar, .mcp .mcp-tab > .list-gap, .mcp .section-header, .mcp .tab-pills, .mcp .mcp-part, .mcp .mcp-timeline { padding-left: 10px; padding-right: 10px; }
  .mcp .mcp-summary { margin-left: 10px; margin-right: 10px; }
}
`;
