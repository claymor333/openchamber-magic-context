// Data that the dashboard page receives: what every view's shapes use. The page checks every
// answer against these shapes.
import * as z from 'zod/mini';

export const readStateSchema = z.enum(['ready', 'partial', 'missing', 'unsupported', 'error']);
export type ReadState = z.infer<typeof readStateSchema>;

export const envelope = { schemaVersion: z.literal(1), observedAt: z.string(), state: readStateSchema };
export const count = z.nullable(z.number());
export const text = z.nullable(z.string());

export const statusSchema = z.object({
  ...envelope,
  databaseBytes: count,
  counts: z.object({ memories: count, compartments: count, facts: count, notes: count }),
});
export type DashboardStatus = z.infer<typeof statusSchema>;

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
