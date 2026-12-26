// Data of the Memories, Dreamer, Primers, and Workspaces views. The page checks every answer against
// these shapes. A null list or number means that it could not be read, never that there is none.
import * as z from 'zod/mini';
import { cacheEventsSchema, configFileStateSchema, readStateSchema } from './dashboard-shared.js';

const envelope = { schemaVersion: z.literal(1), observedAt: z.string(), state: readStateSchema };
const count = z.nullable(z.number());
const text = z.nullable(z.string());

const memorySchema = z.object({
  id: z.number(),
  project: z.string(),
  category: z.string(),
  content: z.string(),
  status: z.string(),
  sourceType: text,
  seenCount: count,
  retrievalCount: count,
  firstSeenAt: text,
  createdAt: text,
  updatedAt: text,
  lastSeenAt: text,
  mergedFrom: z.array(z.number()),
  importance: count,
  scope: text,
  shareable: z.nullable(z.boolean()),
  hasEmbedding: z.nullable(z.boolean()),
  // The member of the selected workspace that owns the memory. Null without a workspace filter.
  sourceName: text,
  // What a write of this memory sends, so that a change after this read is seen.
  version: z.optional(z.string()),
  // What a new text of it sends: the version of the text alone.
  textVersion: z.optional(z.string()),
  // The memory that replaced this one in a merge.
  supersededBy: z.optional(z.nullable(z.number())),
  // A part of the stored text is hidden here, so the text cannot be saved over.
  textHidden: z.optional(z.boolean()),
});
export type MemoryRecord = z.infer<typeof memorySchema>;

export const memoriesSchema = z.object({
  ...envelope,
  memories: z.nullable(z.array(memorySchema)),
  offset: z.number(),
  hasMore: z.boolean(),
  truncated: z.boolean(),
});
export type Memories = z.infer<typeof memoriesSchema>;

export const memoryStatsSchema = z.object({
  ...envelope,
  stats: z.nullable(z.object({
    total: z.number(),
    active: z.number(),
    permanent: z.number(),
    archived: z.number(),
    withEmbeddings: count,
    // These follow the status and search of the list. The other counts do not.
    categories: z.array(z.object({ category: z.string(), count: z.number() })),
  })),
});
export type MemoryStats = z.infer<typeof memoryStatsSchema>;

export const memoryProjectsSchema = z.object({
  ...envelope,
  projects: z.nullable(z.array(z.object({ identity: z.string(), name: z.string(), path: z.string() }))),
  truncated: z.boolean(),
});
export type MemoryProjects = z.infer<typeof memoryProjectsSchema>;

export const muralSchema = z.object({
  ...envelope,
  // Null with state `ready`: the project has no mural.
  mural: z.nullable(z.object({
    renderedAt: text,
    tokenEstimate: z.number(),
    width: count,
    height: count,
    byteLength: z.number(),
    // Base64 of a PNG. It is image data, to be shown only as an image source.
    png: text,
    withheld: z.nullable(z.enum(['too_large', 'not_png', 'hidden_secret', 'unchecked'])),
  })),
});
export type Mural = z.infer<typeof muralSchema>;

const dreamTaskStateSchema = z.object({
  task: z.string(),
  // Empty: the task is off. Null: the configuration could not be read.
  schedule: text,
  lastRunAt: text,
  nextDueAt: text,
  lastStatus: text,
  lastError: text,
  retryCount: z.number(),
});

export const dreamerSchema = z.object({
  ...envelope,
  // `holder` null: no lease is recorded. The whole object null: the table could not be read.
  lease: z.nullable(z.object({ holder: text, lastRunAt: text })),
  userConfig: configFileStateSchema,
  projects: z.nullable(z.array(z.object({
    identity: z.string(),
    name: z.string(),
    configState: configFileStateSchema,
    hasProjectConfig: z.boolean(),
    tasks: z.array(dreamTaskStateSchema),
  }))),
  truncated: z.boolean(),
});
export type Dreamer = z.infer<typeof dreamerSchema>;

const dreamRunTaskSchema = z.object({
  name: z.string(),
  durationMs: count,
  resultChars: count,
  status: text,
  skipReason: text,
  error: text,
  progress: text,
  failure: z.nullable(z.object({
    failureClass: text,
    modelAttempted: text,
    providerError: text,
    timeoutMs: count,
    refusalReason: text,
  })),
  backlog: z.nullable(z.object({
    pendingAtStart: count,
    totalAtStart: count,
    pendingAtEnd: count,
    totalAtEnd: count,
    processed: count,
  })),
  tokens: z.nullable(z.object({
    total: z.number(),
    input: z.number(),
    output: z.number(),
    cacheRead: z.number(),
    cacheWrite: z.number(),
  })),
});
export type DreamRunTaskRecord = z.infer<typeof dreamRunTaskSchema>;

export const dreamRunsSchema = z.object({
  ...envelope,
  runs: z.nullable(z.array(z.object({
    id: z.number(),
    identity: z.string(),
    projectName: z.string(),
    startedAt: text,
    finishedAt: text,
    durationMs: count,
    holderId: text,
    tasksSucceeded: count,
    tasksFailed: count,
    smartNotesSurfaced: count,
    smartNotesPending: count,
    memoryChanges: z.nullable(z.object({ written: count, deleted: count, archived: count, merged: count })),
    // Null: the stored task list could not be decoded.
    tasks: z.nullable(z.array(dreamRunTaskSchema)),
  }))),
  truncated: z.boolean(),
});
export type DreamRuns = z.infer<typeof dreamRunsSchema>;

const dreamMemoryChangeSchema = z.object({ id: z.number(), category: z.string(), content: z.string(), status: z.string() });

export const dreamRunChangesSchema = z.object({
  ...envelope,
  // Null with state `ready`: there is no such run.
  changes: z.nullable(z.object({
    written: z.array(dreamMemoryChangeSchema),
    archived: z.array(dreamMemoryChangeSchema),
    merged: z.array(dreamMemoryChangeSchema),
  })),
  // True: the run recorded counts only, so the memories are found by the time of the run.
  approximate: z.boolean(),
  truncated: z.boolean(),
});
export type DreamRunChanges = z.infer<typeof dreamRunChangesSchema>;

export const primersSchema = z.object({
  ...envelope,
  primers: z.nullable(z.array(z.object({
    id: z.number(),
    identity: z.string(),
    question: z.string(),
    answer: text,
    status: z.string(),
    totalSupport: count,
    lastObservedAt: text,
    answerRefreshedAt: text,
    createdAt: text,
  }))),
  candidates: z.nullable(z.array(z.object({
    id: z.number(),
    identity: z.string(),
    question: z.string(),
    sessionId: text,
    compartmentStart: count,
    compartmentEnd: count,
    sourceMessageTime: text,
  }))),
  truncated: z.boolean(),
});
export type Primers = z.infer<typeof primersSchema>;

export const workspacesSchema = z.object({
  ...envelope,
  // State `unsupported`: the database schema has no workspaces yet.
  workspaces: z.nullable(z.array(z.object({
    id: z.number(),
    name: z.string(),
    createdAt: text,
    updatedAt: text,
    shareCategories: z.array(z.string()),
    // For a write of this workspace.
    version: z.optional(z.string()),
    members: z.array(z.object({
      identity: z.string(),
      name: z.string(),
      path: z.string(),
      memories: count,
      addedAt: text,
    })),
  }))),
  truncated: z.boolean(),
});
export type Workspaces = z.infer<typeof workspacesSchema>;

// Sessions

const harness = z.enum(['opencode', 'opencode2']);

export const sessionsSchema = z.object({
  ...envelope,
  sessions: z.nullable(z.array(z.object({
    id: z.string(),
    harness,
    // The title that OpenCode stored. It may be empty.
    title: z.string(),
    project: z.string(),
    projectName: z.string(),
    lastActivity: text,
    subagent: z.boolean(),
  }))),
  total: count,
  offset: z.number(),
  hasMore: z.boolean(),
  // Sessions or choices were left out to keep the answer within the host's size limit.
  truncated: z.boolean(),
  // The choices of the project filter.
  projects: z.nullable(z.array(z.object({ identity: z.string(), label: z.string(), path: text }))),
});
export type Sessions = z.infer<typeof sessionsSchema>;

const sessionMetaSchema = z.object({
  counter: count,
  contextPercentage: count,
  inputTokens: count,
  newWorkTokens: count,
  totalInputTokens: count,
  cacheTtl: text,
  nudgeTokens: count,
  nudgeBand: text,
  lastResponseTime: text,
  isSubagent: z.nullable(z.boolean()),
  compartmentInProgress: z.nullable(z.boolean()),
  memoryBlocks: count,
  systemPromptHash: text,
});

const tokenBreakdownSchema = z.object({
  totalInput: z.number(),
  systemPrompt: z.number(),
  compartments: z.number(),
  facts: z.number(),
  memories: z.number(),
  conversation: z.number(),
  compartmentCount: z.number(),
  factCount: z.number(),
  memoryCount: z.number(),
});

const invocationSchema = z.object({
  id: z.number(),
  parent: count,
  subagent: z.string(),
  task: text,
  provider: text,
  model: text,
  startedAt: text,
  endedAt: text,
  status: z.string(),
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  error: text,
});

export const sessionDetailSchema = z.object({
  ...envelope,
  // Null with state `ready`: there is no such session.
  session: z.nullable(z.object({
    id: z.string(),
    harness,
    title: z.string(),
    project: z.string(),
    projectName: z.string(),
    path: text,
    messagesCount: count,
    cacheEventsCount: count,
    historianRuns: count,
    compartmentCount: count,
    factCount: count,
    noteCount: count,
    smartNoteCount: count,
    meta: z.nullable(sessionMetaSchema),
    // Null without `tokens` in `unavailable`: no request has been recorded yet.
    tokens: z.nullable(tokenBreakdownSchema),
    historian: z.nullable(z.array(invocationSchema)),
    historianTruncated: z.boolean(),
    overhead: z.nullable(z.array(z.object({
      subagent: z.string(), invocations: z.number(), input: z.number(), output: z.number(),
      cacheRead: z.number(), cacheWrite: z.number(),
    }))),
    // Parts that this database cannot answer.
    unavailable: z.array(z.string()),
  })),
});
export type SessionDetail = z.infer<typeof sessionDetailSchema>;

const page = { offset: z.number(), hasMore: z.boolean(), truncated: z.boolean() };

export const compartmentsSchema = z.object({
  ...envelope,
  ...page,
  compartments: z.nullable(z.array(z.object({
    id: z.number(),
    sequence: z.number(),
    startMessage: count,
    endMessage: count,
    startMessageId: text,
    endMessageId: text,
    startTime: text,
    endTime: text,
    title: z.string(),
    content: z.string(),
    p1: text,
    p2: text,
    p3: text,
    p4: text,
    importance: z.number(),
    episodeType: text,
    legacy: z.boolean(),
    createdAt: text,
    // A text of this entry was longer than the limit.
    cut: z.boolean(),
  }))),
});
export type Compartments = z.infer<typeof compartmentsSchema>;

export const sessionFactsSchema = z.object({
  ...envelope,
  ...page,
  facts: z.nullable(z.array(z.object({
    id: z.number(), category: z.string(), content: z.string(), createdAt: text, updatedAt: text, cut: z.boolean(),
  }))),
});
export type SessionFacts = z.infer<typeof sessionFactsSchema>;

export const sessionNotesSchema = z.object({
  ...envelope,
  ...page,
  notes: z.nullable(z.array(z.object({
    id: z.number(), type: z.string(), status: z.string(), content: z.string(), surfaceCondition: text,
    createdAt: text, updatedAt: text, lastCheckedAt: text, readyAt: text, readyReason: text, cut: z.boolean(),
    // The token that a write of this note sends back.
    version: z.optional(z.string()),
    // False when the content is cut or has something hidden, so the page cannot save over it.
    editable: z.optional(z.boolean()),
  }))),
});
export type SessionNotes = z.infer<typeof sessionNotesSchema>;

export const sessionMessagesSchema = z.object({
  ...envelope,
  session: z.string(),
  // Oldest first. Null: the messages could not be read. Empty for an unknown session.
  messages: z.nullable(z.array(z.object({
    id: z.string(),
    time: text,
    role: z.string(),
    // At most 500 characters, with credentials hidden.
    text: z.string(),
    cut: z.boolean(),
    // The sequence number of the compartment that covers this message.
    compartment: count,
  }))),
  // The `before` value of the next older page. Null: there is none.
  older: text,
});
export type SessionMessages = z.infer<typeof sessionMessagesSchema>;

// Claude Code and Codex in the Cache view

const tool = z.enum(['claude_code', 'codex']);
export type Tool = z.infer<typeof tool>;

export const toolSessionsSchema = z.object({
  ...envelope,
  // State `partial`: the scan has not read every file yet, or a limit left something out.
  sessions: z.nullable(z.array(z.object({
    harness: tool,
    id: z.string(),
    // The name of the folder that the session ran in.
    folder: z.string(),
    lastActivity: text,
    managed: z.boolean(),
    events: z.number(),
    busts: z.number(),
    ratio: z.nullable(z.number()),
    neutral: z.boolean(),
  }))),
  // Sessions left out because Magic Context does not manage them.
  unmanaged: z.number(),
  // Tools whose session folder does not exist.
  absent: z.array(tool),
  pendingFiles: z.number(),
  pendingBytes: z.number(),
  // A file count, depth or walk limit left session files out, for as long as it holds.
  truncated: z.boolean(),
});
export type ToolSessions = z.infer<typeof toolSessionsSchema>;

export const toolEventsSchema = z.object({
  ...envelope,
  harness: tool,
  session: z.string(),
  events: cacheEventsSchema.shape.events,
});
export type ToolEvents = z.infer<typeof toolEventsSchema>;
