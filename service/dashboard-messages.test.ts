import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { sessionMessagesSchema } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { insert, removeRoots, temporaryRoot, watchStatements } from './dashboard-fixtures.js';
import { messageRoutes, readSessionMessages } from './dashboard-messages.js';

afterEach(removeRoots);

const SECRET = 'Zq9fK2mXv7';
const T = 1_790_000_000_000;

const CONTEXT = `CREATE TABLE compartments (id INTEGER PRIMARY KEY, session_id TEXT, sequence INTEGER, start_message_id TEXT, end_message_id TEXT);`;
const V2 = `
  CREATE TABLE session_v2 (id TEXT PRIMARY KEY);
  CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);
`;
const V1 = `
  CREATE TABLE session (id TEXT PRIMARY KEY);
  CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
  CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, data TEXT);
`;

const stores = async (schema: string, fill: (openCode: DatabaseSync, context: DatabaseSync) => void) => {
  const root = await temporaryRoot();
  const paths = { magicContextDatabase: path.join(root, 'context.db'), openCodeDatabase: path.join(root, 'opencode.db') };
  const context = new DatabaseSync(paths.magicContextDatabase);
  const openCode = new DatabaseSync(paths.openCodeDatabase);
  context.exec(CONTEXT);
  openCode.exec(schema);
  fill(openCode, context);
  context.close();
  openCode.close();
  return paths;
};

let sequence = 0;
const add = (openCode: DatabaseSync, session: string, type: string, data: object, id = `msg_${session}_${sequence + 1}`) => {
  sequence += 1;
  insert(openCode, 'session_message', { id, session_id: session, type, seq: sequence, time_created: T + sequence, data: JSON.stringify(data) });
  return id;
};
const answerOf = (text: string) => ({ content: [{ type: 'text', text }] });
const v2 = (fill: (openCode: DatabaseSync, context: DatabaseSync) => void) => stores(V2, (openCode, context) => {
  sequence = 0;
  openCode.exec("INSERT INTO session_v2 VALUES ('ses_a'), ('ses_b')");
  fill(openCode, context);
});
const texts = (result: { messages: { text: string }[] | null }) => result.messages?.map((entry) => entry.text);

describe('dashboard session messages', () => {
  test('returns only the messages of the requested session', async () => {
    const paths = await v2((openCode) => {
      add(openCode, 'ses_a', 'user', { text: 'mine' }, 'msg_1');
      add(openCode, 'ses_b', 'user', { text: 'theirs' }, 'msg_2');
      add(openCode, 'ses_a', 'assistant', answerOf('reply'), 'msg_3');
    });
    const result = await readSessionMessages(paths, 'ses_a');
    assert.ok(parseDto(sessionMessagesSchema, JSON.stringify(result)));
    assert.deepEqual([result.state, texts(result), result.older], ['ready', ['mine', 'reply'], null]);
    assert.equal(JSON.stringify(result).includes('theirs'), false);
    // A cursor from another session gives nothing.
    assert.deepEqual(texts(await readSessionMessages(paths, 'ses_a', 'msg_2')), []);
    assert.deepEqual(texts(await readSessionMessages(paths, 'ses_none')), []);
  });

  test('reads OpenCode 2 messages in order, with the roles and row types of the dashboard', async () => {
    const paths = await v2((openCode) => {
      add(openCode, 'ses_a', 'user', { text: 'ask' });
      for (const type of ['idle', 'agent-switched', 'model-switched', 'location-switched']) add(openCode, 'ses_a', type, { text: 'skip' });
      add(openCode, 'ses_a', 'system', { text: 'injected rules' });
      add(openCode, 'ses_a', 'assistant', { content: [{ type: 'reasoning', text: 'think' }, { type: 'tool', name: 'x' }, { type: 'text', text: 'done\n\n now\u0007' }] });
      add(openCode, 'ses_a', 'assistant', { content: [{ type: 'tool', name: 'read', state: { input: 'hidden input' } }] });
      add(openCode, 'ses_a', 'user', { content: 'typed content' });
      add(openCode, 'ses_a', 'user', { parts: [{ text: 'in' }, { text: 'parts' }] });
    });
    const result = await readSessionMessages(paths, 'ses_a');
    assert.deepEqual(result.messages.map((entry: any) => [entry.role, entry.text]), [
      ['user', 'ask'], ['user', ''], ['assistant', 'think done now'], ['user', 'typed content'], ['user', 'in parts'],
    ]);
    assert.equal(result.messages[0].time, new Date(T + 1).toISOString());
  });

  test('reads OpenCode 1 messages from their text parts', async () => {
    const paths = await stores(V1, (openCode) => {
      openCode.exec("INSERT INTO session VALUES ('ses_a')");
      const message = (id: string, session: string, time: number, data: object, parts: object[]) => {
        insert(openCode, 'message', { id, session_id: session, time_created: time, data: JSON.stringify(data) });
        parts.forEach((part, index) => insert(openCode, 'part', { id: `${id}_${index}`, message_id: id, session_id: session, data: JSON.stringify(part) }));
      };
      message('msg_1', 'ses_a', T, { role: 'user' }, [{ type: 'text', text: 'one' }, { type: 'tool', text: 'skip' }, { type: 'text', text: 'two' }]);
      message('msg_2', 'ses_a', T + 1, { role: 'assistant' }, []);
      message('msg_3', 'ses_a', T + 1, { role: 'system', content: 'from data' }, []);
      message('msg_4', 'ses_b', T, { role: 'user' }, [{ type: 'text', text: 'theirs' }]);
    });
    const result = await readSessionMessages(paths, 'ses_a');
    assert.deepEqual(result.messages.map((entry: any) => [entry.role, entry.text]), [['user', 'one two'], ['system', 'from data']]);
  });

  test('pages OpenCode 1 messages with equal times without a gap or a repeat', async () => {
    const paths = await stores(V1, (openCode) => {
      openCode.exec("INSERT INTO session VALUES ('ses_a')");
      for (let n = 100; n < 230; n += 1) {
        // Three groups of equal times, each longer than a page is apart.
        insert(openCode, 'message', { id: `msg_${n}`, session_id: 'ses_a', time_created: T + Math.floor(n / 60), data: JSON.stringify({ role: 'user' }) });
        insert(openCode, 'part', { id: `prt_${n}`, message_id: `msg_${n}`, session_id: 'ses_a', data: JSON.stringify({ type: 'text', text: `m${n}` }) });
      }
    });
    const seen: string[] = [];
    let before: string | undefined;
    do {
      const page = await readSessionMessages(paths, 'ses_a', before);
      seen.unshift(...page.messages!.map((entry) => entry.id));
      before = page.older ?? undefined;
    } while (before);
    assert.deepEqual(seen, Array.from({ length: 130 }, (_, index) => `msg_${index + 100}`));
  });

  test('reads a session that is in both stores from OpenCode 2', async () => {
    const paths = await stores(V1 + V2, (openCode) => {
      sequence = 0;
      openCode.exec("INSERT INTO session VALUES ('ses_a'); INSERT INTO session_v2 VALUES ('ses_a')");
      insert(openCode, 'message', { id: 'msg_old', session_id: 'ses_a', time_created: T, data: JSON.stringify({ role: 'user' }) });
      insert(openCode, 'part', { id: 'prt_old', message_id: 'msg_old', session_id: 'ses_a', data: JSON.stringify({ type: 'text', text: 'old copy' }) });
      add(openCode, 'ses_a', 'user', { text: 'migrated' }, 'msg_new');
    });
    assert.deepEqual(texts(await readSessionMessages(paths, 'ses_a')), ['migrated']);
  });

  test('pages 50 shown messages from the newest, past rows without text', async () => {
    const paths = await v2((openCode) => {
      for (let n = 1; n <= 60; n += 1) {
        add(openCode, 'ses_a', 'assistant', answerOf(`m${n}`), `msg_${n}`);
        add(openCode, 'ses_a', 'assistant', { content: [] }, `empty_${n}`);
      }
    });
    const first = await readSessionMessages(paths, 'ses_a');
    assert.deepEqual([first.messages.length, first.messages[0].text, first.messages.at(-1).text], [50, 'm11', 'm60']);
    const second = await readSessionMessages(paths, 'ses_a', first.older);
    assert.deepEqual([second.messages.length, second.messages[0].text, second.messages.at(-1).text, second.older], [10, 'm1', 'm10', null]);
  });

  test('reads the text of at most 10 messages in one statement and lets other work run between them', async () => {
    const paths = await v2((openCode) => {
      for (let n = 1; n <= 80; n += 1) add(openCode, 'ses_a', 'user', { text: `m${n}` }, `msg_${n}`);
    });
    const watch = watchStatements();
    const result = await readSessionMessages(paths, 'ses_a').finally(watch.stop);
    assert.deepEqual([result.messages!.length, result.messages![0]!.text, result.older], [50, 'm31', 'msg_31']);
    const reads = watch.calls.filter((call) => call.sql.includes('AS head'));
    assert.deepEqual(reads.map((call) => (JSON.parse(call.values[0] as string) as string[]).length), [10, 10, 10, 10, 10]);
    assert.ok(reads.every((call, index) => index === 0 || call.turn > reads[index - 1]!.turn), 'no turn between two batches');
  });

  test('finds the compartment boundaries with one statement', async () => {
    const paths = await v2((openCode, context) => {
      for (let n = 1; n <= 40; n += 1) add(openCode, 'ses_a', 'user', { text: `m${n}` }, `msg_${n}`);
      for (let n = 0; n < 20; n += 1) context.exec(`INSERT INTO compartments VALUES (${n + 1}, 'ses_a', ${n}, 'msg_${2 * n + 1}', 'msg_${2 * n + 2}')`);
    });
    const watch = watchStatements();
    const result = await readSessionMessages(paths, 'ses_a').finally(watch.stop);
    assert.deepEqual(result.messages!.map((entry) => entry.compartment), Array.from({ length: 40 }, (_, index) => Math.floor(index / 2)));
    assert.equal(watch.calls.filter((call) => call.sql.includes('AS position') && !call.sql.includes('LIMIT')).length, 1);
  });

  test('lets other work run while it looks up the boundaries of many compartments', async () => {
    const paths = await v2((openCode, context) => {
      for (let n = 1; n <= 240; n += 1) add(openCode, 'ses_a', 'user', { text: `m${n}` }, `msg_${n}`);
      for (let n = 0; n < 120; n += 1) context.exec(`INSERT INTO compartments VALUES (${n + 1}, 'ses_a', ${n}, 'msg_${2 * n + 1}', 'msg_${2 * n + 2}')`);
    });
    const watch = watchStatements();
    const result = await readSessionMessages(paths, 'ses_a').finally(watch.stop);
    assert.equal(result.messages!.at(-1)!.compartment, 119);
    const lookups = watch.calls.filter((call) => call.sql.includes('AS position') && !call.sql.includes('LIMIT'));
    assert.deepEqual(lookups.map((call) => (JSON.parse(call.values[0] as string) as string[]).length), [50, 50, 50, 50, 40]);
    assert.ok(lookups.every((call, index) => index === 0 || call.turn > lookups[index - 1]!.turn), 'no turn between two batches');
  });

  test('keeps a credential hidden at the cut position', async () => {
    const paths = await v2((openCode) => {
      // The value starts 8 characters before the cut at 500.
      add(openCode, 'ses_a', 'user', { text: `${'x'.repeat(483)} api_key=${SECRET} tail` });
      add(openCode, 'ses_a', 'user', { text: '😀'.repeat(501) });
      add(openCode, 'ses_a', 'user', { text: 'x'.repeat(500) });
    });
    const result = await readSessionMessages(paths, 'ses_a');
    assert.equal(JSON.stringify(result).includes(SECRET.slice(0, 3)), false);
    assert.deepEqual(result.messages.map((entry: any) => [Array.from(entry.text).length, entry.cut]), [[500, true], [500, true], [500, false]]);
  });

  test('reads at most 64 KiB of a row and drops the word that the limit cuts', async () => {
    const paths = await v2((openCode) => {
      add(openCode, 'ses_a', 'assistant', answerOf(`start${' '.repeat(65_520)}api_key=${SECRET} end`));
    });
    const [only] = (await readSessionMessages(paths, 'ses_a')).messages;
    assert.deepEqual([only.text, only.cut], ['start', true]);
  });

  test('names the compartment that covers each message', async () => {
    const paths = await v2((openCode, context) => {
      for (let n = 1; n <= 5; n += 1) add(openCode, 'ses_a', 'user', { text: `m${n}` }, `msg_${n}`);
      context.exec("INSERT INTO compartments VALUES (1, 'ses_a', 3, 'msg_2', 'msg_3'), (2, 'ses_a', 4, 'gone', 'msg_5'), (3, 'ses_b', 9, 'msg_1', 'msg_5')");
    });
    assert.deepEqual((await readSessionMessages(paths, 'ses_a')).messages.map((entry: any) => entry.compartment), [null, 3, 3, null, null]);
  });

  test('keeps no copy between reads', async () => {
    const paths = await v2((openCode) => add(openCode, 'ses_a', 'user', { text: 'before' }, 'msg_1'));
    await readSessionMessages(paths, 'ses_a');
    const openCode = new DatabaseSync(paths.openCodeDatabase);
    openCode.exec(`UPDATE session_message SET data = '{"text":"after"}'`);
    openCode.close();
    assert.deepEqual(texts(await readSessionMessages(paths, 'ses_a')), ['after']);
  });

  test('tells missing and unknown stores from an empty session', async () => {
    const paths = await v2(() => undefined);
    assert.deepEqual(texts(await readSessionMessages(paths, 'ses_a')), []);
    const missing = await readSessionMessages({ ...paths, openCodeDatabase: path.join(await temporaryRoot(), 'none.db') }, 'ses_a');
    assert.deepEqual([missing.state, missing.messages], ['missing', null]);
    const unknown = await readSessionMessages(await stores('CREATE TABLE other (id TEXT)', () => undefined), 'ses_a');
    assert.deepEqual([unknown.state, unknown.messages], ['unsupported', null]);
    // Without Magic Context the messages are still read, but not grouped.
    const ungrouped = await readSessionMessages({ ...await v2((openCode) => add(openCode, 'ses_a', 'user', { text: 'hi' })),
      magicContextDatabase: path.join(await temporaryRoot(), 'none.db') }, 'ses_a');
    assert.deepEqual([ungrouped.state, texts(ungrouped), ungrouped.messages[0].compartment], ['partial', ['hi'], null]);
  });

  test('takes only a session ID and a message ID', async () => {
    assert.deepEqual(Object.keys(messageRoutes), ['/dashboard/sessions/messages']);
    const route = messageRoutes['/dashboard/sessions/messages'];
    assert.deepEqual([Object.keys(route.params), route.required], [['session', 'before'], ['session']]);
    assert.equal(route.params.session('a b'), false);
    assert.equal(route.params.before("x' OR 1=1"), false);
    const paths = await v2((openCode) => { add(openCode, 'ses_a', 'user', { text: 'a' }, 'msg_1'); add(openCode, 'ses_a', 'user', { text: 'b' }, 'msg_2'); });
    assert.deepEqual(texts(await route.read({ paths }, { session: 'ses_a', before: 'msg_2' })), ['a']);
  });
});
