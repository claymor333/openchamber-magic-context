// What the card shows of the Git repository of a session folder. Only the fixed commands of this file run, with
// argument arrays and no shell, and with everything off that a repository could use to start a program of its own.
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Repository, RepositoryChanges, RepositoryOperation } from '../shared.js';

const COMMAND_TIMEOUT_MS = 5_000;
/** All commands of one read together. */
const READ_TIMEOUT_MS = 8_000;
const OUTPUT_BYTES = 4 * 1_024 * 1_024;
/**
 * One read of a folder serves all views. The next one waits ten times as long as it took, so that a slow
 * repository is read less often: at least this long, and at most a minute. The wait starts when a read ends, so
 * the least wait is shorter than the 10 seconds between the reads of a view: each of them gets a new read.
 */
export const REPOSITORY_INTERVAL_MS = 9_000;
/** A failed read is tried again by the retry of a view, so its shortest wait is less. */
const FAILED_INTERVAL_MS = 1_500;
/** Also the wait after a read that ran out of time, which would only do so again. */
const MAX_INTERVAL_MS = 60_000;
const DURATIONS_TO_WAIT = 10;
const FOLDERS = 20;
// The limits of the built-in card for files that Git does not track yet.
const UNTRACKED_FOLDER_FILES = 1_000;
const NEW_FILES = 200;
const NEW_FILE_BYTES = 1_024 * 1_024;
const FILTERS = 50;

export type GitOptions = { command?: string; commandTimeoutMs?: number; outputBytes?: number };
/** `timedOut` makes the next read of this folder wait longer. */
export type RepositoryRead = Omit<Repository, 'schemaVersion' | 'sessionId'> & { timedOut: boolean };

const INHERITED = ['PATH', 'HOME', 'USER', 'LOGNAME', 'XDG_CONFIG_HOME', 'TMPDIR', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'SYSTEMROOT', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT', 'WINDIR'];

/**
 * The entries of PATH that name one folder for every program. An empty or a relative entry would be looked up
 * from the folder of the repository, so a program in the repository could stand in for one of the user.
 */
const searchFolders = (value: string, platform: NodeJS.Platform): string[] => value
  .split(platform === 'win32' ? ';' : ':')
  .map((entry) => platform === 'win32' ? entry.replace(/^"(.*)"$/, '$1') : entry)
  .filter((entry) => path.isAbsolute(entry));

/** Git by its full path, looked up for each read. On Windows only a program file, not a script file. */
export const findGit = async (value = process.env.PATH ?? '', platform: NodeJS.Platform = process.platform): Promise<string | null> => {
  for (const folder of searchFolders(value, platform)) {
    const candidate = path.join(folder, platform === 'win32' ? 'git.exe' : 'git');
    const runnable = await stat(candidate).then((info) => info.isFile(), () => false)
      // Windows has no permission to run a file; the name says that it is a program.
      && (platform === 'win32' || await access(candidate, constants.X_OK).then(() => true, () => false));
    if (runnable) return candidate;
  }
  return null;
};

// No prompt, no pager, no write of the index, and no fetch of an object that a partial clone lacks.
const environment = (): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(INHERITED.flatMap((name) => process.env[name] === undefined ? [] : [[name, process.env[name]]])),
  // Git finds the programs of the filters of the user in it.
  PATH: searchFolders(process.env.PATH ?? '', process.platform).join(path.delimiter),
  LANG: 'C', LC_ALL: 'C',
  GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '', GIT_PAGER: 'cat', PAGER: 'cat',
  GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '',
});

const SETTINGS = [
  'core.fsmonitor=false', 'core.hooksPath=/dev/null', 'core.pager=cat', 'core.askPass=', 'log.showSignature=false',
  'protocol.allow=never', 'submodule.recurse=false', 'status.submoduleSummary=false',
];

/** `tooMuch`: the command wrote more than the limit and was stopped. */
type Output = { code: number | null; text: string; stderr: string; timedOut: boolean; failed: boolean; tooMuch?: boolean };

const run = (command: string, folder: string, args: readonly string[], timeoutMs: number, limit: number): Promise<Output> => new Promise((resolve) => {
  const failure = { code: null, text: '', stderr: '', failed: true };
  if (timeoutMs <= 0) {
    resolve({ ...failure, timedOut: true });
    return;
  }
  // Its own process group, so that the end of a command ends what it started too.
  const group = process.platform !== 'win32';
  const child = spawn(command, args, { cwd: folder, env: environment(), shell: false, stdio: ['ignore', 'pipe', 'pipe'], detached: group, windowsHide: true });
  const chunks: Buffer[] = [];
  let bytes = 0;
  let stderr = '';
  let done = false;
  const end = (output: Output): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    resolve(output);
  };
  const kill = (): void => {
    try {
      if (group && child.pid) process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      // It has ended.
    }
  };
  const timer = setTimeout(() => { kill(); end({ ...failure, timedOut: true }); }, timeoutMs);
  child.stdout.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > limit) {
      kill();
      end({ ...failure, timedOut: false, tooMuch: true });
    } else chunks.push(chunk);
  });
  child.stderr.on('data', (chunk: Buffer) => { if (stderr.length < 2_000) stderr += chunk.toString('utf8'); });
  child.on('error', () => end({ ...failure, timedOut: false }));
  child.on('close', (code) => end({ code, text: Buffer.concat(chunks).toString('utf8'), stderr, timedOut: false, failed: code !== 0 }));
});

const NOTHING = { repository: false, project: null, branch: null, ahead: null, behind: null, operation: null, changes: null } as const;

type Git = (args: readonly string[]) => Promise<Output>;

/**
 * The filters that the repository configures for itself run a program on `status` and `diff`, so each one is
 * switched off. A filter of the settings of the user, such as Git LFS, stays. Git LFS also starts the
 * `lfs.extension.*` programs of the repository, which no switch removes. Null: not every one can be.
 */
const filterSwitches = async (git: Git): Promise<string[] | null> => {
  const output = await git(['config', '--show-scope', '--name-only', '-z', '--get-regexp', '^(filter|lfs)\\.']);
  // 1: no such setting at all.
  if (output.code === 1) return [];
  if (output.failed) return null;
  const fields = output.text.split('\0');
  const names = new Set<string>();
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const scope = fields[index]!;
    if (scope !== 'local' && scope !== 'worktree') continue;
    const key = fields[index + 1]!;
    // Git keeps the case of the middle part; Git LFS reads every case.
    if (key.toLowerCase().startsWith('lfs.extension.')) return null;
    if (key.startsWith('filter.')) names.add(key.slice('filter.'.length, key.lastIndexOf('.')));
  }
  // `-c` ends the name of a setting at its first "=".
  if (names.size > FILTERS || [...names].some((name) => name.includes('='))) return null;
  return [...names].flatMap((name) => ['clean=', 'smudge=', 'process=', 'required=false'].flatMap((setting) => ['-c', `filter.${name}.${setting}`]));
};

const inside = (folder: string, root: string): boolean => {
  const relative = path.relative(root, folder);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const exists = (file: string): Promise<boolean> => stat(file).then(() => true, () => false);

const operationOf = async (gitDirectory: string): Promise<RepositoryOperation | null> => {
  // A rebase that stops on a conflict has other markers too, so it comes first.
  for (const [marker, operation] of [
    ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'], ['MERGE_HEAD', 'merge'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert'], ['BISECT_LOG', 'bisect'],
  ] as const) {
    if (await exists(path.join(gitDirectory, marker))) return operation;
  }
  return null;
};

type Changed = { code: string; path: string };

const parseStatus = (text: string): { head: string; files: Changed[] } => {
  const [head = '', ...records] = text.split('\0');
  const files: Changed[] = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]!;
    if (record.length < 4) continue;
    const code = record.slice(0, 2);
    files.push({ code, path: record.slice(3) });
    // A renamed or a copied file is followed by its old path.
    if (/[RC]/.test(code)) index += 1;
  }
  return { head, files };
};

/** A new folder is one entry of the status. The built-in card counts its files, up to a limit. */
const expandFolders = async (git: Git, files: Changed[]): Promise<Changed[] | null> => {
  const folders = files.filter((file) => file.code === '??' && file.path.endsWith('/'));
  if (!folders.length) return files;
  const list = (of: Changed[]) => git(['--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', ...of.map((folder) => folder.path)]);
  const all = await list(folders);
  // One command reads them all. When that is too much, each folder is read for itself, and one whose own list
  // is too long counts as one entry.
  const listings = all.tooMuch ? [] : [all];
  if (all.tooMuch) {
    for (const folder of folders) {
      const one = await list([folder]);
      if (!one.tooMuch) listings.push(one);
    }
  }
  if (listings.some((listing) => listing.failed)) return null;
  const paths = listings.flatMap((listing) => listing.text.split('\0').filter(Boolean));
  return files.flatMap((file) => {
    if (!folders.includes(file)) return [file];
    const inside = paths.filter((entry) => entry.startsWith(file.path));
    return !inside.length || inside.length > UNTRACKED_FOLDER_FILES || inside.includes(file.path) ? [file] : inside.map((entry) => ({ code: '??', path: entry }));
  });
};

type Stats = Map<string, { insertions: number; deletions: number }>;

const numbers = (text: string): Stats => {
  const stats: Stats = new Map();
  const tokens = text.split('\0');
  for (let index = 0; index < tokens.length; index += 1) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(tokens[index]!);
    if (!match) continue;
    let file = match[3]!;
    // A rename: the old and the new path follow.
    if (!file) {
      file = tokens[index + 2] ?? '';
      index += 2;
    }
    const before = stats.get(file) ?? { insertions: 0, deletions: 0 };
    stats.set(file, { insertions: before.insertions + (Number(match[1]) || 0), deletions: before.deletions + (Number(match[2]) || 0) });
  }
  return stats;
};

/**
 * The lines of a new file of the work tree, which Git does not count. Only a regular file is opened, and only
 * its lines are kept.
 */
const newLines = async (root: string, name: string): Promise<number | null> => {
  const file = path.join(root, name);
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    // A folder on the way can be a symbolic link that leads out of the work tree.
    if (!inside(await realpath(path.dirname(file)), root)) return null;
    handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const info = await handle.stat();
    if (!info.isFile() || info.size > NEW_FILE_BYTES) return null;
    const content = await handle.readFile();
    if (content.includes(0)) return 0;
    let lines = 0;
    for (let at = content.indexOf(10); at !== -1; at = content.indexOf(10, at + 1)) lines += 1;
    return content.length && content[content.length - 1] !== 10 ? lines + 1 : lines;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
};

const changesOf = async (git: Git, root: string, files: Changed[]): Promise<{ changes: RepositoryChanges; failed: boolean; timedOut: boolean } | null> => {
  const expanded = await expandFolders(git, files);
  if (!expanded) return null;
  const count = { files: expanded.length, additions: null, deletions: null };
  if (!expanded.length) return { changes: { files: 0, additions: 0, deletions: 0 }, failed: false, timedOut: false };
  const options = ['--numstat', '-z', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty'];
  const staged = await git(['diff', '--cached', ...options]);
  const working = staged.failed ? staged : await git(['diff-files', '-M', ...options]);
  if (working.failed) return { changes: count, failed: true, timedOut: working.timedOut };
  const stagedStats = numbers(staged.text);
  const workingStats = numbers(working.text);
  let counted = 0;
  for (const file of expanded) {
    if (counted >= NEW_FILES) break;
    const kind = file.code[1] !== ' ' ? file.code[1] : file.code[0];
    if (kind !== '?' && kind !== 'A') continue;
    const target = file.code[1] === '?' || file.code[1] === 'A' ? workingStats : stagedStats;
    if ((target.get(file.path)?.insertions ?? 0) > 0) continue;
    const lines = await newLines(root, file.path);
    if (lines === null) continue;
    target.set(file.path, { insertions: lines, deletions: 0 });
    counted += 1;
  }
  const all = [...stagedStats.values(), ...workingStats.values()];
  return {
    changes: { files: expanded.length, additions: all.reduce((sum, file) => sum + file.insertions, 0), deletions: all.reduce((sum, file) => sum + file.deletions, 0) },
    failed: false,
    timedOut: false,
  };
};

/**
 * The commits of a branch without upstream, against the branch that it was made from or else the main branch,
 * and without those that any remote has. The built-in card does this; it also follows stacked branches, which
 * this leaves out.
 */
const unpublished = async (git: Git, branch: string, upstreamGone: boolean): Promise<number | null> => {
  const line = async (args: string[]): Promise<string> => {
    const output = await git(args);
    return output.failed ? '' : output.text.trim();
  };
  const resolves = async (ref: string): Promise<boolean> => !ref.startsWith('-') && !!(await line(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]));
  const parents = async (): Promise<string[]> => {
    if (branch === 'HEAD') return [];
    const recorded = await line(['config', '--get', `branch.${branch}.gh-merge-base`]);
    const created = (await line(['reflog', 'show', '--format=%gs', `refs/heads/${branch}`, '--']))
      .split('\n').reverse().map((subject) => /^branch: Created from (.+)$/.exec(subject.trim())?.[1]).find(Boolean) ?? '';
    let source = '';
    if (created && created !== branch && !created.startsWith('-') && !/^HEAD(@|$)|^[0-9a-f]{7,40}$/i.test(created)) {
      const full = await line(['rev-parse', '--symbolic-full-name', created]);
      // A copy of this branch on a remote is not its base.
      if (full.startsWith('refs/heads/') || (full.startsWith('refs/remotes/') && full.split('/').slice(3).join('/') !== branch)) source = created;
    }
    const parent = recorded && recorded !== branch ? recorded : source;
    if (!parent) return [];
    const remotes = (await line(['remote'])).split('\n').filter(Boolean);
    return [parent, ...remotes.map((remote) => `${remote}/${parent}`)];
  };
  const originHead = (await line(['symbolic-ref', '-q', 'refs/remotes/origin/HEAD'])).replace(/^refs\/remotes\//, '');
  let base: string | null = null;
  for (const ref of [...await parents(), originHead, 'origin/main', 'origin/master', 'main', 'master']) {
    if (ref && ref !== branch && await resolves(ref)) {
      base = ref;
      break;
    }
  }
  if (!base && !upstreamGone) return null;
  const count = await line(['rev-list', '--count', '--ignore-missing', 'HEAD', '--not', ...(base ? [base] : []), '--remotes', '--']);
  return /^\d+$/.test(count) ? Number(count) : null;
};

export const readRepository = async (folder: string, { command, commandTimeoutMs = COMMAND_TIMEOUT_MS, outputBytes = OUTPUT_BYTES }: GitOptions = {}): Promise<RepositoryRead> => {
  const none: RepositoryRead = { ...NOTHING, failed: false, timedOut: false };
  const broken: RepositoryRead = { ...NOTHING, failed: true, timedOut: false };
  if (!await stat(folder).then((info) => info.isDirectory(), () => false)) return none;
  const program = command ?? await findGit();
  if (!program) return broken;
  const deadline = Date.now() + Math.min(READ_TIMEOUT_MS, commandTimeoutMs * 4);
  let timedOut = false;
  let switches: string[] = [];
  let cwd = folder;
  const git: Git = async (args) => {
    const output = await run(program, cwd, [
      '--no-optional-locks', '--no-pager', ...SETTINGS.flatMap((setting) => ['-c', setting]), ...switches, ...args,
    ], Math.min(commandTimeoutMs, deadline - Date.now()), outputBytes);
    timedOut ||= output.timedOut;
    return output;
  };

  const found = await git(['rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir']);
  if (found.failed) {
    // Not a repository, or the Git folder itself. Both have nothing to show.
    return /not a git repository|must be run in a work tree/i.test(found.stderr) ? none : { ...broken, timedOut };
  }
  const [top = '', gitDirectory = '', common = ''] = found.text.split('\n');
  const [root, real] = await Promise.all([realpath(top), realpath(folder)]).catch(() => ['', '']);
  // A `core.worktree` setting can name any folder; only a work tree that holds the session folder is read.
  if (!root || !inside(real!, root)) return none;
  const commonDirectory = path.resolve(folder, common);
  const project = path.basename(path.basename(commonDirectory) === '.git' ? path.dirname(commonDirectory) : root) || null;
  cwd = root;
  const result: RepositoryRead = { ...NOTHING, repository: true, project, failed: false, timedOut: false };
  result.operation = await operationOf(gitDirectory);

  const head = await git(['symbolic-ref', '--quiet', '--short', 'HEAD']);
  // 1: HEAD names a commit, not a branch.
  result.branch = head.code === 1 ? 'HEAD' : head.failed ? null : head.text.replace(/\n$/, '');
  const detached = head.code === 1;

  const filters = await filterSwitches(git);
  if (!filters) return { ...result, failed: true, timedOut };
  switches = filters;
  const status = await git(['status', '--porcelain', '-b', '-z', '-unormal', '--ahead-behind', '--ignore-submodules=dirty']);
  if (status.failed) return { ...result, failed: true, timedOut };
  const { head: line, files } = parseStatus(status.text);
  const counted = await changesOf(git, root, files);
  result.changes = counted?.changes ?? null;

  const tracking = line.includes('...');
  const gone = /\[gone\]$/.test(line);
  const unborn = /^## (No commits yet on|Initial commit on) /.test(line);
  const count = (word: 'ahead' | 'behind'): number => Number(new RegExp(`\\[[^\\]]*\\b${word} (\\d+)`).exec(line)?.[1] ?? 0);
  // A detached HEAD has no upstream, so its commits are counted against the main branch.
  if (!unborn) {
    if (tracking && !gone) {
      result.ahead = count('ahead');
      result.behind = count('behind');
    } else if (result.branch) {
      // Only the commands of this count decide whether it ran out of time.
      const earlier = timedOut;
      timedOut = false;
      result.ahead = await unpublished(git, result.branch, gone);
      // A count of commits that ran out of time is not a count: the earlier one stays in the card.
      if (timedOut) result.ahead = null;
      result.behind = result.ahead === null ? null : 0;
      timedOut ||= earlier;
    }
  }
  result.failed = timedOut || !counted || counted.failed || head.failed && !detached;
  result.timedOut = timedOut;
  return result;
};

/** One read for all views of a folder, at most one in each interval. */
export const createRepositoryReads = ({ directoryOf, read = readRepository, now = Date.now }: {
  directoryOf: (sessionId: string) => string | null | Promise<string | null>;
  read?: (folder: string) => Promise<RepositoryRead>;
  now?: () => number;
}) => {
  const folders = new Map<string, { endedAt: number; keepMs: number; value: Promise<RepositoryRead> }>();
  return {
    async read(sessionId: string): Promise<Repository> {
      const folder = await directoryOf(sessionId);
      if (folder === null) return { schemaVersion: 1, sessionId, ...NOTHING, failed: false };
      let entry = folders.get(folder);
      if (!entry || now() - entry.endedAt >= entry.keepMs) {
        const startedAt = now();
        // Not ended yet: every view waits for this read.
        const started = { endedAt: Number.POSITIVE_INFINITY, keepMs: 0, value: read(folder) };
        const end = (failed: boolean, timedOut: boolean): void => {
          started.endedAt = now();
          const shortest = failed ? FAILED_INTERVAL_MS : REPOSITORY_INTERVAL_MS;
          started.keepMs = timedOut ? MAX_INTERVAL_MS : Math.min(MAX_INTERVAL_MS, Math.max(shortest, (started.endedAt - startedAt) * DURATIONS_TO_WAIT));
        };
        void started.value.then((result) => { end(result.failed, result.timedOut); }, () => { end(true, false); });
        folders.delete(folder);
        folders.set(folder, started);
        for (const oldest of folders.keys()) {
          if (folders.size <= FOLDERS) break;
          folders.delete(oldest);
        }
        entry = started;
      }
      const { timedOut: _timedOut, ...result } = await entry.value;
      return { schemaVersion: 1, sessionId, ...result };
    },
  };
};
