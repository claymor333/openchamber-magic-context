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
