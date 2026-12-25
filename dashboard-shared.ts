// Data that the dashboard page receives. The page checks every answer against these shapes.
import * as z from 'zod/mini';

export const readStateSchema = z.enum(['ready', 'partial', 'missing', 'unsupported', 'error']);
export type ReadState = z.infer<typeof readStateSchema>;

const envelope = { schemaVersion: z.literal(1), observedAt: z.string(), state: readStateSchema };
const count = z.nullable(z.number());
const text = z.nullable(z.string());

export const statusSchema = z.object({
  ...envelope,
  databaseBytes: count,
  counts: z.object({ memories: count, compartments: count, facts: count, notes: count }),
});
export type DashboardStatus = z.infer<typeof statusSchema>;

const directiveSchema = z.object({
  id: z.number(),
  content: z.string(),
  status: z.string(),
  promotedAt: text,
  sourceCandidateIds: z.array(z.number()),
  createdAt: text,
  updatedAt: text,
});
export type Directive = z.infer<typeof directiveSchema>;

const candidateSchema = z.object({
  id: z.number(),
  content: z.string(),
  sessionId: text,
  compartmentStart: count,
  compartmentEnd: count,
  createdAt: text,
});
export type DirectiveCandidate = z.infer<typeof candidateSchema>;

export const directivesSchema = z.object({
  ...envelope,
  active: count,
  dismissed: count,
  candidateTotal: count,
  memories: z.array(directiveSchema),
  // Null means that candidates could not be read. An empty list means that there are none.
  candidates: z.nullable(z.array(candidateSchema)),
  truncated: z.boolean(),
});
export type Directives = z.infer<typeof directivesSchema>;

const projectCardSchema = z.object({
  identity: z.string(),
  name: z.string(),
  path: z.string(),
  harnesses: z.array(z.string()),
  sessions: z.number(),
  memories: count,
  workspace: text,
  lastActivity: text,
});
export type ProjectCard = z.infer<typeof projectCardSchema>;

export const projectsSchema = z.object({ ...envelope, cards: z.array(projectCardSchema), truncated: z.boolean() });
export type Projects = z.infer<typeof projectsSchema>;

export const severitySchema = z.enum(['stable', 'warning', 'bust', 'full_bust', 'info', 'unknown']);
export type Severity = z.infer<typeof severitySchema>;

const cacheEventSchema = z.object({
  id: z.string(),
  time: z.number(),
  input: z.number(),
  read: z.number(),
  write: z.number(),
  // Share of the expected cache prefix that was read, 0 to 1.
  hit: z.number(),
  severity: severitySchema,
  // A materialize reason as Magic Context recorded it, or `first_message`, `execute`, `transform_failed`, `unattributed`.
  cause: text,
  turn: z.string(),
  limit: z.number(),
  // True when no context limit was recorded and the largest prompt stands in for it.
  estimated: z.boolean(),
  drop: z.boolean(),
  provider: text,
  model: text,
});
export type CacheEvent = z.infer<typeof cacheEventSchema>;

export const cacheEventsSchema = z.object({ ...envelope, session: z.string(), events: z.array(cacheEventSchema) });
export type CacheEvents = z.infer<typeof cacheEventsSchema>;

const cacheCardSchema = z.object({
  id: z.string(),
  harness: z.enum(['opencode', 'opencode2']),
  // False only for harnesses without Magic Context state, which OpenCode always has.
  managed: z.boolean(),
  title: z.string(),
  subagent: z.boolean(),
  lastActivity: text,
  events: z.number(),
  busts: z.number(),
  // Null when nothing in the window was read from the cache.
  ratio: count,
  // A number without a health verdict: only the cold first turn is loaded.
  neutral: z.boolean(),
});
export type CacheCard = z.infer<typeof cacheCardSchema>;

export const cacheSessionsSchema = z.object({ ...envelope, sessions: z.array(cacheCardSchema) });
export type CacheSessions = z.infer<typeof cacheSessionsSchema>;

export const parseDto = <T>(schema: z.ZodMiniType<T>, body: string): T | null => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(body);
  } catch {
    return null;
  }
  const result = schema.safeParse(decoded);
  return result.success ? result.data : null;
};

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
