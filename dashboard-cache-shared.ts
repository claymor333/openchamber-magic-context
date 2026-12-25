// Data of the Cache view.
import * as z from 'zod/mini';
import { count, envelope, text } from './dashboard-base-shared.js';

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
  // A materialize reason as Magic Context recorded it, or `first_message`, `execute`, `transform_failed`, `cache_expired`,
  // `provider_miss`, `unattributed`.
  cause: text,
  // Whole minutes the session sat idle, with `cache_expired`.
  idle: z.optional(z.number()),
  turn: z.string(),
  limit: z.number(),
  // True when no context limit was recorded and the largest prompt stands in for it.
  estimated: z.boolean(),
  drop: z.boolean(),
  // False for a session that Magic Context does not manage, so a drop in it is no reclaim of its own. Only a Claude Code
  // or Codex session can be one: the plugin of Magic Context runs in OpenCode itself.
  managed: z.optional(z.boolean()),
  provider: text,
  model: text,
});
export type CacheEvent = z.infer<typeof cacheEventSchema>;

export const cacheEventsSchema = z.object({ ...envelope, session: z.string(), events: z.array(cacheEventSchema) });
export type CacheEvents = z.infer<typeof cacheEventsSchema>;

const cacheCardSchema = z.object({
  id: z.string(),
  harness: z.enum(['opencode', 'opencode2']),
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
