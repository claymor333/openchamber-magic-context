// Data of the Config view.
import * as z from 'zod/mini';
import { count, envelope, text } from './dashboard-base-shared.js';

export const CONFIG_GROUP_IDS = ['general', 'context', 'history', 'memory', 'models', 'schedule', 'prompt', 'advanced'] as const;
export type ConfigGroupId = (typeof CONFIG_GROUP_IDS)[number];

const configRowSchema = z.object({
  key: z.string(),
  group: z.enum(CONFIG_GROUP_IDS),
  // value: set in the file. set: a set secret. unknown: a key that Magic Context does not document.
  show: z.enum(['value', 'set', 'unknown', 'default', 'unset']),
  value: text,
  about: text,
});
export type ConfigRow = z.infer<typeof configRowSchema>;

export const configFileStateSchema = z.enum(['ready', 'absent', 'unreadable', 'too_large', 'cannot_parse', 'refused']);
export type ConfigFileState = z.infer<typeof configFileStateSchema>;

const configFileSchema = z.object({ state: configFileStateSchema, path: z.string(), rows: z.array(configRowSchema), truncated: z.boolean() });
export type ConfigFileView = z.infer<typeof configFileSchema>;

export const configSchema = z.object({
  ...envelope,
  user: configFileSchema,
  // Project directories that have a config file, or something in its place.
  projects: z.array(z.object({ id: z.string(), name: z.string(), path: z.string(), state: configFileStateSchema })),
  projectCount: count,
  truncated: z.boolean(),
});
export type ConfigOverview = z.infer<typeof configSchema>;

export const projectConfigSchema = z.object({ ...envelope, project: z.string(), file: configFileSchema });
export type ProjectConfig = z.infer<typeof projectConfigSchema>;
