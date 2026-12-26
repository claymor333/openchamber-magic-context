// The settings as the editing controls need them, and the two changes of the config files. The config
// writer does the change itself. The rules of Magic Context that a change must keep are in "For the
// route and the page" of docs/features/config-writing.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PermittedSetting, SettingEntry, Settings } from '../dashboard-settings-shared.js';
import { PERMITTED_KEYS, permittedKey, type ConfigScope } from './config-keys.js';
import { patchConfig } from './config-patch.js';
import { CONFIG_SETTINGS } from './config-settings.js';
import { configToken, writeConfig, type ConfigChange, type ConfigTarget } from './config-writer.js';
import {
  loadEitherName, loadFile, loadProjectFile, parseJsonc, projectDirectories, projectId, type ConfigPaths,
} from './dashboard-config.js';
import { readBoth } from './dashboard-db.js';
import { readProjectIndex } from './dashboard-memories.js';
import { WriteRefused, type ConfigWriteCode, type PrepareContext } from './dashboard-write.js';
import { combinedConfig as combined, effectiveSchedule, oldDreamerKeys, oldKeysChangedByUserTasks, TASK_DEFAULTS, withSchedulePairs, withVerifyBroad } from './dreamer-schedules.js';
import { redactSecretText } from './redaction.js';

const MAX_ENTRIES = 1_000;
const MAX_PATH_PARTS = 5;

/** A project is named by the `id` of the Config view or by its identity, as on its own page. */
export type Scope = { scope: 'user' } | { scope: 'project'; id?: string; project?: string };

type Config = Record<string, unknown>;
type Side = { config: Config; blocked: string | null; path: string };

const record = (value: unknown): Config | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Config : undefined;

const dreamerOf = (config: unknown): Config | undefined => record(record(config)?.dreamer);
const tasksOf = (config: unknown): unknown => dreamerOf(config)?.tasks;

const BLOCKED: Record<string, string> = { cannot_parse: 'unparsable', refused: 'link_refused', too_large: 'too_large', unreadable: 'unreadable' };
const sideOf = ({ state, config, path: file }: { state: string; config: Config | null; path: string }): Side =>
  ({ config: config ?? {}, blocked: BLOCKED[state] ?? null, path: file });
const loadUser = (paths: ConfigPaths): Promise<Side> =>
  loadEitherName(paths.magicContextUserConfig!, (file) => loadFile(file, 0)).then(sideOf);
const loadProject = (directory: string): Promise<Side> => loadProjectFile(directory).then(sideOf);
const userTarget = (paths: ConfigPaths): ConfigTarget => ({ scope: 'user', path: paths.magicContextUserConfig! });

const directoryOf = async (paths: ConfigPaths, at: { id?: string; project?: string }): Promise<string | null> => {
  if (at.id) return (await projectDirectories(paths))?.find((directory) => projectId(directory) === at.id) ?? null;
  if (!at.project) return null;
  const { value: index } = await readBoth(paths, readProjectIndex);
  // The same choice as the Dreamer view, so that a change goes to the file that it shows.
  const candidate = index?.projects.get(at.project)?.path || index?.directories.get(at.project);
  if (!candidate || !path.isAbsolute(candidate)) return null;
  return await fs.stat(candidate).then((info) => info.isDirectory(), () => false) ? candidate : null;
};

/**
 * The file with a setting of the old form, because of which a change of a task would change more
 * than it says, or null. For the user file, a project matters only while the user file has no tasks
 * of its own, and only when its first task would change how that project's old form is read.
 */
const oldForm = async (paths: ConfigPaths, user: Side, project: Side | null): Promise<string | null> => {
  if (oldDreamerKeys(user.config)) return user.path;
  if (project) return oldDreamerKeys(project.config) ? project.path : null;
  if (record(tasksOf(user.config))) return null;
  for (const directory of await projectDirectories(paths) ?? []) {
    const other = await loadProject(directory);
    if (oldKeysChangedByUserTasks(other.config)) return other.path;
  }
  return null;
};

/** The permitted settings that a file sets, in its order. */
const settingsOf = (scope: ConfigScope, config: Config, above: string[] = []): Array<{ path: string[]; value: unknown }> =>
  Object.entries(config).flatMap(([name, value]) => {
    const at = [...above, name];
    const found = permittedKey(scope, at);
    const object = record(value);
    if (object && (!found || found.key.map)) return at.length < MAX_PATH_PARTS ? settingsOf(scope, object, at) : [];
    return found ? [{ path: at, value }] : [];
  });

const holdsSecret = (value: unknown): boolean => typeof value === 'string' ? redactSecretText(value) !== value
  : typeof value === 'object' && value !== null && Object.values(value).some(holdsSecret);

const shown = (scope: ConfigScope, config: Config): SettingEntry[] => settingsOf(scope, config).slice(0, MAX_ENTRIES)
  .map(({ path: at, value }) => {
    const hidden = at.some(holdsSecret) || holdsSecret(value);
    return { path: at.map(redactSecretText), value: hidden ? null : value, hidden };
  });

const only = (value: unknown, names: Record<string, (part: unknown) => boolean>): boolean => {
  const object = record(value);
  return !!object && Object.entries(object).every(([name, part]) => Object.hasOwn(names, name) && names[name]!(part));
};
const text = (value: unknown): boolean => typeof value === 'string';

/** A harness block of a profile, as `ConfigProfileSchema` of Magic Context 0.49.167 allows it. */
const modelBlock = (qualifier: string, level: (value: unknown) => boolean) => (value: unknown): boolean => {
  const entry = (item: unknown): boolean => text(item) || only(item, { model: text, [qualifier]: level }) && text(record(item)!.model);
  return only(value, { model: entry, fallback_models: (list) => Array.isArray(list) && list.every(entry), [qualifier]: level });
};
const PI_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const agentModels = (value: unknown): boolean => only(value, {
  opencode: modelBlock('variant', text),
  pi: modelBlock('thinking_level', (level) => PI_LEVELS.includes(level as string)),
  omp: modelBlock('thinking_level', (level) => [...PI_LEVELS, 'inherit', 'auto'].includes(level as string)),
});

/** Magic Context ignores all profiles when one of them is not valid. */
const profilesOf = (user: Config): Config | undefined => {
  const profiles = record(user.profiles);
  return profiles && Object.entries(profiles).every(([name, profile]) => name.trim() !== ''
    && only(profile, { historian: agentModels, dreamer: agentModels })) ? profiles : undefined;
};

/** The profile of the user file that the project, or else the user, selects (`resolveConfigProfile`). */
const profileOf = (user: Config, project: Config): { name: string; config: Config } | null => {
  const selected = [project.profile, user.profile].map((value) => typeof value === 'string' ? value.trim() : '').find(Boolean);
  const profiles = profilesOf(user);
  const config = selected && profiles && Object.hasOwn(profiles, selected) ? record(profiles[selected]) : undefined;
  return config ? { name: selected!, config } : null;
};

/** A selected profile with Dreamer models makes the `dreamer` block that turns the Dreamer on. */
const hasBlock = (user: Config, project: Config): boolean =>
  !!dreamerOf(combined(user, project)) || !!record(profileOf(user, project)?.config.dreamer);

/** Whether the Dreamer of a project runs also without the `dreamer` block of its own file. */
const hasBlockWithout = (user: Config, project: Config): boolean => hasBlock(user, { ...project, dreamer: undefined });

const schedulesOf = (tasks: unknown): Record<string, string> =>
  Object.fromEntries(Object.keys(TASK_DEFAULTS).map((task) => [task, redactSecretText(effectiveSchedule(tasks, task))]));

/** A removal is no setting that the page can show. */
const permittedIn = (scope: ConfigScope): PermittedSetting[] => PERMITTED_KEYS
  .filter((item) => item.scopes.includes(scope) && item.value.type !== 'removal')
  .map(({ key, group, value, map }) => ({
    key, group, type: value.type,
    min: value.type === 'number' ? value.min : null,
    max: value.type === 'number' ? value.max ?? null : null,
    integer: value.type === 'number' && !!value.integer,
    values: value.type === 'choice' ? [...value.values] : null,
    map: map ?? null,
    fallback: CONFIG_SETTINGS[key]?.fallback ?? null,
  }));

const nothing = (state: 'missing' | 'error', observedAt: string): Settings => ({
  schemaVersion: 1, observedAt, state, id: null, token: null, blocked: null, permitted: [], values: [], inherited: [], profile: null,
  dreamer: { block: false, inheritedBlock: false, disabled: false, legacyOff: null, oldKeys: false, oldKeysFile: null, schedules: {}, inheritedSchedules: {}, defaults: {} },
});

export const readSettings = async (paths: ConfigPaths, at: Scope, now = () => new Date()): Promise<Settings> => {
  const observedAt = now().toISOString();
  if (!paths.magicContextUserConfig) return nothing('error', observedAt);
  const directory = at.scope === 'project' ? await directoryOf(paths, at) : null;
  if (at.scope === 'project' && !directory) return nothing('missing', observedAt);

  // The token comes before the values, so that a change between the two is refused at the write.
  const token = await configToken(directory ? { scope: 'project', directory } : userTarget(paths));
  const userToken = directory ? await configToken(userTarget(paths)) : token;
  const user = await loadUser(paths);
  const project = directory ? await loadProject(directory) : null;
  const blocked = token.code !== 'ok' ? token.code : user.blocked ?? project?.blocked ?? (userToken.code !== 'ok' ? userToken.code : null);
  const own = project?.config ?? {};
  const both = combined(user.config, own);
  const profile = profileOf(user.config, own);
  // Magic Context reads the old switch from the merged files, where the project's own value wins.
  const legacyOff = dreamerOf(both)?.enabled !== false ? null
    : directory && dreamerOf(user.config)?.enabled === false ? 'user' as const : 'own' as const;

  const oldKeysFile = await oldForm(paths, user, project);
  return {
    schemaVersion: 1,
    observedAt,
    state: 'ready',
    id: directory ? projectId(directory) : null,
    token: blocked || token.code !== 'ok' ? null : token.token,
    blocked,
    permitted: permittedIn(at.scope),
    values: shown(at.scope, directory ? own : user.config),
    inherited: directory ? shown('user', user.config) : [],
    profile: profile ? { name: redactSecretText(profile.name), paths: shown('user', profile.config).map((item) => item.path) } : null,
    dreamer: {
      block: hasBlock(user.config, own),
      inheritedBlock: directory ? hasBlockWithout(user.config, own) : false,
      disabled: legacyOff !== null || dreamerOf(both)?.disable === true,
      legacyOff,
      oldKeys: oldKeysFile !== null,
      oldKeysFile: oldKeysFile === null ? null : redactSecretText(oldKeysFile),
      schedules: schedulesOf(tasksOf(both)),
      inheritedSchedules: schedulesOf(directory ? tasksOf(user.config) : undefined),
      defaults: TASK_DEFAULTS,
    },
  };
};

type Files = { target: ConfigTarget; user: Side; project: Side | null };

/** The file that a write changes, and both files as they are. */
const open = async (paths: ConfigPaths, at: Scope): Promise<Files> => {
  if (!paths.magicContextUserConfig) throw new WriteRefused('unavailable');
  const directory = at.scope === 'project' ? await directoryOf(paths, at) : null;
  // The project is gone or moved since the page read it.
  if (at.scope === 'project' && !directory) throw new WriteRefused('changed');
  const user = await loadUser(paths);
  const project = directory ? await loadProject(directory) : null;
  if (user.blocked || project?.blocked) throw new WriteRefused('file-not-editable');
  return { target: directory ? { scope: 'project', directory } : userTarget(paths), user, project };
};

const ofTasks = (change: ConfigChange): boolean => change.path[0] === 'dreamer' && change.path[1] === 'tasks';
const named = (change: ConfigChange): string => change.path.join('.');

export const saveSettings = async (
  input: Scope & { token: string; changes: ConfigChange[] }, { paths, backupDir }: PrepareContext & { backupDir: string },
): Promise<{ code: ConfigWriteCode }> => {
  const { target, user, project } = await open(paths, input);
  // A task without a schedule is off, so a schedule is changed and never removed.
  if (input.changes.some((change) => ofTasks(change) && change.path.at(-1) === 'schedule' && !('value' in change))) {
    throw new WriteRefused('not-allowed');
  }
  if (input.changes.some(ofTasks) && await oldForm(paths, user, project)) throw new WriteRefused('not-allowed');

  const tasks = tasksOf(combined(user.config, project?.config ?? {}));
  const changes = withVerifyBroad(tasks, withSchedulePairs(tasks, input.changes));
  // `dreamer.enabled: false` would keep the Dreamer off whatever `dreamer.disable` says.
  const own = (project ?? user).config;
  if (changes.some((change) => named(change) === 'dreamer.disable') && !changes.some((change) => named(change) === 'dreamer.enabled')
    && dreamerOf(own) && Object.hasOwn(dreamerOf(own)!, 'enabled')) {
    changes.push({ path: ['dreamer', 'enabled'], remove: true });
  }
  // The last removal must not take the only `dreamer` block away: the project's Dreamer would stop.
  const keep = project && !hasBlockWithout(user.config, project.config) ? ['dreamer'] : [];
  return writeConfig({ target, token: input.token, changes, backupDir, keep });
};

/** The config as the writer would leave it, or null when the changes do not fit the file. */
const after = (text: string, changes: ConfigChange[]): Config | null => {
  const result = patchConfig(text, parseJsonc, changes);
  return 'code' in result ? null : parseJsonc(result.text);
};

/**
 * Removes the listed Dreamer settings of a project file, so that it inherits them. A task entry that
 * stays for a key or a comment of the user's gets the inherited schedule, because without one it
 * would be off.
 */
export const revertProject = async (
  input: { id?: string; project?: string; token: string }, { paths, backupDir }: PrepareContext & { backupDir: string },
): Promise<{ code: ConfigWriteCode }> => {
  const { target, user, project } = await open(paths, { scope: 'project', id: input.id, project: input.project });
  let changes: ConfigChange[] = settingsOf('project', project!.config)
    .filter(({ path: at }) => at[0] === 'dreamer').map(({ path: at }) => ({ path: at, remove: true }));
  // The writer compares the token with the file it changes; with nothing to change it is not called.
  if (!changes.length) {
    const now = await configToken(target);
    return { code: now.code === 'ok' && now.token === input.token ? 'unchanged' : 'changed' };
  }
  // The writer takes the old switch only together with the one that replaced it.
  if (changes.some((change) => named(change) === 'dreamer.enabled') && !changes.some((change) => named(change) === 'dreamer.disable')) {
    changes.push({ path: ['dreamer', 'disable'], remove: true });
  }
  if (changes.some(ofTasks) && await oldForm(paths, user, project)) throw new WriteRefused('not-allowed');

  const text = (await fs.readFile(project!.path, 'utf8')).replace(/^\uFEFF/, '');
  const inherited = tasksOf(user.config);
  const scheduleOf = (task: string, value: string): void => {
    const name = `dreamer.tasks.${task}.schedule`;
    changes = [...changes.filter((change) => named(change) !== name), { path: name.split('.'), value }];
  };
  const left = after(text, changes);
  if (!left) throw new WriteRefused('file-not-editable');
  for (const [task, entry] of Object.entries(record(tasksOf(left)) ?? {})) {
    if (typeof record(entry)?.schedule !== 'string' && changes.some((change) => ofTasks(change) && change.path[2] === task)) {
      scheduleOf(task, effectiveSchedule(inherited, task));
    }
  }
  // What is left of the project's tasks must not change what Magic Context derives for verify-broad.
  const wanted = effectiveSchedule(inherited, 'verify-broad');
  if (effectiveSchedule(tasksOf(combined(user.config, after(text, changes) ?? {})), 'verify-broad') !== wanted) {
    scheduleOf('verify-broad', wanted);
  }
  return writeConfig({ target, token: input.token, changes, backupDir });
};
