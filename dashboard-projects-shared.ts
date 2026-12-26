// Data of the Projects view.
import * as z from 'zod/mini';
import { count, envelope, text } from './dashboard-base-shared.js';

const projectCardSchema = z.object({
  identity: z.string(),
  name: z.string(),
  path: z.string(),
  harnesses: z.array(z.string()),
  sessions: z.number(),
  memories: count,
  workspace: text,
  lastActivity: text,
  // The home folder, which is kept out of workspaces.
  home: z.optional(z.boolean()),
});
export type ProjectCard = z.infer<typeof projectCardSchema>;

export const projectsSchema = z.object({ ...envelope, cards: z.array(projectCardSchema), truncated: z.boolean() });
export type Projects = z.infer<typeof projectsSchema>;
