// Styles of the User Directives view. The cards and controls are in styles-shared.ts.
import { entryWriteStyles } from './entry-writes.js';

export const directivesStyles = `
.mc-directives .mc-counts { font-size: 12px; color: var(--text-secondary); }
.mc-directives .card-id { margin-right: 6px; }
.mc-directives .mc-candidates { margin-top: 24px; }
.mc-directives .mc-top { display: contents; }
${entryWriteStyles('.mc-directives')}`;
