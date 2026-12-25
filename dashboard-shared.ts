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
