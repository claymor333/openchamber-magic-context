// Interface text of the dashboard page in the 12 OpenChamber locales. Each view has its own
// copy-<view>.ts file. To add one, import it here and spread it in `join`.
import type { Locale } from '../command-view.js';
import { cacheCopy } from './copy-cache.js';
import { configCopy } from './copy-config.js';
import { directivesCopy } from './copy-directives.js';
import { dreamerCopy } from './copy-dreamer.js';
import { editingCopy } from './copy-editing.js';
import { logsCopy } from './copy-logs.js';
import { memoriesCopy } from './copy-memories.js';
import { modelsCopy } from './copy-models.js';
import { primersCopy } from './copy-primers.js';
import { projectsCopy } from './copy-projects.js';
import { sessionsCopy } from './copy-sessions.js';
import { sharedCopy } from './copy-shared.js';
import { workspacesCopy } from './copy-workspaces.js';

const join = (locale: Locale) => ({ ...sharedCopy[locale], ...projectsCopy[locale], ...sessionsCopy[locale], ...cacheCopy[locale], ...directivesCopy[locale], ...configCopy[locale], ...logsCopy[locale], ...workspacesCopy[locale], ...memoriesCopy[locale], ...dreamerCopy[locale], ...primersCopy[locale], ...editingCopy[locale], ...modelsCopy[locale] });

export type Copy = ReturnType<typeof join>;

export const copy = Object.fromEntries(Object.keys(sharedCopy).map((locale) => [locale, join(locale as Locale)])) as Record<Locale, Copy>;
