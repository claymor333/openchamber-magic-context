// Styles of the Primers tab, ported from the Magic Context dashboard v0.21.7 (MIT License, see
// THIRD_PARTY_NOTICES.md).
export const primerStyles = `
.mcp .mcp-primers { padding: 0 20px 20px; min-width: 0; }
.mcp .mcp-primers > .mcp-note { margin-bottom: 8px; }
.mcp :where(.mcp-primers) .memory-card { display: flex; gap: 10px; align-items: flex-start; text-align: left; }
.mcp :where(.mcp-primers) .memory-card-body { flex: 1 1 auto; min-width: 0; }
.mcp :where(.mcp-primers) .memory-card .card-title { overflow-wrap: anywhere; }
.mcp .primer-range { color: var(--text-muted); }
.mcp .primer-answer { margin-top: 10px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-secondary); font-size: 13px; }
.mcp .primer-hint { font-size: 12px; margin-top: 4px; }
@media (max-width: 600px) {
  .mcp .mcp-primers { padding-left: 10px; padding-right: 10px; }
}
`;
