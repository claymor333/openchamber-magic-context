// Data of the User directives view.
import * as z from 'zod/mini';
import { count, envelope, text } from './dashboard-base-shared.js';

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
