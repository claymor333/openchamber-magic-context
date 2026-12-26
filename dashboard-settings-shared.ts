// What the editing controls read before a change of a setting. Both sides use this shape.
import * as z from 'zod/mini';
import { envelope, text } from './dashboard-base-shared.js';

/** One setting that may be changed in the file, so that the page draws the right control. */
const permitted = z.object({
  key: z.string(), group: z.string(), type: z.string(),
  min: z.nullable(z.number()), max: z.nullable(z.number()), integer: z.boolean(),
  /** The values of a setting that takes one of a list. */
  values: z.nullable(z.array(z.string())),
  /** Whether a model can have its own entry, and whether the setting can also hold one value. */
  map: z.nullable(z.string()),
  /** What Magic Context uses when no file sets it. */
  fallback: z.unknown(),
});
export type PermittedSetting = z.infer<typeof permitted>;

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
  /** The settings that may be changed in this file. */
  permitted: z.array(permitted),
  /** The permitted settings that the file sets. */
  values: z.array(entry),
  /** For a project, the permitted settings of the user file. */
  inherited: z.array(entry),
  /** The selected profile of the user file, with the model settings that it sets; the project file wins over it. */
  profile: z.nullable(z.object({ name: z.string(), paths: z.array(z.array(z.string())) })),
  /** The Dreamer as Magic Context reads both files. */
  dreamer: z.object({
    block: z.boolean(),
    inheritedBlock: z.boolean(),
    disabled: z.boolean(),
    /** The file that has `dreamer.enabled: false`, which keeps the Dreamer off: the edited one, or the user's. */
    legacyOff: z.nullable(z.enum(['own', 'user'])),
    /** A setting of the old form is in a file: the tasks cannot be changed here. */
    oldKeys: z.boolean(),
    /** The path of that file, for the notice. */
    oldKeysFile: z.nullable(z.string()),
    schedules,
    inheritedSchedules: schedules,
    /** The schedule of a task that no file names. */
    defaults: schedules,
  }),
});
export type Settings = z.infer<typeof settingsSchema>;
