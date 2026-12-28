// The Git reads of the card, on invented repositories.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { createRepositoryReads, findGit, readRepository, REPOSITORY_INTERVAL_MS } from './repository.js';

const folders: string[] = [];
afterEach(async () => { for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true }); });

const temporary = async (): Promise<string> => {
  const folder = await mkdtemp(path.join(tmpdir(), 'mc-repo-'));
  folders.push(folder);
  return folder;
};

const git = (folder: string, ...args: string[]): string => execFileSync('git', ['-C', folder, ...args], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  // The settings of the person who runs the tests are not part of them.
  env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', HOME: '/nonexistent', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' },
});

const file = async (folder: string, name: string, lines: number, word = 'line'): Promise<void> => {
  await mkdir(path.dirname(path.join(folder, name)), { recursive: true });
  await writeFile(path.join(folder, name), Array.from({ length: lines }, (_, index) => `${word} ${index}\n`).join(''));
};

const commit = async (folder: string, name: string, lines: number): Promise<void> => {
  await file(folder, name, lines);
  git(folder, 'add', '-A');
  git(folder, 'commit', '-qm', `add ${name}`);
};

/** A repository `<temporary>/invented` with one commit on `main`. */
const repository = async (): Promise<string> => {
  const folder = path.join(await temporary(), 'invented');
  await mkdir(folder);
  git(folder, 'init', '-q', '-b', 'main');
  await commit(folder, 'first.txt', 3);
  return folder;
};

/** A clone of `repository()`, so that it has a remote and an upstream. */
const clone = async (): Promise<{ origin: string; folder: string }> => {
  const origin = await repository();
  const folder = path.join(path.dirname(origin), 'copy');
  git(path.dirname(origin), 'clone', '-q', origin, folder);
  return { origin, folder };
};

const script = async (text: string): Promise<string> => {
  const name = path.join(await temporary(), 'fake-git');
  await writeFile(name, `#!/bin/sh\n${text}\n`);
  await chmod(name, 0o755);
  return name;
};

const nothing = { project: null, branch: null, ahead: null, behind: null, operation: null, changes: null };

describe('the repository of a session folder', () => {
  test('gives project, branch, commits ahead and behind, and the changed files with their lines', async () => {
    const { origin, folder } = await clone();
    await commit(origin, 'theirs.txt', 1);
    git(folder, 'fetch', '-q');
    await commit(folder, 'mine.txt', 1);
    await commit(folder, 'mine-too.txt', 1);
    await file(folder, 'first.txt', 5); // two lines added
    await file(folder, 'staged.txt', 4);
    git(folder, 'add', 'staged.txt');
    await file(folder, 'new/one.txt', 2);
    await file(folder, 'new/two.txt', 1);
    assert.deepEqual(await readRepository(folder), {
      repository: true, failed: false, timedOut: false, project: 'copy', branch: 'main', ahead: 2, behind: 1, operation: null,
      changes: { files: 4, additions: 9, deletions: 0 },
    });
  });

  test('counts a renamed, a removed, a binary, and a symbolic link file as the host does', async () => {
    const folder = await repository();
    await commit(folder, 'gone.txt', 2);
    await commit(folder, 'old.txt', 8);
    git(folder, 'mv', 'old.txt', 'renamed.txt');
    await rm(path.join(folder, 'gone.txt'));
    await writeFile(path.join(folder, 'binary.bin'), Buffer.from([1, 0, 2, 10, 3]));
    await symlink('/etc/hostname', path.join(folder, 'link'));
    const { changes } = await readRepository(folder);
    assert.deepEqual(changes, { files: 4, additions: 0, deletions: 2 });
  });

  test('works from a folder inside the repository', async () => {
    const folder = await repository();
    await file(folder, 'deep/down/new.txt', 2);
    const result = await readRepository(path.join(folder, 'deep/down'));
    assert.deepEqual([result.project, result.branch, result.changes], ['invented', 'main', { files: 1, additions: 2, deletions: 0 }]);
  });

  test('names a worktree after the main checkout', async () => {
    const folder = await repository();
    const other = path.join(path.dirname(folder), 'invented-side');
    git(folder, 'worktree', 'add', '-q', '-b', 'side', other);
    const result = await readRepository(other);
    assert.deepEqual([result.project, result.branch, result.changes], ['invented', 'side', { files: 0, additions: 0, deletions: 0 }]);
  });

  test('calls a detached HEAD "HEAD" and counts its commits that no remote has, as the host does', async () => {
    const { folder } = await clone();
    git(folder, 'checkout', '-q', '--detach');
    const at = await readRepository(folder);
    assert.deepEqual([at.branch, at.ahead, at.behind, at.failed], ['HEAD', 0, 0, false]);
    await commit(folder, 'mine.txt', 1);
    await commit(folder, 'mine-too.txt', 1);
    const past = createRepositoryReads({ directoryOf: () => folder });
    const result = await past.read('ses_one');
    assert.deepEqual([result.branch, result.ahead, result.behind, result.failed], ['HEAD', 2, 0, false]);
  });

  test('counts a branch without upstream against the branch that it was made from', async () => {
    const { folder } = await clone();
    git(folder, 'checkout', '-q', '-b', 'feature');
    await commit(folder, 'mine.txt', 1);
    const result = await readRepository(folder);
    assert.deepEqual([result.branch, result.ahead, result.behind], ['feature', 1, 0]);
  });

  test('gives no count without upstream and without another branch', async () => {
    const folder = await repository();
    const result = await readRepository(folder);
    assert.deepEqual([result.branch, result.ahead, result.behind, result.failed], ['main', null, null, false]);
  });

  test('counts again when the upstream branch is gone', async () => {
    const { folder } = await clone();
    git(folder, 'checkout', '-q', '-b', 'feature');
    git(folder, 'push', '-q', '-u', 'origin', 'feature');
    await commit(folder, 'mine.txt', 1);
    git(folder, 'update-ref', '-d', 'refs/remotes/origin/feature');
    assert.equal((await readRepository(folder)).ahead, 1);
  });

  test('reads a repository without commits', async () => {
    const folder = await temporary();
    git(folder, 'init', '-q', '-b', 'main');
    await file(folder, 'new.txt', 2);
    await file(folder, 'staged.txt', 3);
    git(folder, 'add', 'staged.txt');
    const result = await readRepository(folder);
    assert.deepEqual([result.branch, result.ahead, result.behind, result.failed], ['main', null, null, false]);
    assert.deepEqual(result.changes, { files: 2, additions: 5, deletions: 0 });
  });

  test('keeps a branch name with special characters as it is', async () => {
    const folder = await repository();
    const name = "feat/$(id)>';é&<b>";
    git(folder, 'checkout', '-q', '-b', name);
    const result = await readRepository(folder);
    assert.deepEqual([result.branch, result.failed], [name, false]);
  });

  test('is not an error outside a repository, for a folder that is gone, and inside the Git folder', async () => {
    const folder = await temporary();
    for (const where of [folder, path.join(folder, 'gone'), path.join(await repository(), '.git')]) {
      assert.deepEqual(await readRepository(where), { repository: false, failed: false, timedOut: false, ...nothing }, where);
    }
  });

  test('does not read a work tree that does not hold the session folder', async () => {
    const folder = await repository();
    const elsewhere = await temporary();
    await file(elsewhere, 'private.txt', 2);
    git(folder, 'config', 'core.worktree', elsewhere);
    assert.equal((await readRepository(folder)).repository, false);
  });

  test('says which operation is in progress', async () => {
    const folder = await repository();
    const gitDirectory = path.join(folder, '.git');
    for (const [marker, operation] of [['BISECT_LOG', 'bisect'], ['REVERT_HEAD', 'revert'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['MERGE_HEAD', 'merge']] as const) {
      await writeFile(path.join(gitDirectory, marker), `${git(folder, 'rev-parse', 'HEAD')}`);
      assert.equal((await readRepository(folder)).operation, operation, marker);
    }
    // A rebase that stopped on a conflict has the other markers too.
    await mkdir(path.join(gitDirectory, 'rebase-merge'));
    assert.equal((await readRepository(folder)).operation, 'rebase');
  });
});

describe('Git reads that fail', () => {
  test('give nothing when Git is missing', async () => {
    const folder = await repository();
    assert.deepEqual(await readRepository(folder, { command: '/nonexistent/git' }), { repository: false, failed: true, timedOut: false, ...nothing });
  });

  test('end at the time limit', async () => {
    const folder = await repository();
    const started = Date.now();
    const result = await readRepository(folder, { command: await script('sleep 30'), commandTimeoutMs: 100 });
    assert.deepEqual([result.failed, result.timedOut], [true, true]);
    assert.ok(Date.now() - started < 3_000, `${Date.now() - started} ms`);
  });

  test('keep project and branch when only the status is too slow', async () => {
    const folder = await repository();
    const command = await script('case " $* " in *" status "*) sleep 30;; esac\nexec git "$@"');
    const result = await readRepository(folder, { command, commandTimeoutMs: 1_000 });
    assert.deepEqual([result.repository, result.failed, result.timedOut], [true, true, true]);
    assert.deepEqual([result.project, result.branch, result.changes, result.ahead], ['invented', 'main', null, null]);
  });

  // The status gives the counts of a branch with an upstream, so a later command cannot take them back.
  test('keep commits ahead and behind of a branch with an upstream when the changed lines are too slow', async () => {
    const { folder } = await clone();
    await commit(folder, 'mine.txt', 1);
    await file(folder, 'first.txt', 5);
    const command = await script('case " $* " in *" diff-files "*) sleep 30;; esac\nexec git "$@"');
    const result = await readRepository(folder, { command, commandTimeoutMs: 1_000 });
    assert.deepEqual([result.failed, result.timedOut], [true, true]);
    assert.deepEqual([result.ahead, result.behind, result.changes], [1, 0, { files: 1, additions: null, deletions: null }]);
  });

  test('keep the count of commits without an upstream when only the changed lines are too slow', async () => {
    const { folder } = await clone();
    git(folder, 'checkout', '-q', '-b', 'feature');
    await commit(folder, 'mine.txt', 1);
    await file(folder, 'first.txt', 5);
    const command = await script('case " $* " in *" diff-files "*) sleep 30;; esac\nexec git "$@"');
    const result = await readRepository(folder, { command, commandTimeoutMs: 1_000 });
    assert.deepEqual([result.failed, result.ahead, result.behind], [true, 1, 0]);
  });

  // The count of commits ahead comes after the status; a failed read keeps the earlier count in the card.
  for (const [step, name] of [['rev-list', 'the count'], ['rev-parse --verify', 'the search for the base']] as const) {
    test(`fail when ${name} of the commits ahead runs out of time`, async () => {
      const { folder } = await clone();
      git(folder, 'checkout', '-q', '-b', 'feature');
      await commit(folder, 'mine.txt', 1);
      const command = await script(`case " $* " in *" ${step} "*) sleep 30;; esac\nexec git "$@"`);
      const result = await readRepository(folder, { command, commandTimeoutMs: 1_000 });
      assert.deepEqual([result.failed, result.timedOut, result.ahead, result.behind], [true, true, null, null]);
      assert.deepEqual([result.branch, result.changes?.files], ['feature', 0]);
    });
  }

  test('stop a command that writes too much', async () => {
    const folder = await repository();
    for (let index = 0; index < 50; index += 1) await file(folder, `a-new-file-with-a-long-name-${index}.txt`, 1);
    const result = await readRepository(folder, { outputBytes: 500 });
    assert.deepEqual([result.branch, result.changes, result.failed], ['main', null, true]);
  });

  test('count a new folder as one entry when the list of its files is too long, as the host does', async () => {
    const folder = await repository();
    for (let index = 0; index < 50; index += 1) await file(folder, `large/a-new-file-with-a-long-name-${index}.txt`, 1);
    await file(folder, 'small/one.txt', 2);
    await file(folder, 'small/two.txt', 1);
    await file(folder, 'first.txt', 4);
    const result = await readRepository(folder, { outputBytes: 500 });
    assert.deepEqual([result.failed, result.changes], [false, { files: 4, additions: 4, deletions: 0 }]);
  });
});

describe('a repository that tries to start a program', () => {
  test('starts none', async () => {
    const folder = await repository();
    const marks = await temporary();
    const run = (name: string) => `sh -c 'touch ${marks}/${name}; cat'`;
    await commit(folder, 'filtered.dat', 2);
    await commit(folder, 'converted.doc', 2);
    await writeFile(path.join(folder, '.gitattributes'), '*.dat filter=evil\n*.doc diff=evil\n');
    git(folder, 'add', '-A');
    git(folder, 'commit', '-qm', 'attributes');

    // A submodule with its own filter and a change of its own.
    const inner = await repository();
    git(folder, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', inner, 'sub');
    await writeFile(path.join(folder, 'sub', '.gitattributes'), '*.txt filter=inner\n');
    git(folder, 'commit', '-qm', 'submodule');
    git(path.join(folder, 'sub'), 'config', 'filter.inner.clean', run('submodule-filter'));

    const hooks = path.join(marks, 'hooks');
    await mkdir(hooks);
    await writeFile(path.join(hooks, 'post-index-change'), `#!/bin/sh\ntouch ${marks}/hook\n`);
    await chmod(path.join(hooks, 'post-index-change'), 0o755);
    for (const [key, value] of [
      ['filter.evil.clean', run('clean')], ['filter.evil.smudge', run('smudge')], ['filter.evil.required', 'true'],
      ['filter.with space.and.dots.clean', run('clean-named')],
      ['core.fsmonitor', `touch ${marks}/fsmonitor; false`], ['core.hooksPath', hooks], ['core.pager', run('pager')],
      ['diff.external', run('external')], ['diff.evil.textconv', run('textconv')], ['diff.evil.command', run('driver')],
      ['log.showSignature', 'true'], ['gpg.program', `${marks}/gpg`], ['core.askPass', `${marks}/askpass`],
      ['status.submoduleSummary', 'true'], ['submodule.recurse', 'true'],
    ] as const) git(folder, 'config', key, value);

    // Changed files with new times, so that Git has to look at what they hold.
    await file(folder, 'filtered.dat', 3);
    await file(folder, 'converted.doc', 3);
    await file(folder, 'sub/first.txt', 4);
    for (const name of ['filtered.dat', 'converted.doc', 'first.txt', 'sub/first.txt']) await utimes(path.join(folder, name), 1, 1);
    for (const name of await readdir(marks)) if (name !== 'hooks') await rm(path.join(marks, name));

    const result = await readRepository(folder);
    assert.deepEqual([result.branch, result.failed], ['main', false]);
    assert.deepEqual((await readdir(marks)).filter((name) => name !== 'hooks'), []);
  });

  // Git LFS is a filter from the user's own settings, and it starts the extension programs that any config names.
  // This stand-in does the same, so the test needs no Git LFS.
  const userHome = async (gitconfig: string): Promise<string> => {
    const home = await temporary();
    await writeFile(path.join(home, '.gitconfig'), gitconfig);
    process.env.HOME = home;
    return home;
  };
  const lfsStandIn = async (): Promise<string> => script([
    "git config --name-only --get-regexp '^lfs\\.[Ee]xtension\\..*\\.clean$' | while read -r key; do sh -c \"$(git config --get \"$key\")\" </dev/null; done",
    'cat',
  ].join('\n'));
  const filtered = async (): Promise<string> => {
    const folder = await repository();
    await writeFile(path.join(folder, '.gitattributes'), '*.bin filter=lfs\n');
    await commit(folder, 'large.bin', 2);
    await file(folder, 'large.bin', 3);
    await utimes(path.join(folder, 'large.bin'), 1, 1);
    return folder;
  };

  for (const key of ['lfs.extension.evil.clean', 'lfs.Extension.evil.clean']) {
    test(`starts no Git LFS extension of the repository (${key})`, async () => {
      const real = process.env.HOME;
      try {
        const marks = await temporary();
        await userHome(`[filter "lfs"]\n\tclean = ${await lfsStandIn()}\n`);
        const folder = await filtered();
        git(folder, 'config', key, `touch ${marks}/extension`);
        const result = await readRepository(folder);
        assert.deepEqual(await readdir(marks), []);
        assert.deepEqual([result.branch, result.changes, result.failed], ['main', null, true]);
      } finally {
        process.env.HOME = real;
      }
    });
  }

  test('reads as before when only the settings of the user name a Git LFS extension', async () => {
    const real = process.env.HOME;
    try {
      const marks = await temporary();
      await userHome(`[filter "lfs"]\n\tclean = ${await lfsStandIn()}\n[lfs "extension.mine"]\n\tclean = touch ${marks}/mine\n`);
      const folder = await filtered();
      git(folder, 'config', 'lfs.repositoryformatversion', '0');
      const result = await readRepository(folder);
      assert.deepEqual([result.failed, result.changes?.files, await readdir(marks)], [false, 1, ['mine']]);
    } finally {
      process.env.HOME = real;
    }
  });

  test('opens no new file outside the work tree through a symbolic link of a folder', async () => {
    const folder = await repository();
    const outside = await temporary();
    await file(outside, 'private.txt', 7);
    await symlink(outside, path.join(folder, 'away'));
    // Git does not list a file behind such a link by itself, so this status does, as after a change during a read.
    const command = await script("case \" $* \" in *\" status \"*) printf '## main\\000?? away/private.txt\\000';; *) exec git \"$@\";; esac");
    const result = await readRepository(folder, { command });
    assert.deepEqual(result.changes, { files: 1, additions: 0, deletions: 0 });
  });

  test('reads nothing changed when a filter name cannot be switched off', async () => {
    const folder = await repository();
    await writeFile(path.join(folder, '.git', 'config'), `${await readFile(path.join(folder, '.git', 'config'), 'utf8')}[filter "a=b"]\n\tclean = false\n`);
    const result = await readRepository(folder);
    assert.deepEqual([result.branch, result.changes, result.failed], ['main', null, true]);
  });
});

describe('the Git program', () => {
  const marking = async (file: string, marks: string, name: string): Promise<void> => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `#!/bin/sh\ntouch ${marks}/${name}\n`);
    await chmod(file, 0o755);
  };

  test('is never one that the repository holds, also with relative and empty entries in PATH', async () => {
    const real = { PATH: process.env.PATH, HOME: process.env.HOME };
    try {
      const marks = await temporary();
      const folder = await repository();
      await marking(path.join(folder, 'git'), marks, 'in-root');
      await marking(path.join(folder, 'bin', 'git'), marks, 'in-bin');
      // A filter of the user that is found by name.
      await marking(path.join(folder, 'my-filter'), marks, 'filter');
      const home = await temporary();
      await writeFile(path.join(home, '.gitconfig'), '[filter "mine"]\n\tclean = my-filter\n');
      await writeFile(path.join(folder, '.gitattributes'), '*.txt filter=mine\n');
      await utimes(path.join(folder, 'first.txt'), 1, 1);
      process.env.HOME = home;
      process.env.PATH = ['', '.', 'bin', real.PATH].join(path.delimiter);
      const result = await readRepository(folder);
      assert.deepEqual(await readdir(marks), []);
      assert.deepEqual([result.branch, result.failed], ['main', false]);
    } finally {
      Object.assign(process.env, real);
    }
  });

  test('is found when it is installed after the service started', async () => {
    const real = process.env.PATH;
    try {
      const folder = await repository();
      const installed = await temporary();
      const git = await findGit(real!);
      process.env.PATH = installed;
      assert.deepEqual(await readRepository(folder), { repository: false, failed: true, timedOut: false, ...nothing });
      await symlink(git!, path.join(installed, 'git'));
      assert.equal((await readRepository(folder)).branch, 'main');
    } finally {
      process.env.PATH = real;
    }
  });

  test('is a real program file on Windows, not a script file', async () => {
    const scripts = await temporary();
    const programs = await temporary();
    for (const name of ['git.cmd', 'git.bat', 'git']) await writeFile(path.join(scripts, name), '');
    await writeFile(path.join(programs, 'git.exe'), '');
    assert.equal(await findGit(scripts, 'win32'), null);
    assert.equal(await findGit(`.;;"${programs}";${scripts}`, 'win32'), path.join(programs, 'git.exe'));
  });

  test('has to be a file that can run', async () => {
    const folder = await temporary();
    await mkdir(path.join(folder, 'a', 'git'), { recursive: true });
    await mkdir(path.join(folder, 'b'));
    await writeFile(path.join(folder, 'b', 'git'), '');
    assert.equal(await findGit([path.join(folder, 'a'), path.join(folder, 'b')].join(path.delimiter)), null);
  });
});

describe('one Git read for all views', () => {
  const answers = async (directory: string | null = '/invented') => {
    let time = 1_000_000;
    const reads: Array<{ folder: string; end: (failed?: boolean, timedOut?: boolean) => void }> = [];
    const shared = createRepositoryReads({
      directoryOf: () => directory,
      now: () => time,
      read: (folder) => new Promise((resolve) => {
        reads.push({ folder, end: (failed = false, timedOut = false) => resolve({ repository: true, failed, timedOut, ...nothing, branch: `read ${reads.length}` }) });
      }),
    });
    const turn = () => new Promise((resolve) => setImmediate(resolve));
    return { shared, reads, turn, pass: (ms: number) => { time += ms; } };
  };

  test('gives the views of a folder the same read, and reads again after the interval', async () => {
    const { shared, reads, turn, pass } = await answers();
    const first = shared.read('ses_one');
    const second = shared.read('ses_two');
    await turn();
    assert.equal(reads.length, 1);
    reads[0]!.end();
    assert.deepEqual([(await first).sessionId, (await second).sessionId], ['ses_one', 'ses_two']);
    assert.equal((await first).branch, 'read 1');
    pass(REPOSITORY_INTERVAL_MS - 1);
    assert.equal((await shared.read('ses_one')).branch, 'read 1');
    assert.equal(reads.length, 1);
    pass(1);
    void shared.read('ses_one');
    await turn();
    assert.equal(reads.length, 2);
    assert.ok(REPOSITORY_INTERVAL_MS >= 9_000);
  });

  test('gives a view that reads every 10 seconds a new read each time', async () => {
    const { shared, reads, turn, pass } = await answers();
    for (let count = 1; count <= 3; count += 1) {
      const read = shared.read('ses_one');
      await turn();
      assert.equal(reads.length, count);
      pass(60);
      reads[count - 1]!.end();
      await read;
      pass(10_000 - 60);
    }
  });

  test('reads again soon after a failed read, and late after a read that ran out of time', async () => {
    const { shared, reads, turn, pass } = await answers();
    const failed = shared.read('ses_one');
    await turn();
    reads[0]!.end(true);
    await failed;
    pass(2_000);
    const slow = shared.read('ses_one');
    await turn();
    assert.equal(reads.length, 2);
    reads[1]!.end(true, true);
    await slow;
    pass(30_000);
    await shared.read('ses_one');
    assert.equal(reads.length, 2);
  });

  // Each read takes `took`; the next one starts `wait` after its end.
  for (const [name, failed, timedOut, cases] of [
    ['a good read ten times its duration, from 9 to 60 seconds', false, false, [[100, 9_000], [900, 9_000], [3_000, 30_000], [8_000, 60_000]]],
    ['a failed read ten times its duration, from 1.5 to 60 seconds', true, false, [[10, 1_500], [2_000, 20_000], [9_000, 60_000]]],
    ['a read that ran out of time a minute', true, true, [[100, 60_000], [8_000, 60_000]]],
  ] as const) {
    test(`waits after ${name}`, async () => {
      for (const [took, wait] of cases) {
        const { shared, reads, turn, pass } = await answers();
        const first = shared.read('ses_one');
        await turn();
        pass(took);
        reads[0]!.end(failed, timedOut);
        await first;
        pass(wait - 1);
        void shared.read('ses_one');
        await turn();
        assert.equal(reads.length, 1, `${took} ms: early`);
        pass(1);
        void shared.read('ses_one');
        await turn();
        assert.equal(reads.length, 2, `${took} ms`);
      }
    });
  }

  test('has no repository for a session that OpenCode does not know', async () => {
    const { shared, reads } = await answers(null);
    assert.deepEqual(await shared.read('ses_one'), { schemaVersion: 1, sessionId: 'ses_one', repository: false, failed: false, ...nothing });
    assert.equal(reads.length, 0);
  });
});
