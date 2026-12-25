// Data of the Logs view.
import * as z from 'zod/mini';
import { envelope, text } from './dashboard-base-shared.js';

const logEntrySchema = z.object({
  // The byte offset of the entry in the log, so it grows with time within one file.
  id: z.number(),
  at: text,
  level: text,
  component: z.string(),
  session: text,
  // The whole entry: message, fields and continuation lines, with credentials hidden.
  text: z.string(),
  truncated: z.boolean(),
});
export type LogEntry = z.infer<typeof logEntrySchema>;

export const logsSchema = z.object({
  ...envelope,
  path: z.string(),
  // Where the next read starts.
  cursor: text,
  // True when the entries replace those read before.
  reset: z.boolean(),
  // True when entries between this read and the last one were not read.
  skipped: z.boolean(),
  entries: z.array(logEntrySchema),
});
export type Logs = z.infer<typeof logsSchema>;
