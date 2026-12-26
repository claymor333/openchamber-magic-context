import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { removeRoots, temporaryRoot } from './dashboard-fixtures.js';
import { readLogs } from './dashboard-logs.js';
import { logsSchema, parseDto } from '../dashboard-shared.js';

afterEach(async () => { await removeRoots(); });

const SECRET = 'Zq9fK2mXv7Lp4TrB8nWc3HsD6yGj1aQe';
const at = (second: number) => `2026-12-25T10:00:${String(second % 60).padStart(2, '0')}.000Z`;
const line = (second: number, message: string) => `[${at(second)}] [magic-context][ses_abc] ${message}\n`;

const logFile = async (content: string) => {
  const file = path.join(await temporaryRoot(), 'magic-context.log');
  await fs.writeFile(file, content);
  return { file, paths: { magicContextLog: file } };
};

describe('log view', () => {
  test('keeps whole entries, with credentials removed', async () => {
    const { paths } = await logFile(
      'a line before the first header\n'
      + line(1, 'transform started messages=42 cache.read=43700 cache.write=201800')
      + line(2, 'historian response: <b>bold</b>')
      + '  second line\nAuthorization: Bearer ' + SECRET + '\n-----BEGIN PRIVATE KEY-----\nMIIBfake\n-----END PRIVATE KEY-----\n'
      + `2026-12-25T10:00:03.000Z WARN magic-context session=opencode:ses_def dreamer task overdue api_key=${SECRET}\n`
      + `[${at(4)}] [magic-context] webhook https://example.invalid/v1?sig=${SECRET}\n`
      + line(5, 'half written').trimEnd(),
    );
    const logs = await readLogs(paths, null);
    parseDto(logsSchema, JSON.stringify(logs));
    assert.equal(logs.state, 'ready');
    assert.equal(logs.reset, true);
    const text = JSON.stringify(logs);
    assert.equal(text.includes(SECRET), false);
    assert.equal(text.includes('MIIBfake'), false);
    assert.equal(text.includes('half written'), false);
    assert.deepEqual(logs.entries.map((entry) => [entry.session, entry.component, entry.level]), [
      [null, 'general', null], ['ses_abc', 'transform', null], ['ses_abc', 'historian', null], ['ses_def', 'dreamer', 'warn'], [null, 'general', null],
    ]);
    assert.equal(logs.entries[1]!.text, 'transform started messages=42 cache.read=43700 cache.write=201800');
    assert.equal(logs.entries[1]!.at, at(1));
    assert.match(logs.entries[2]!.text, /^historian response: <b>bold<\/b>\n {2}second line\nAuthorization: /);
  });

  test('reads on from the last entry, which may still grow', async () => {
    const { paths, file } = await logFile(line(1, 'first') + line(2, 'second'));
    const first = await readLogs(paths, null);
    await fs.appendFile(file, '  more of the second\n' + line(3, 'third'));
    const next = await readLogs(paths, first.cursor);
    assert.equal(next.reset, false);
    assert.deepEqual(next.entries.map((entry) => entry.text), ['second\n  more of the second', 'third']);
    assert.equal(next.entries[0]!.id, first.entries[1]!.id);
    const idle = await readLogs(paths, next.cursor);
    assert.deepEqual([idle.reset, idle.entries.map((entry) => entry.text)], [false, ['third']]);
  });

  test('starts over after a truncation, a replaced file, or too much new text', async () => {
    const { paths, file } = await logFile(line(1, 'old'.repeat(20)) + line(2, 'older'));
    const first = await readLogs(paths, null);
    await fs.writeFile(file, line(3, 'new'));
    const truncated = await readLogs(paths, first.cursor);
    assert.deepEqual([truncated.reset, truncated.entries.map((entry) => entry.text)], [true, ['new']]);

    const replacement = `${file}.next`;
    await fs.writeFile(replacement, line(4, 'replaced') + line(5, 'x'.repeat(200)));
    await fs.rename(replacement, file);
    const rotated = await readLogs(paths, truncated.cursor);
    assert.deepEqual([rotated.reset, rotated.entries.length], [true, 2]);

    await fs.appendFile(file, Array.from({ length: 6_000 }, (_, index) => line(index, `burst ${index} ${'y'.repeat(80)}`)).join(''));
    const flooded = await readLogs(paths, rotated.cursor);
    assert.deepEqual([flooded.reset, flooded.skipped, flooded.entries.length], [true, true, 200]);
    assert.match(flooded.entries.at(-1)!.text, /^burst 5999 /);
  });

  test('drops the cut entry at the start of a large file and cuts an oversized one after redaction', async () => {
    const { paths } = await logFile(
      line(1, 'early') + '-----BEGIN PRIVATE KEY-----\n' + 'MIIBfake\n'.repeat(70_000) + '-----END PRIVATE KEY-----\n'
      + line(2, 'kept') + line(3, `${'word '.repeat(13_100)}api_key=${SECRET} ${'tail '.repeat(200)}`),
    );
    const logs = await readLogs(paths, null);
    assert.equal(JSON.stringify(logs).includes('MIIBfake'), false);
    assert.equal(JSON.stringify(logs).includes(SECRET.slice(0, 8)), false);
    assert.deepEqual(logs.entries.map((entry) => [entry.text.slice(0, 4), entry.truncated]), [['kept', false], ['word', true]]);
    assert.equal(logs.entries[1]!.text.length, 65_536);
  });

  test('does not show the rest of an entry that was too large to read again', async () => {
    const { paths, file } = await logFile(line(1, 'small') + line(2, 'long '.repeat(14_000)));
    const first = await readLogs(paths, null);
    await fs.appendFile(file, 'MIIBfake\n-----END PRIVATE KEY-----\n' + line(3, 'after'));
    const next = await readLogs(paths, first.cursor);
    assert.deepEqual([next.reset, next.entries.map((entry) => entry.text)], [false, ['after']]);
  });

  test('uses the newest default log and reports a missing one', async () => {
    const root = await temporaryRoot();
    const primary = path.join(root, 'one.log');
    const fallback = path.join(root, 'two.log');
    const paths = { magicContextLog: primary, magicContextLogFallbacks: [fallback] };
    assert.equal((await readLogs(paths, null)).state, 'missing');
    await fs.writeFile(fallback, line(1, 'from the fallback'));
    const logs = await readLogs(paths, null);
    assert.deepEqual([logs.state, logs.path, logs.entries.length], ['ready', fallback, 1]);
  });

  // Root can read everything, so the permission cases need an ordinary account.
  test('passes over a default log that it may not read, and reports an error when no other exists', { skip: process.getuid?.() === 0 }, async () => {
    const root = await temporaryRoot();
    const locked = path.join(root, 'locked');
    const hidden = path.join(locked, 'one.log');
    const closed = path.join(root, 'two.log');
    const open = path.join(root, 'three.log');
    await fs.mkdir(locked);
    await fs.writeFile(hidden, line(1, 'in a locked folder'));
    await fs.writeFile(closed, line(1, 'a locked file'));
    await fs.writeFile(open, line(1, 'readable'));
    await fs.utimes(open, new Date(1_000), new Date(1_000));
    await fs.chmod(locked, 0o000);
    await fs.chmod(closed, 0o000);
    try {
      for (const unreadable of [hidden, closed]) {
        const logs = await readLogs({ magicContextLog: unreadable, magicContextLogFallbacks: [open] }, null);
        assert.deepEqual([logs.state, logs.path], ['ready', open], unreadable);
        // Nothing else to read: an error, not an empty or missing log.
        const none = await readLogs({ magicContextLog: unreadable, magicContextLogFallbacks: [path.join(root, 'none.log')] }, null);
        assert.equal(none.state, 'error', unreadable);
        assert.equal((await readLogs({ magicContextLog: unreadable }, null)).state, 'error', `${unreadable} alone`);
      }
    } finally {
      await fs.chmod(locked, 0o700);
      await fs.chmod(closed, 0o600);
    }
  });
});

const UUID = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
// Made up, with the form of a GitHub token.
const KEY = `ghp_${'Ab1'.repeat(12)}`;
const shown = async (content: string) => {
  const logs = await readLogs((await logFile(content)).paths, null);
  parseDto(logsSchema, JSON.stringify(logs));
  return { entries: logs.entries.map((entry) => [entry.session, entry.text]), json: JSON.stringify(logs) };
};

describe('the session of a log entry', () => {
  test('is every ID that dashboard v0.21.7 keeps, not only one of OpenCode', async () => {
    const legacy = (session: string, message: string) => `[${at(1)}] [magic-context][${session}] ${message}\n`;
    const old = (session: string, message: string) => `${at(2)} INFO magic-context session=${session} ${message}\n`;
    const { entries, json } = await shown(
      legacy(UUID, 'from Pi') + legacy('global', 'global entry') + legacy('', 'empty value')
      + legacy('odd id<b>', 'unusual') + legacy('x'.repeat(129), 'too long') + legacy(KEY, 'looks like a credential')
      + old(`pi:${UUID}`, 'from Pi') + old('global', 'global entry') + old('', 'empty value')
      + old('pi:odd<id', 'unusual') + old(`pi:${KEY}`, 'looks like a credential'),
    );
    assert.deepEqual(entries, [
      [UUID, 'from Pi'],
      [null, 'global entry'],
      [null, 'empty value'],
      // What is not an ID stays in the message, so that nothing is lost.
      [null, '[odd id<b>] unusual'],
      [null, `[${'x'.repeat(129)}] too long`],
      [null, 'looks like a credential'],
      [UUID, 'from Pi'],
      [null, 'global entry'],
      [null, 'empty value'],
      [null, 'session=pi:odd<id unusual'],
      [null, 'looks like a credential'],
    ]);
    assert.equal(json.includes(KEY), false);
  });
});

describe('the line form of the Magic Context logger', () => {
  test('gives the session, the message, and the component of dashboard v0.21.7', async () => {
    const logger = (part: string, rest: string) => `${at(1)} INFO  magic-context.${part}: ${rest}\n`;
    const logs = await readLogs((await logFile(
      logger('historian', '[session=opencode2:ses_abc run=7] publish done cache.read=1')
      + `${at(1)} WARN  magic-context.transform: [session=pi:${UUID}] note nudge skipped\n  a second line\n`
      + logger('dreamer', '[dreamer] tick fired')
      + logger('rust', `[note="a ] \\"b" session=omp:${UUID}] after a quoted bracket`)
      + logger('storage', 'no bracket')
      + logger('x', '[session=global] global entry')
      + logger('x', '[session=pi:odd<id] unusual')
      + logger('x', `[session=pi:${KEY}] looks like a credential`)
      + logger('x', '[session=pi:ses_abc not closed')
      + `${at(9)} INFO magic-context session=opencode:ses_def tag=rust tag=drop dropped 3 status=ok\n`
      + `${at(10)} INFO magic-context tag=rust no session, tag=kept inside\n`,
    )).paths, null);
    assert.deepEqual(logs.entries.map((entry) => [entry.session, entry.component, entry.level, entry.text]), [
      // The name of the logger does not decide the component: only the message does.
      ['ses_abc', 'general', 'info', 'publish done cache.read=1'],
      [UUID, 'note-nudge', 'warn', 'note nudge skipped\n  a second line'],
      // Not a list of fields, so it is part of the message.
      [null, 'dreamer', 'info', '[dreamer] tick fired'],
      [UUID, 'general', 'info', 'after a quoted bracket'],
      [null, 'general', 'info', 'no bracket'],
      [null, 'general', 'info', 'global entry'],
      [null, 'general', 'info', '[session=pi:odd<id] unusual'],
      [null, 'general', 'info', 'looks like a credential'],
      [null, 'general', 'info', '[session=pi:ses_abc not closed'],
      ['ses_def', 'general', 'info', 'dropped 3 status=ok'],
      [null, 'general', 'info', 'no session, tag=kept inside'],
    ]);
    assert.equal(JSON.stringify(logs).includes(KEY), false);
  });

  test('reads a long line of fields in linear time', async () => {
    const fields = 'a="b" '.repeat(40_000);
    const tags = 'tag=a '.repeat(40_000);
    const { paths } = await logFile(
      `${at(1)} INFO  magic-context.x: [${fields}session=pi:${UUID}] done\n`
      + `${at(2)} INFO magic-context ${tags}done\n`,
    );
    const started = performance.now();
    const logs = await readLogs(paths, null);
    assert.ok(performance.now() - started < 3_000);
    assert.deepEqual(logs.entries.map((entry) => entry.text), ['done', 'done']);
  });
});

describe('the component of a log entry', () => {
  const components = async (content: string) => (await readLogs((await logFile(content)).paths, null)).entries.map((entry) => entry.component);

  // Dashboard v0.21.7 reads the `key=value` fields at the end of a line apart, before it looks for a name.
  test('does not come from the fields at the end of the message', async () => {
    assert.deepEqual(await components(
      line(1, 'v2 fork inheritance: seeded from ses_a through the fork boundary; paired rows=3 compartments=4')
      + line(2, 'pending ops held — reason=no originating cache-bust opportunity; scheduler=defer, historianRunning=false')
      + line(3, 'held detail="a historian run with a \\"quoted\\" word" ')
      + line(4, 'historian=ran')
      + line(5, 'status historian="not closed')
      + line(6, 'compartment=2 then words')
      + `${at(7)} INFO  magic-context.storage: historian=ran nudge=1\n`
      + `${at(8)} INFO  magic-context session=opencode:ses_a historianRunning=false\n`
      + `${at(9)} INFO  magic-context.storage: held [a] dreamer=1\n  compartments=3\n`,
    ), ['general', 'general', 'general', 'historian', 'historian', 'historian', 'general', 'historian', 'general']);
  });

  test('keeps the fields in the text of the entry', async () => {
    const logs = await readLogs((await logFile(line(1, 'seeded; paired rows=3 compartments=4'))).paths, null);
    assert.equal(logs.entries[0]!.text, 'seeded; paired rows=3 compartments=4');
  });

  test('is found fast behind very many fields', async () => {
    const { paths } = await logFile(line(1, `words ${'a=b '.repeat(120_000)}`) + line(2, `words "${'\\'.repeat(400_000)}`));
    const started = performance.now();
    assert.deepEqual(await components(line(1, `words ${'a=b '.repeat(20_000)}`)), ['general']);
    await readLogs(paths, null);
    assert.ok(performance.now() - started < 1000, `${performance.now() - started} ms`);
  });
});

describe('an entry with very many empty lines', () => {
  // The line ends of an entry are removed from its end only, in one pass.
  test('is read in less than 100 ms', async () => {
    const { paths } = await logFile(`${line(1, 'first')}${'\n'.repeat(512 * 1024 - 200)}last\n\n\n`);
    // The CPU time of this process, not the clock: the test files run at the same time, and the clock
    // also counts the waiting for a processor. The fastest of three reads.
    let logs = await readLogs(paths, null);
    let elapsed = Infinity;
    for (let turn = 0; turn < 3 && elapsed >= 100; turn += 1) {
      const before = process.cpuUsage();
      logs = await readLogs(paths, null);
      const { user, system } = process.cpuUsage(before);
      elapsed = Math.min(elapsed, (user + system) / 1000);
    }
    assert.equal(logs.entries.length, 1);
    assert.ok(logs.entries[0]!.text.startsWith('first\n\n'));
    assert.equal(logs.entries[0]!.truncated, true);
    assert.ok(elapsed < 100, `${elapsed} ms of CPU time`);
  });
});

describe('a run of empty lines inside an entry', () => {
  test('keeps one line end for each line, with either line end', async () => {
    const { paths } = await logFile(`${line(1, 'first')}\n\r\n\nmiddle\r\n\r\n${line(2, 'second')}\n\n`);
    const logs = await readLogs(paths, null);
    assert.deepEqual(logs.entries.map((entry) => entry.text), ['first\n\n\n\nmiddle', 'second']);
  });
});
