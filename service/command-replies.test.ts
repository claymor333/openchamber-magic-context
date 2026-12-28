// The service read of the /ctx-* replies, against a stand-in Magic Context. All data is invented.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, mock, test } from 'node:test';
import { createCommandReplies, MAX_REPLY_CHARS, READ_INTERVAL_MS, sessionDirectory } from './command-replies.js';
import { projectHash } from './magic-context-rpc.js';
import { action, dialog, fakeMagicContext, temporaryStorage, toast, type FakeMagicContext } from './reply-fixtures.js';

const DIRECTORY = '/invented/project';
const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

const setup = async ({ servers = 1, timeoutMs = 400 }: { servers?: number; timeoutMs?: number } = {}) => {
  const storage = await temporaryStorage();
  cleanups.push(storage.remove);
  const instances: FakeMagicContext[] = [];
  const add = async (options: { pid?: number; instanceId?: string } = {}) => {
    const instance = await fakeMagicContext(storage.storageDir, DIRECTORY, options);
    cleanups.push(() => instance.end());
    instances.push(instance);
    return instance;
  };
  for (let index = 0; index < servers; index += 1) await add();
  let time = Date.parse('2026-01-02T10:00:00.000Z');
  const replies = createCommandReplies({
    storageDir: storage.storageDir,
    directoryOf: (sessionId) => sessionId === 'ses_unknown' ? null : DIRECTORY,
    now: () => time,
    timeoutMs,
  });
  /** A read that is due: the interval has passed since the last one. */
  const read = async (sessionId = 'ses_one') => {
    time += READ_INTERVAL_MS;
    return replies.read(sessionId);
  };
  return { instances, add, replies, read, storageDir: storage.storageDir, advance: (ms: number) => { time += ms; } };
};

const texts = (result: { replies: Array<{ text: string }> }) => result.replies.map((reply) => reply.text);

describe('command reply read', () => {
  test('sends the session hello and then the hello without a session, and never an acknowledgement', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [dialog(1, 'Flush', 'No pending operations to flush.')];
    await read();
    assert.deepEqual(server!.state.messages.map((message) => [message.type, message.sessionId ?? null, message.protocol]), [['hello', 'ses_one', 2], ['hello', null, 2]]);
  });

  test('maps the replies of the six commands, newest first', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [
      action(1, 'show-status-dialog'),
      dialog(2, 'Flush', 'Flushed.'),
      dialog(3, 'Embed', 'Embedding is off.'),
      dialog(4, 'Wrapup', '## Magic Wrapup\n\nNothing to wrap up.'),
      dialog(5, 'Recomp', '## Magic Recomp — Complete\n\nRebuilt.'),
      dialog(6, 'Magic Context dream run', 'Ran: verify.'),
    ];
    const result = await read();
    assert.equal(result.channel, 'ready');
    assert.deepEqual(result.replies.map((reply) => [reply.command, reply.kind]), [
      ['dream', 'result'], ['recomp', 'result'], ['wrapup', 'result'], ['embed', 'result'], ['flush', 'result'],
    ]);
    assert.equal(result.replies.length, 5);
    server!.state.queue.push(action(7, 'show-status-dialog'));
    assert.deepEqual((await read()).replies[0], { id: (await read()).replies[0]!.id, command: 'status', kind: 'status', failed: false, text: '', truncated: false, seenAt: '2026-01-02T10:00:09.000Z' });
  });

  test('ignores unknown entries, wrong shapes, other notices, and other sessions', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [
      { id: 1, type: 'action', payload: { action: 'refresh-sidebar' }, sessionId: 'ses_one' },
      { id: 2, type: 'unknown', payload: { message: 'no' }, sessionId: 'ses_one' },
      { id: 3, type: 'toast', payload: { message: 7 }, sessionId: 'ses_one' },
      { id: 4, type: 'toast', payload: null, sessionId: 'ses_one' },
      { id: -5, type: 'toast', payload: { message: 'Flush started', variant: 'info' }, sessionId: 'ses_one' },
      // The free-tier notice of Magic Context names no session.
      { id: 6, type: 'action', payload: { action: 'show-result-dialog', title: 'Free models', message: 'no' } },
      // Notices of Magic Context that are not the reply of a command.
      toast(7, 'Some history is missing after the fork.', 'warning'),
      toast(8, 'Magic Context could not open its storage. (MC-S01)', 'error'),
      toast(9, '## Project memory warning\n\nSynthetic.', 'warning', 'ses_one', 'Project memory warning'),
      toast(10, '## Magic Recomp Upgrade\n\nSynthetic.', 'info', 'ses_one', 'Magic Recomp Upgrade'),
      dialog(11, 'Flush', 'of another session', 'ses_two'),
      { id: 12, type: 'action', payload: { action: 'show-result-dialog', title: 'Flush', message: 'of no session' } },
    ];
    assert.deepEqual((await read()).replies, []);
    assert.deepEqual(texts(await read('ses_two')), ['of another session']);
  });

  test('knows the toasts of the commands', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [
      toast(1, 'Usage: /ctx-embed (status), /ctx-embed start, or /ctx-embed pause', 'warning'),
      toast(2, 'messages_to_keep must be a positive integer', 'warning'),
      toast(3, 'Dream run failed: synthetic reason', 'error'),
      toast(4, 'Context cleanup is paused while the engine syncs. Retry in a moment. (MC-C05)', 'error'),
      toast(5, 'db unavailable', 'error'),
    ];
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind, reply.failed]), [
      [null, 'result', true], ['flush', 'result', true], ['dream', 'result', true], ['wrapup', 'usage', false], ['embed', 'usage', false],
    ]);
  });

  test('writes both hellos in one write, so that the second follows the first without a gap', async () => {
    const { instances: [server], read } = await setup();
    const writes: Buffer[] = [];
    const original = net.Socket.prototype.write;
    mock.method(net.Socket.prototype, 'write', function (this: net.Socket, ...args: unknown[]) {
      // The frames of the client: binary writes to the server, after the request that asks for the socket.
      if (this.remotePort === server!.port && Buffer.isBuffer(args[0])) writes.push(args[0]);
      return Reflect.apply(original, this, args) as boolean;
    });
    await read();
    mock.restoreAll();
    const texts = writes.filter((chunk) => chunk[0] === 0x81);
    assert.equal(texts.length, 1, `${texts.length} writes`);
    assert.deepEqual(server!.state.messages.map((message) => message.sessionId ?? null), ['ses_one', null]);
  });

  test('leaves no connection open after a read, a timeout, a refusal, or an exceeded limit', async () => {
    const cases: Array<[string, (server: FakeMagicContext) => void]> = [
      ['a read', (server) => { server.state.queue = [dialog(1, 'Flush', 'done')]; }],
      ['no answer to the upgrade', (server) => { server.state.silent = true; }],
      ['no answer to a hello or to the close', (server) => { server.state.stall = true; }],
      ['a refused token', (server) => { server.state.refuse = true; }],
      ['too many messages', (server) => { server.state.queue = Array.from({ length: 300 }, (_, index) => dialog(index + 1, 'Flush', 'x')); }],
      ['too many characters', (server) => { server.state.queue = Array.from({ length: 80 }, (_, index) => dialog(index + 1, 'Flush', 'x'.repeat(60_000))); }],
    ];
    for (const [name, arrange] of cases) {
      const { instances: [server], read } = await setup({ timeoutMs: 100 });
      arrange(server!);
      await read();
      // The server learns of the end a moment later.
      for (let turn = 0; turn < 100 && server!.open(); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(server!.open(), 0, name);
    }
  });

  test('reads a long message that arrives in parts, with its characters whole', async () => {
    const { instances: [server], read } = await setup();
    // 60,000 characters in 180,000 bytes: the length takes 8 bytes, and the parts cut inside characters.
    server!.state.queue = [dialog(1, 'Flush', 'あ'.repeat(60_000))];
    const [reply] = (await read()).replies;
    assert.equal(reply?.text, 'あ'.repeat(MAX_REPLY_CHARS));
    assert.equal(reply?.truncated, true);
  });

  test('keeps the replies of the 20 sessions that were asked for last', async () => {
    const { instances: [server], replies } = await setup();
    const ids = Array.from({ length: 21 }, (_, index) => `ses_${index}`);
    server!.state.queue = ids.map((id, index) => dialog(index + 1, 'Flush', `reply of ${id}`, id));
    const read = async (id: string) => texts(await replies.read(id));
    for (const id of ids.slice(0, 20)) assert.deepEqual(await read(id), [`reply of ${id}`]);
    server!.state.queue = [];
    // Asked for again, the first session is now the last one, and the second the one asked longest ago.
    assert.deepEqual(await read('ses_0'), ['reply of ses_0']);
    await read('ses_20');
    assert.deepEqual(await read('ses_0'), ['reply of ses_0']);
    assert.deepEqual(await read('ses_1'), []);
  });

  test('takes the progress notice of a wrapup, which has the general title', async () => {
    const { instances: [server], read } = await setup();
    const text = 'Magic Wrapup started — compacting about 3 chunks of history. This can take a few minutes; the result posts here when done.';
    server!.state.queue = [toast(1, text, 'info', 'ses_one', 'Magic Context')];
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind, reply.text]), [['wrapup', 'notice', text]]);
  });

  test('marks the refusals of /ctx-dream and /ctx-wrapup as failed', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [
      toast(1, 'Dreaming is not configured for this project.', 'warning'),
      toast(2, 'Unknown task "nonsense". Valid tasks: map-memories, verify.', 'warning'),
      toast(3, 'Dreaming is unavailable: context storage is not durable.', 'error'),
      toast(4, 'The owning instance could not accept history recovery. Reopen this session, then run /ctx-recomp.', 'error'),
      toast(5, 'History recovery needs the instance for /invented/project. Reopen this session, then run /ctx-recomp.', 'error'),
    ];
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind, reply.failed]), [
      ['wrapup', 'result', true], ['wrapup', 'result', true], ['dream', 'result', true], ['dream', 'result', true], ['dream', 'result', true],
    ]);
  });

  test('shows a result of the session under an unknown title with no command, and no unknown toast', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [
      dialog(1, 'A title of a later version', 'The result text.'),
      toast(2, 'A notice of a later version.', 'error'),
      toast(3, 'Another notice.', 'info', 'ses_one', 'A title of a later version'),
    ];
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind, reply.text]), [[null, 'result', 'The result text.']]);
  });

  test('puts a result in the place of the started notice of its command', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [toast(1, 'Wrapup started; the summary appears when it finishes'), toast(2, 'Dream run started; the summary appears when it finishes')];
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind]), [['dream', 'notice'], ['wrapup', 'notice']]);
    server!.state.queue.push(dialog(3, 'Wrapup', 'Wrapped up 2 messages.'));
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind]), [['wrapup', 'result'], ['dream', 'notice']]);
    // A second run shows its own notice above the old result.
    server!.state.queue.push(toast(4, 'Wrapup started; the summary appears when it finishes'));
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind]), [['wrapup', 'notice'], ['wrapup', 'result'], ['dream', 'notice']]);
  });

  test('puts a quick dream summary in the place of the started notice that came after it', async () => {
    const { instances: [server], read } = await setup();
    const started = 'Dream run started; the summary appears when it finishes';
    // A run with nothing to do ends before Magic Context says that it started.
    server!.state.queue = [dialog(1, 'Magic Context dream run', 'Skipped (no work).'), toast(2, started)];
    assert.deepEqual((await read()).replies.map((reply) => reply.kind), ['result']);
    // A notice that a later read brings is a new run.
    server!.state.queue.push(toast(3, started));
    assert.deepEqual((await read()).replies.map((reply) => reply.kind), ['notice', 'result']);
  });

  test('keeps only the newest rebuild notice, and one copy of a result that came twice', async () => {
    const { instances: [server], read } = await setup();
    const done = '## Magic Recomp — Complete\n\nRebuilt 3 sections.';
    server!.state.queue = [
      toast(1, '## Magic Recomp\n\nHistorian pass 1 started.', 'info', 'ses_one', 'Magic Recomp'),
      toast(2, '## Magic Recomp\n\nHistorian pass 2 started.', 'info', 'ses_one', 'Magic Recomp'),
    ];
    assert.deepEqual(texts(await read()), ['## Magic Recomp\n\nHistorian pass 2 started.']);
    server!.state.queue.push(toast(3, done, 'success', 'ses_one', 'Magic Recomp — Complete'), dialog(4, 'Recomp', done));
    assert.deepEqual(texts(await read()), [done]);
  });

  test('says that a rebuild that waits for confirmation did not start', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [action(1, 'show-recomp-dialog')];
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind]), [['recomp', 'confirm']]);
  });

  test('hides a confirmation when the session has a newer /ctx-recomp entry', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [action(1, 'show-recomp-dialog')];
    assert.equal((await read()).replies.length, 1);
    server!.state.queue.push(dialog(2, 'Recomp', 'Rebuilt 3 sections.'));
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind]), [['recomp', 'result']]);
    // A newer confirmation request shows again, above the older result.
    server!.state.queue.push(action(3, 'show-recomp-dialog'));
    assert.deepEqual((await read()).replies.map((reply) => [reply.command, reply.kind]), [['recomp', 'confirm'], ['recomp', 'result']]);
  });

  test('hides credentials before it cuts a long reply', async () => {
    const { instances: [server], read } = await setup();
    const secret = 'Zq9fK2mXv7Lp4TrB8nWc3HsD6yGj1aQe';
    // The secret lies across the place of the cut.
    const message = `${'word '.repeat((MAX_REPLY_CHARS - 20) / 5)}api_key=${secret} ${'word '.repeat(100)}`;
    server!.state.queue = [dialog(1, 'Flush', message)];
    const [reply] = (await read()).replies;
    assert.equal(reply!.truncated, true);
    assert.ok(reply!.text.length <= MAX_REPLY_CHARS);
    assert.equal(reply!.text.includes(secret.slice(0, 6)), false);
    assert.match(reply!.text, /REDACTED/);
  });

  test('limits the entries and the bytes of a read', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [dialog(1, 'Flush', 'kept'), dialog(2, 'Embed', 'x'.repeat(70_000))];
    // A frame above the frame limit is left out; the others are read.
    assert.deepEqual(texts(await read()), ['kept']);
    server!.state.queue = Array.from({ length: 80 }, (_, index) => dialog(index + 10, 'Flush', 'y'.repeat(60_000)));
    const tooLarge = await read();
    assert.equal(tooLarge.channel, 'error');
    assert.deepEqual(texts(tooLarge), ['kept']);
    server!.state.queue = Array.from({ length: 400 }, (_, index) => dialog(index + 100, 'Flush', 'z'));
    assert.equal((await read()).channel, 'error');
  });

  test('keeps at most twenty replies of a session', async () => {
    const { instances: [server], read } = await setup();
    for (let id = 1; id <= 30; id += 1) {
      server!.state.queue = [dialog(id, 'Flush', `reply ${id}`)];
      await read();
    }
    assert.deepEqual(texts(await read()), ['reply 30', 'reply 29', 'reply 28', 'reply 27', 'reply 26']);
  });

  test('gives up after the time limit, and does not start a second read meanwhile', async () => {
    const { instances: [server], replies, advance } = await setup({ timeoutMs: 300 });
    server!.state.stall = true;
    const first = replies.read('ses_one');
    advance(READ_INTERVAL_MS * 3);
    const second = replies.read('ses_one');
    const [one, two] = await Promise.all([first, second]);
    assert.equal(one.channel, 'error');
    assert.deepEqual(two, one);
    assert.equal(server!.state.connections, 1);
  });

  test('makes one read for two windows in an interval', async () => {
    const { instances: [server], replies, advance } = await setup();
    server!.state.queue = [dialog(1, 'Flush', 'once')];
    const first = await replies.read('ses_one');
    advance(2_000);
    assert.deepEqual(await replies.read('ses_one'), first);
    assert.equal(server!.state.connections, 1);
    advance(READ_INTERVAL_MS);
    await replies.read('ses_one');
    assert.equal(server!.state.connections, 2);
  });

  test('refuses a wrong token and an instance that is not the one of the port file', async () => {
    const { instances: [server], read } = await setup();
    server!.state.queue = [dialog(1, 'Flush', 'secret reply')];
    server!.state.refuse = true;
    assert.deepEqual(await read(), { schemaVersion: 1, sessionId: 'ses_one', channel: 'error', replies: [] });
    server!.state.refuse = false;
    server!.state.ackInstance = 'ffffffffffffffff';
    assert.deepEqual((await read()).replies, []);
  });

  test('reports no channel without a running instance, also when an ended one left its port file', async () => {
    const none = await setup({ servers: 0 });
    assert.deepEqual(await none.read(), { schemaVersion: 1, sessionId: 'ses_one', channel: 'none', replies: [] });
    const ended = await setup();
    await ended.instances[0]!.end();
    assert.equal((await ended.read()).channel, 'none');
    assert.equal((await ended.read('ses_unknown')).channel, 'none');
  });

  test('reports a lookup that fails, not a missing channel, and keeps the replies', async () => {
    const storage = await temporaryStorage();
    cleanups.push(storage.remove);
    const server = await fakeMagicContext(storage.storageDir, DIRECTORY);
    cleanups.push(() => server.end());
    server.state.queue = [dialog(1, 'Flush', 'kept')];
    let time = 0;
    let lookup: () => string = () => DIRECTORY;
    const replies = createCommandReplies({ storageDir: storage.storageDir, directoryOf: () => lookup(), now: () => time });
    const read = () => { time += READ_INTERVAL_MS; return replies.read('ses_one'); };
    assert.equal((await read()).channel, 'ready');
    // The session record cannot be read, as with a busy OpenCode database.
    lookup = () => { throw new Error('database is locked'); };
    const lost = await read();
    assert.equal(lost.channel, 'unchecked');
    assert.deepEqual(texts(lost), ['kept']);
  });

  test('reports a lookup that fails for a discovery folder that cannot be read, a port file that names no server, and a server without an answer', async () => {
    const unreadable = await setup();
    const folder = path.dirname(unreadable.instances[0]!.file);
    await fs.chmod(folder, 0);
    cleanups.push(() => fs.chmod(folder, 0o700));
    assert.equal((await unreadable.read()).channel, 'unchecked');

    const garbled = await setup({ servers: 0 });
    const rpc = path.join(garbled.storageDir, 'rpc', projectHash(DIRECTORY));
    await fs.mkdir(rpc, { recursive: true });
    await fs.writeFile(path.join(rpc, 'port-1-0000.json'), 'not a port file');
    assert.equal((await garbled.read()).channel, 'unchecked');

    const stuck = await setup();
    stuck.instances[0]!.state.mute = true;
    assert.equal((await stuck.read()).channel, 'unchecked');
  });

  test('takes a session folder from OpenCode, and fails for a database that cannot be read', async () => {
    const storage = await temporaryStorage();
    cleanups.push(storage.remove);
    await fs.mkdir(storage.root, { recursive: true });
    const file = path.join(storage.root, 'opencode.db');
    const writer = new DatabaseSync(file);
    cleanups.push(async () => writer.close());
    writer.exec("CREATE TABLE session_v2 (id TEXT, directory TEXT); INSERT INTO session_v2 VALUES ('ses_one', '/invented/project'), ('ses_bad', 'not/absolute')");
    assert.equal(await sessionDirectory(file, 'ses_one'), DIRECTORY);
    assert.equal(await sessionDirectory(file, 'ses_unknown'), null);
    await assert.rejects(sessionDirectory(file, 'ses_bad'));
    await assert.rejects(sessionDirectory(path.join(storage.root, 'missing.db'), 'ses_one'));
    const other = new DatabaseSync(path.join(storage.root, 'other.db'));
    other.exec('CREATE TABLE unrelated (id TEXT)');
    other.close();
    await assert.rejects(sessionDirectory(path.join(storage.root, 'other.db'), 'ses_one'));
    writer.exec('BEGIN EXCLUSIVE');
    await assert.rejects(sessionDirectory(file, 'ses_one'));
    writer.exec('ROLLBACK');
  });

  test('reads every running process once, and shows no reply twice', async () => {
    const { instances: [first], add, read } = await setup();
    // A second instance of the same process has the same queue.
    const same = await add();
    first!.state.queue = [dialog(1, 'Flush', 'of the server')];
    same.state.queue = first!.state.queue;
    assert.deepEqual(texts(await read()), ['of the server']);
    assert.equal(first!.state.connections + same.state.connections, 1);
    // Another process, such as a terminal app with its own server.
    const other = await add({ pid: 5_151 });
    other.state.queue = [dialog(1, 'Embed', 'of the terminal')];
    assert.deepEqual(texts(await read()), ['of the terminal', 'of the server']);
  });

  test('keeps the replies when a read fails and when OpenCode restarts', async () => {
    const { instances: [server], add, read } = await setup();
    server!.state.queue = [dialog(1, 'Flush', 'before the restart')];
    await read();
    await server!.end();
    const lost = await read();
    assert.equal(lost.channel, 'none');
    assert.deepEqual(texts(lost), ['before the restart']);
    // The new process starts its numbers at 1 again.
    const restarted = await add({ pid: 6_262 });
    restarted.state.queue = [dialog(1, 'Flush', 'after the restart')];
    assert.deepEqual(texts(await read()), ['after the restart', 'before the restart']);
  });
});
