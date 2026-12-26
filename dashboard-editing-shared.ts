// The shapes of editing: what the page asks the service and what it can be told. Both sides use them.
import * as z from 'zod/mini';
import { envelope } from './dashboard-base-shared.js';

/** Why a write was refused. Nothing was changed. The page has a text for each, in all 12 locales. */
export const WRITE_CODES = [
  'editing-off', 'setting-unreadable', 'invalid-request', 'too-large', 'unavailable', 'sqlite-unsupported',
  'database-missing', 'schema-unsupported', 'managed-project', 'changed', 'text-not-editable', 'name-taken',
  'not-allowed', 'busy', 'copy-failed', 'write-failed', 'service-busy',
  // A config file that cannot take a change as it is.
  'file-not-editable',
  // The write would make a second entry with the same key, such as the same text in one category.
  'duplicate',
  // Only for clearing the kept copies: some of them may be gone.
  'clear-failed',
] as const;
export type WriteCode = (typeof WRITE_CODES)[number];

export const writeCodeSchema = z.enum(WRITE_CODES);

export const editingSchema = z.object({
  ...envelope,
  /** The Allow editing setting. False also when it cannot be read. */
  editing: z.boolean(),
  /** Recovery copies and config backups that are kept. Null when they cannot be listed. */
  copies: z.nullable(z.number()),
});
export type EditingDto = z.infer<typeof editingSchema>;
