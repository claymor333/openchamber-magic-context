// What the editing controls read before a change of a setting. Both sides use this shape.
import * as z from 'zod/mini';
import { envelope, text } from './dashboard-base-shared.js';

/** One permitted setting of a file. `hidden`: its value holds a secret and is not sent. */
const entry = z.object({ path: z.array(z.string()), value: z.unknown(), hidden: z.boolean() });
export type SettingEntry = z.infer<typeof entry>;
const schedules = z.record(z.string(), z.string());

export const settingsSchema = z.object({
  ...envelope,
  /** The `id` of a project, which a write takes. Null for the user file. */
  id: text,
  /** For the write. It belongs to the file as it was before the values were read. */
  token: z.nullable(z.string()),
  /** Why the file cannot be changed, as a code of the config writer. Null when it can. */
  blocked: z.nullable(z.string()),
  /** The permitted settings that the file sets. */
  values: z.array(entry),
  /** For a project, the permitted settings of the user file. */
  inherited: z.array(entry),
  /** The Dreamer as Magic Context reads both files. */
  dreamer: z.object({
    block: z.boolean(),
    inheritedBlock: z.boolean(),
    disabled: z.boolean(),
    legacyOff: z.boolean(),
    /** A setting of the old form is in a file: the tasks cannot be changed here. */
    oldKeys: z.boolean(),
    schedules,
    inheritedSchedules: schedules,
    /** The schedule of a task that no file names. */
    defaults: schedules,
  }),
});
export type Settings = z.infer<typeof settingsSchema>;
