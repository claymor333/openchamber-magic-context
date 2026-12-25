// The Primers view: promoted primers and candidates. Queries and order follow the Magic Context
// dashboard v0.21.7 (src-tauri/src/db.rs, get_primers and get_primer_candidates).
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { Primers } from '../dashboard-records-shared.js';
import type { ServiceConfig } from './config.js';
import { hasColumns, readFrom } from './dashboard-db.js';
import { identityOf, isProjectId, safeText, textBudget } from './dashboard-memories.js';
import { finiteNumber, stringValue, tableColumns, timestamp } from './diagnostics.js';
import { redactSecretText } from './redaction.js';

const MAX_ITEMS = 200;

/** Null: the table lacks a column that the list needs. */
const rowsOf = (database: DatabaseSync, table: string, columns: string[], order: string, project: string | undefined) => {
  if (!hasColumns(tableColumns(database, table), ...columns)) return null;
  // As in the dashboard, one project is matched by its identity as stored, and all projects are grouped by it.
  return database.prepare(`SELECT ${columns.join(', ')} FROM ${table} ${project ? 'WHERE project_path = ?' : ''}
    ORDER BY ${project ? '' : 'project_path ASC, '}${order} LIMIT ${MAX_ITEMS + 1}`).all(...project ? [project] : []);
};

const identity = (value: SQLOutputValue | undefined): string => redactSecretText(identityOf(stringValue(value) ?? ''));

export const readPrimers = async (databasePath: string, query: { project?: string } = {}, now = () => new Date()): Promise<Primers> => {
  const { state, value } = await readFrom(databasePath, (database) => {
    const primerRows = rowsOf(database, 'primers', ['id', 'project_path', 'question', 'answer', 'status', 'total_support',
      'last_observed_at', 'answer_refreshed_at', 'created_at'], 'status ASC, COALESCE(last_observed_at, created_at) DESC, id ASC', query.project);
    const candidateRows = rowsOf(database, 'primer_candidates', ['id', 'project_path', 'question', 'session_id',
      'source_compartment_start', 'source_compartment_end', 'source_message_time'], 'source_message_time DESC, id DESC', query.project);
    if (!primerRows && !candidateRows) return null;
    const budget = textBudget();
    const primers = primerRows?.slice(0, MAX_ITEMS).map((row): NonNullable<Primers['primers']>[number] => ({
      id: finiteNumber(row.id) ?? 0,
      identity: identity(row.project_path),
      question: safeText(row.question) ?? '',
      answer: safeText(row.answer),
      status: safeText(row.status) ?? '',
      totalSupport: finiteNumber(row.total_support),
      lastObservedAt: timestamp(row.last_observed_at),
      answerRefreshedAt: timestamp(row.answer_refreshed_at),
      createdAt: timestamp(row.created_at),
    })).filter((primer) => budget.fits(primer.question, primer.answer)) ?? null;
    const candidates = candidateRows?.slice(0, MAX_ITEMS).map((row): NonNullable<Primers['candidates']>[number] => ({
      id: finiteNumber(row.id) ?? 0,
      identity: identity(row.project_path),
      question: safeText(row.question) ?? '',
      sessionId: safeText(row.session_id),
      compartmentStart: finiteNumber(row.source_compartment_start),
      compartmentEnd: finiteNumber(row.source_compartment_end),
      sourceMessageTime: timestamp(row.source_message_time),
    })).filter((candidate) => budget.fits(candidate.question)) ?? null;
    const truncated = budget.truncated || [primerRows, candidateRows].some((rows) => (rows?.length ?? 0) > MAX_ITEMS);
    return { primers, candidates, truncated };
  });
  return {
    schemaVersion: 1,
    observedAt: now().toISOString(),
    state: value && (value.primers === null || value.candidates === null) ? 'partial' : state,
    ...value ?? { primers: null, candidates: null, truncated: false },
  };
};

/** Route entries in the shape of `dashboard-routes.ts`. */
export const primerRoutes = {
  '/dashboard/primers': {
    params: { project: isProjectId },
    read: (config: ServiceConfig, query: Record<string, string>) => readPrimers(config.paths.magicContextDatabase, { project: query.project }),
  },
};
