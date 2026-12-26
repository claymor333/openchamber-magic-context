// The Config view: the user's magic-context.jsonc and the project files. Each file is parsed here
// and only its settings leave, with secrets hidden. The raw text never does. No file is written.
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ConfigFileState, ConfigFileView, ConfigGroupId, ConfigOverview, ConfigRow, ProjectConfig } from '../dashboard-shared.js';
import { CONFIG_GROUPS, CONFIG_SETTINGS } from './config-settings.js';
import { readBoth } from './dashboard-db.js';
import { representative } from './dashboard-projects.js';
import { readSessions } from './dashboard-sessions.js';
import { stringValue, tableColumns, type DataPaths } from './diagnostics.js';
import { isSecretKey, redactSecretText } from './redaction.js';

export type ConfigPaths = Pick<DataPaths, 'magicContextDatabase' | 'openCodeDatabase' | 'magicContextUserConfig'>;

const MAX_FILE_BYTES = 256 * 1024;
const MAX_PROJECTS = 200;
const MAX_ROWS = 1_000;
const MAX_VALUE = 2_000;
const MAX_DEPTH = 12;

// Everything that no rule names is under Advanced.
const GROUPS: Array<[ConfigGroupId, string[]]> = [
  ['schedule', ['dreamer.tasks', 'dreamer.disable', 'dreamer.inject_docs']],
  ['general', ['enabled', 'allow_home_project', 'language', 'toast_duration_ms', 'profile', 'profiles', 'transform_mode']],
  ['context', ['cache_ttl', 'output_reserve', 'models', 'execute_threshold_percentage', 'execute_threshold_tokens', 'protected_tokens',
    'protected_tags', 'protected_tools', 'keep_reasoning_tokens', 'clear_reasoning_age', 'smart_drops', 'compaction']],
  ['history', ['history_budget_percentage', 'historian_timeout_ms', 'commit_cluster_trigger', 'caveman_text_compression', 'temporal_awareness']],
  ['memory', ['memory', 'mural', 'embedding', 'rerank', 'shadow_embedding', 'smart_notes']],
  ['models', ['historian', 'dreamer']],
  ['prompt', ['prompt_surface', 'system_prompt_injection']],
];

const groupOf = (key: string): ConfigGroupId => GROUPS
  .find(([, prefixes]) => prefixes.some((prefix) => key === prefix || key.startsWith(`${prefix}.`)))?.[0] ?? 'advanced';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A reference names where a value comes from. It is shown as written and never resolved. */
const isReference = (value: unknown): value is string => typeof value === 'string' && /^\{(env|file):[^{}]+\}$/.test(value);

const isAddress = (name: string): boolean => /(^|_)(endpoint|url)$/i.test(name);

/** The origin of an address, with the path only when it says nothing: none or `/v1`. */
const address = (value: string): string => {
  try {
    const url = new URL(value);
    if (url.origin === 'null') return '<hidden>';
    return `${url.origin}${/^\/v1\/?$/.test(url.pathname) ? url.pathname : ''}`;
  } catch {
    return '<hidden>';
  }
};

/** A value inside a list, with the same rules as a setting of its own. */
const clean = (value: unknown, name: string, depth: number): unknown => {
  if (depth > MAX_DEPTH) return '…';
  if (isReference(value)) return value;
  if (isSecretKey(name)) return '<hidden>';
  if (Array.isArray(value)) return value.map((item) => clean(item, name, depth + 1));
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [redactSecretText(key), clean(item, key, depth + 1)]));
  }
  if (typeof value !== 'string') return value;
  return isAddress(name) ? address(value) : redactSecretText(value);
};

const format = (value: unknown): string => {
  const text = typeof value === 'string' && value ? value : JSON.stringify(value);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text;
};

const setRow = (names: string[], value: unknown): ConfigRow => {
  const key = names.map((name) => redactSecretText(name)).join('.');
  const hidden = !isReference(value) && names.some(isSecretKey);
  return {
    key,
    group: groupOf(key),
    show: hidden ? 'set' : 'value',
    value: hidden ? null : format(clean(value, names.at(-1)!, 0)),
    about: null,
  };
};

type Found = { anchor: string | null; row: ConfigRow };

/** `open` is the setting above that lets the user choose the names below it. */
const collect = (node: Record<string, unknown>, names: string[], open: string | null, found: Found[]): void => {
  for (const [name, value] of Object.entries(node)) {
    if (found.length > MAX_ROWS) return;
    const here = [...names, name];
    if (!names.length && name === '$schema') continue;
    // A dot in a name outside an open setting is not the nested setting that it looks like.
    const key = !name.includes('.') && here.slice(0, -1).every((part) => !part.includes('.')) ? here.join('.') : null;
    const setting = key && Object.hasOwn(CONFIG_SETTINGS, key) ? CONFIG_SETTINGS[key]! : null;
    const nested = isPlainObject(value) && here.length < MAX_DEPTH && Object.keys(value).length > 0;
    if (nested && (setting?.open || open)) {
      collect(value, here, setting ? key : open, found);
    } else if (nested && key && CONFIG_GROUPS.has(key)) {
      collect(value, here, open, found);
    } else if (setting || open) {
      found.push({ anchor: setting ? key : open, row: setRow(here, value) });
    } else if (!(key && CONFIG_GROUPS.has(key) && isPlainObject(value))) {
      const shown = here.map((part) => redactSecretText(part)).join('.');
      found.push({ anchor: null, row: { key: shown, group: groupOf(shown), show: 'unknown', value: null, about: null } });
    }
  }
};

/** The set values in the order of the settings. With `defaults`, unset settings are listed too. */
const rowsOf = (config: Record<string, unknown>, defaults: boolean): { rows: ConfigRow[]; truncated: boolean } => {
  const found: Found[] = [];
  // Magic Context reads the old `dreamer.enabled: false` as `dreamer.disable: true`.
  const { dreamer } = config;
  collect(isPlainObject(dreamer) && dreamer.enabled === false ? { ...config, dreamer: { ...dreamer, disable: true } } : config, [], null, found);
  const rows: ConfigRow[] = [];
  for (const [key, setting] of Object.entries(CONFIG_SETTINGS)) {
    const about = setting.about ?? null;
    const own = found.filter((entry) => entry.anchor === key);
    rows.push(...own.map(({ row }) => ({ ...row, about: row.key === key ? about : null })));
    if (!defaults || own.length || found.some((entry) => entry.anchor?.startsWith(`${key}.`))) continue;
    // The default of an open setting is that setting: one row without a value says so.
    const parent = key.endsWith('.default') ? key.slice(0, -'.default'.length) : '';
    if (CONFIG_SETTINGS[parent]?.open && rows.some((row) => row.key === parent)) continue;
    rows.push('fallback' in setting
      ? { key, group: groupOf(key), show: 'default', value: format(setting.fallback), about }
      : { key, group: groupOf(key), show: 'unset', value: null, about });
  }
  rows.push(...found.filter((entry) => entry.anchor === null).map((entry) => entry.row));
  return { rows: rows.slice(0, MAX_ROWS), truncated: found.length > MAX_ROWS || rows.length > MAX_ROWS };
};

/**
 * The file without comments and trailing commas, read in one pass. A repository supplies project
 * files, so the time must not grow faster than the file. Null for a comment or string left open.
 */
const strictJson = (text: string): string | null => {
  const parts: string[] = [];
  // Where the last comma sits, while only space and comments follow it.
  let comma = -1;
  let index = 0;
  while (index < text.length) {
    const character = text[index]!;
    const pair = character === '/' ? text[index + 1] : undefined;
    if (character === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      if (end >= text.length) return null;
      parts.push(text.slice(index, end + 1));
      comma = -1;
      index = end + 1;
    } else if (pair === '/') {
      const end = text.indexOf('\n', index);
      parts.push(' ');
      index = end < 0 ? text.length : end;
    } else if (pair === '*') {
      const end = text.indexOf('*/', index + 2);
      if (end < 0) return null;
      parts.push(' ');
      index = end + 2;
    } else {
      if ((character === '}' || character === ']') && comma >= 0) parts[comma] = '';
      if (character === ',') comma = parts.length;
      else if (!/\s/.test(character)) comma = -1;
      parts.push(character);
      index += 1;
    }
  }
  return parts.join('');
};

/** A JSON file with comments and trailing commas as an object, in time that grows with its size. */
export const parseJsonc = (text: string): Record<string, unknown> | null => {
  const strict = strictJson(text.replace(/^\uFEFF/, ''));
  if (strict === null) return null;
  try {
    const value: unknown = JSON.parse(strict);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
};

const errorState = (error: unknown): ConfigFileState => {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'absent';
  return code === 'ELOOP' ? 'refused' : 'unreadable';
};

export const loadFile = async (filePath: string, flags: number): Promise<{ state: ConfigFileState; config: Record<string, unknown> | null }> => {
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    // Non-blocking, so that a pipe in place of the file cannot hold the service.
    handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NONBLOCK | flags);
    const info = await handle.stat();
    if (!info.isFile()) return { state: 'unreadable', config: null };
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_FILE_BYTES) return { state: 'too_large', config: null };
    const config = parseJsonc(buffer.subarray(0, bytesRead).toString('utf8'));
    return { state: config ? 'ready' : 'cannot_parse', config };
  } catch (error) {
    return { state: errorState(error), config: null };
  } finally {
    await handle?.close().catch(() => undefined);
  }
};

type LoadedFile = { state: ConfigFileState; config: Record<string, unknown> | null; path: string };

/** Magic Context reads `magic-context.json` when there is no `magic-context.jsonc`. */
export const loadEitherName = async (jsonc: string, load: (filePath: string) => Promise<Omit<LoadedFile, 'path'>>): Promise<LoadedFile> => {
  const first = await load(jsonc);
  if (first.state === 'absent' && jsonc.endsWith('.jsonc')) {
    const json = jsonc.slice(0, -1);
    const second = await load(json);
    if (second.state !== 'absent') return { ...second, path: json };
  }
  return { ...first, path: jsonc };
};

const view = ({ state, config, path: filePath }: LoadedFile, defaults: boolean): ConfigFileView =>
  ({ state, path: redactSecretText(filePath), ...config ? rowsOf(config, defaults) : { rows: [], truncated: false } });

/** A repository must not be able to point its config file at another file through a link. */
export const loadProjectFile = (directory: string): Promise<LoadedFile> => loadEitherName(
  path.join(directory, '.cortexkit', 'magic-context.jsonc'),
  async (file) => {
    try {
      await fs.lstat(file);
      if (await fs.realpath(file) !== path.join(await fs.realpath(directory), '.cortexkit', path.basename(file))) return { state: 'refused', config: null };
    } catch (error) {
      return { state: errorState(error), config: null };
    }
    return loadFile(file, constants.O_NOFOLLOW);
  },
);

/** The directories of the known projects that still exist. */
export const projectDirectories = async (paths: ConfigPaths): Promise<string[] | null> => {
  const { value } = await readBoth(paths, (magicContext, openCode) => {
    const found = new Set<string>();
    if (tableColumns(openCode, 'project').has('worktree')) {
      for (const row of openCode.prepare('SELECT worktree FROM project').all()) found.add(stringValue(row.worktree) ?? '');
    }
    const byIdentity = new Map<string, Set<string>>();
    for (const session of readSessions(magicContext, openCode) ?? []) {
      if (session.identity && session.directory) byIdentity.set(session.identity, (byIdentity.get(session.identity) ?? new Set()).add(session.directory));
    }
    for (const directories of byIdentity.values()) found.add(representative(directories));
    return [...found];
  });
  if (!value) return null;
  const existing = await Promise.all(value.map(async (directory) => {
    if (!path.isAbsolute(directory)) return null;
    return await fs.lstat(directory).then((info) => info.isDirectory() ? directory : null, () => null);
  }));
  return existing.filter((directory): directory is string => directory !== null);
};

export const projectId = (directory: string): string => createHash('sha256').update(directory).digest('hex').slice(0, 16);

const envelope = (state: 'ready' | 'partial', now: () => Date) => ({ schemaVersion: 1 as const, observedAt: now().toISOString(), state });

export const readUserConfig = async (paths: ConfigPaths, now = () => new Date()): Promise<ConfigOverview> => {
  // A user may link their own file, so links are followed here.
  const user = view(await loadEitherName(paths.magicContextUserConfig ?? '', (file) => loadFile(file, 0)), true);
  const directories = await projectDirectories(paths);
  const projects: ConfigOverview['projects'] = [];
  for (const directory of directories ?? []) {
    const { state } = await loadProjectFile(directory);
    if (state === 'absent') continue;
    projects.push({ id: projectId(directory), name: redactSecretText(path.basename(directory) || directory), path: redactSecretText(directory), state });
  }
  projects.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  return {
    ...envelope(directories ? 'ready' : 'partial', now),
    user,
    projects: projects.slice(0, MAX_PROJECTS),
    projectCount: directories?.length ?? null,
    truncated: projects.length > MAX_PROJECTS,
  };
};

export const readProjectConfig = async (paths: ConfigPaths, id: string, now = () => new Date()): Promise<ProjectConfig> => {
  const directories = await projectDirectories(paths);
  const directory = directories?.find((candidate) => projectId(candidate) === id);
  let file: ConfigFileView = { state: 'absent', path: '', rows: [], truncated: false };
  if (directory) {
    // Only what the project sets. Unset settings come from the user file or the defaults.
    file = view(await loadProjectFile(directory), false);
  }
  return { ...envelope(directories ? 'ready' : 'partial', now), project: id, file };
};
