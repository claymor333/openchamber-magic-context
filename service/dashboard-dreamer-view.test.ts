import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import type { FakeElement } from './fake-dom.js';
import { envelope, openView, settle, type Ask } from './dashboard-view-harness.js';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const PROJECT = 'git:abc1234';
const card = { identity: PROJECT, name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null };

const ago = (milliseconds: number) => new Date(Date.now() - milliseconds).toISOString();
const ahead = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString();
/** A local time, so that the expected text does not depend on the time zone. */
const local = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).toISOString();

const task = (name: string, over: object = {}) => ({ task: name, schedule: '', lastRunAt: null, nextDueAt: null, lastStatus: null, lastError: null, retryCount: 0, ...over });
const project = (tasks: object[], over: object = {}) => ({ identity: PROJECT, name: 'alpha', configState: 'ready', hasProjectConfig: false, tasks, ...over });
const dreamer = (projects: object[] | null, over: object = {}) => ({ ...envelope, lease: { holder: null, lastRunAt: null }, userConfig: 'ready', projects, truncated: false, ...over });

const runTask = (name: string, over: object = {}) => ({ name, durationMs: 1_000, resultChars: 1_234, status: 'completed', skipReason: null, error: null, progress: null, failure: null, backlog: null, tokens: null, ...over });
const run = (id: number, over: object = {}) => ({
  id, identity: PROJECT, projectName: 'alpha', startedAt: local(24, 3, 0), finishedAt: local(24, 3, 1), durationMs: MINUTE, holderId: 'holder',
  tasksSucceeded: 1, tasksFailed: 0, smartNotesSurfaced: 0, smartNotesPending: 0, memoryChanges: null, tasks: [runTask('verify')], ...over,
});
const runs = (list: object[] | null, over: object = {}) => ({ ...envelope, runs: list, truncated: false, ...over });
const change = (id: number, content: string, over: object = {}) => ({ id, category: 'CONSTRAINTS', content, status: 'active', ...over });
const changes = (over: object = {}) => ({ ...envelope, changes: { written: [], archived: [], merged: [] }, approximate: false, truncated: false, ...over });

type Answers = {
  dreamer?: () => object | null; runs?: () => object | null; changes?: (query: Record<string, string>) => object | null;
  /** The setting could not be read before the project was opened. */
  unread?: boolean;
};

const open = async (answers: Answers = {}) => {
  let failures = answers.unread ? 1 : 0;
  const view = await openView(projectsView, ({ path, query }: Ask) => path === '/dashboard/projects' ? { ...envelope, cards: [card], truncated: false }
    : path === '/dashboard/sessions' ? { ...envelope, sessions: [], total: 0, offset: 0, hasMore: false, projects: [], truncated: false }
    : path === '/dashboard/dreamer' ? (answers.dreamer ?? (() => dreamer([project([task('verify')])])))()
    : path === '/dashboard/dreamer/runs' ? (answers.runs ?? (() => runs([])))()
    : path === '/dashboard/dreamer/changes' ? (answers.changes ?? (() => changes()))(query)
    : path === '/dashboard/editing' ? failures-- > 0 ? null : { ...envelope, editing: false, copies: 0 }
    : null);
  await view.click(`project:${PROJECT}`);
  view.asked();
  return view;
};
type View = Awaited<ReturnType<typeof open>>;

const openTab = async (answers: Answers = {}) => {
  const view = await open(answers);
  await view.click('project-tab:dreamer');
  return view;
};

const texts = (view: View, name: string) => view.byClass(name).map((element) => element.text);
const classes = (element: FakeElement) => element.className.split(' ');
const rows = (view: View) => view.byClass('dream-run-flat-row');
const cells = (row: FakeElement) => row.children.map((cell) => cell.text);
const press = async (element: FakeElement) => { element.emit('click'); await settle(); };

describe('dashboard Dreamer tab', () => {
  test('comes after Sessions, and reads the project only when it is opened', async () => {
    const view = await open({ unread: true });
    assert.deepEqual(view.byClass('project-tab').map((tab) => tab.textContent).slice(0, 3), ['Sessions', 'Memories', 'Dreamer']);
    await view.click('project-tab:dreamer');
    assert.deepEqual(view.asked(), [
      { path: '/dashboard/dreamer', query: { project: PROJECT } },
      { path: '/dashboard/dreamer/runs', query: { project: PROJECT } },
      // Whether editing is allowed. The settings are read only when it is.
      { path: '/dashboard/editing', query: {} },
    ]);
  });

  test('removes its text when the user leaves it, and reads again on the next visit', async () => {
    const view = await openTab({ runs: () => runs([run(1, { tasks: [runTask('verify', { progress: 'Synthetic progress text' })] })]) });
    const element = view.byClass('mcp-dreamer')[0]!;
    assert.match(element.text, /Synthetic progress text/);
    await view.click('project-tab:sessions');
    assert.equal(element.text, '');
    view.asked();
    await view.click('project-tab:dreamer');
    assert.equal(view.asked().length, 2);
    const again = view.byClass('mcp-dreamer')[0]!;
    await view.click('project-back');
    assert.equal(again.text, '');
  });

  test('shows the health, the counts, the config source, and the directory in one line', async () => {
    const view = await openTab({ dreamer: () => dreamer([project([
      task('verify', { schedule: '0 3 * * *', lastStatus: 'failed' }),
      task('curate', { schedule: '0 4 * * 0', lastStatus: 'completed' }),
      task('retrospective', { lastStatus: 'failed' }),
    ])]) });
    const head = view.byClass('dreamer-embedded-head')[0]!;
    assert.equal(head.text, '2 on 2 failed inherited /work/alpha');
    assert.deepEqual(classes(head.children[0]!), ['status-dot', 'red']);
    assert.equal(view.byClass('dreamer-project-identity')[0]!.getAttribute('title'), PROJECT);
    assert.equal(head.children[3]!.getAttribute('title'), 'Inherits the global dreamer config');

    const own = await openTab({ dreamer: () => dreamer([project([task('verify', { schedule: '0 3 * * *', lastStatus: 'completed' })], { hasProjectConfig: true })]) });
    const line = own.byClass('dreamer-embedded-head')[0]!;
    assert.equal(line.text, '1 on per-project /work/alpha');
    assert.equal(line.children[2]!.getAttribute('title'), 'This project has its own dreamer config');
    assert.deepEqual(classes(line.children[0]!), ['status-dot', 'green']);
  });

  test('rates the health of the project as the dashboard does', async () => {
    const health = async (tasks: object[]) => {
      const view = await openTab({ dreamer: () => dreamer([project(tasks)]) });
      return classes(view.byClass('dreamer-embedded-head')[0]!.children[0]!)[1];
    };
    assert.equal(await health([task('verify', { lastStatus: 'failed' })]), 'gray', 'no enabled task');
    assert.equal(await health([task('verify-broad', { schedule: '0 4 * * 0', lastStatus: 'failed', lastError: 'processed 12 of 40' })]), 'amber');
    assert.equal(await health([task('verify', { schedule: '0 3 * * *' })]), 'amber', 'never ran');
    assert.equal(await health([task('verify', { schedule: '0 3 * * *', lastRunAt: ago(HOUR), lastStatus: 'skipped' })]), 'gray');
  });

  test('shows a card per task in the order sent, with its schedule and next run', async () => {
    const view = await openTab({ dreamer: () => dreamer([project([
      task('map-memories', { schedule: '0 2 * * *', lastRunAt: ago(HOUR), lastStatus: 'completed', nextDueAt: ahead(5 * HOUR + 50 * MINUTE) }),
      task('verify', { schedule: '*/15 * * * *', nextDueAt: ago(MINUTE) }),
      task('verify-broad', { schedule: '0 4 * * 0' }),
      task('curate', { schedule: '30 */6 * * *' }),
      task('compress-cues', { schedule: '0 * * * *' }),
      task('classify-memories', { schedule: '5 * * * *' }),
      task('retrospective', { schedule: '0 3 22 * *' }),
      task('maintain-docs', { nextDueAt: ahead(HOUR) }),
      task('evaluate-smart-notes', { schedule: '* * * * *' }),
      task('review-user-memories', { schedule: '0 */2 * * *' }),
      task('promote-primers', { schedule: '15 14 * * 7' }),
      task('refresh-primers', { schedule: '0 3 * 1-2 *' }),
    ])]) });
    assert.deepEqual(texts(view, 'dreamer-task-card-name'), ['map-memories', 'verify', 'verify-broad', 'curate', 'compress-cues', 'classify-memories',
      'retrospective', 'maintain-docs', 'evaluate-smart-notes', 'review-user-memories', 'promote-primers', 'refresh-primers']);
    assert.deepEqual(view.byClass('dreamer-task-card-label').map((element) => element.children[0]!.textContent), ['Map memories', 'Verify changed memories',
      'Verify all memories', 'Curate memories', 'Compress mural cues', 'Classify memories', 'Retrospective', 'Maintain docs', 'Evaluate smart notes',
      'Review user memories', 'Promote primers', 'Refresh primers']);
    assert.equal(texts(view, 'dreamer-task-card-desc')[0], 'Maps each memory to its backing files so verify knows what to re-check');
    // As in the dashboard, no space comes before the dot: the time starts with it.
    assert.deepEqual(texts(view, 'dreamer-task-card-next'), ['· in 5h', '· overdue']);
    // The fake DOM puts a space between two elements, which the page does not have.
    assert.deepEqual(texts(view, 'dreamer-task-card-foot').map((foot) => foot.replace(/\s+/g, ' ')), [
      'Every day at 2:00 AM · in 5h', 'Every 15 minutes · overdue', 'Every Sunday at 4:00 AM', 'Every 6 hours at minute 30', 'Every hour',
      'Every hour at minute 5', 'Monthly on the 22nd at 3:00 AM', 'Disabled', 'Every minute', 'Every 2 hours', 'Every Sunday at 2:15 PM', '0 3 * 1-2 *',
    ]);
    const cards = view.byClass('dreamer-task-card');
    assert.deepEqual(cards.map((item) => classes(item)[1]), ['on', 'on', 'on', 'on', 'on', 'on', 'on', 'off', 'on', 'on', 'on', 'on']);
    const dots = view.byClass('dreamer-task-card-label').map((element) => classes(element.children[1]!)[1]);
    assert.deepEqual(dots.slice(0, 2), ['green', 'amber']);
    assert.equal(dots[7], 'gray');
    assert.deepEqual(view.byClass('dreamer-task-icon').slice(0, 2).map((icon) => classes(icon)[1]), ['light-green', 'light-green']);
  });

  test('has no switch, gear, or other control that does nothing', async () => {
    const view = await openTab({ dreamer: () => dreamer([project([task('verify', { schedule: '0 3 * * *' })])]) });
    assert.deepEqual(view.byTag('button').map((element) => element.getAttribute('data-focus')), ['project-back', 'project-tab:sessions', 'project-tab:memories', 'project-tab:dreamer', 'project-tab:primers']);
    assert.equal(view.byTag('input').length + view.byTag('select').length, 0);
  });

  test('shows on a card the failure of the newest run of its task, or the stored error', async () => {
    const tasks = [
      task('verify', { schedule: '0 3 * * *', lastStatus: 'failed', lastError: 'stored verify error' }),
      task('curate', { schedule: '0 4 * * 0', lastStatus: 'failed', lastError: 'stored curate error' }),
      task('verify-broad', { schedule: '0 4 * * 0', lastStatus: 'failed', lastError: 'verified 7 memories' }),
    ];
    const view = await openTab({
      dreamer: () => dreamer([project(tasks)]),
      runs: () => runs([
        run(2, { finishedAt: local(24, 5, 0), tasksFailed: 1, tasks: [runTask('verify', { status: 'failed', failure: {
          failureClass: 'timeout', modelAttempted: 'synthetic/model', providerError: null, timeoutMs: 5_000, refusalReason: null } })] }),
        run(1, { finishedAt: local(24, 4, 0), tasksFailed: 1, tasks: [runTask('verify', { status: 'failed', error: 'an older error' })] }),
      ]),
    });
    const errors = view.byClass('dreamer-task-card-error');
    assert.deepEqual(errors.map((element) => element.text), ['timeout · model: synthetic/model · timeout: 5000ms', 'stored curate error', '↻ Verification is in progress and will resume automatically.']);
    assert.equal(errors[0]!.getAttribute('title'), 'timeout · model: synthetic/model · timeout: 5000ms');
    const dot = view.byClass('dreamer-task-card-label')[1]!.children[1]!;
    assert.deepEqual([classes(dot)[1], dot.getAttribute('title')], ['red', 'stored curate error']);
    assert.equal(classes(view.byClass('dreamer-task-card-label')[2]!.children[1]!)[1], 'amber');
  });

  test('lists the runs in the order sent, newest first, with the details of each', async () => {
    const view = await openTab({ runs: () => runs([
      run(3, {
        startedAt: local(24, 17, 20), finishedAt: new Date(2026, 11, 24, 18, 25, 30).toISOString(), durationMs: 3_930_000, memoryChanges: { written: 2, deleted: 4, archived: 3, merged: 1 },
        tasks: [runTask('verify', {
          progress: 'processed 7', backlog: { pendingAtStart: 10, totalAtStart: 12, pendingAtEnd: 3, totalAtEnd: 12, processed: 7 },
          tokens: { total: 9_000, input: 1_200, output: 300, cacheRead: 7_000, cacheWrite: 500 },
        })],
      }),
      run(2, {
        startedAt: local(23, 3, 0), finishedAt: new Date(2026, 11, 23, 3, 2, 5).toISOString(), durationMs: 125_000, tasksFailed: 1, smartNotesSurfaced: 1, smartNotesPending: 4,
        tasks: [runTask('evaluate-smart-notes', { status: 'failed', error: 'synthetic provider error' })],
      }),
      run(1, { durationMs: 0, startedAt: local(22, 3, 0), finishedAt: local(22, 3, 0), tasks: [runTask('curate', { status: 'skipped', skipReason: 'no work', resultChars: 0 })] }),
    ]) });
    assert.match(view.text(), /Run History \(3\)/);
    assert.deepEqual(view.byTag('th').map((cell) => cell.textContent), ['Started', 'Task', 'Status', 'Duration', 'Output', 'Tokens', 'Backlog', 'Memory', 'Detail']);
    assert.deepEqual(rows(view).map(cells), [
      ['Dec 24 17:20', 'verify', 'completed', '1h 5m', '1,234 chars', 'input: 1,200 · output: 300', '3/12 pending · −7 (start 10)', '▸ +2 ⤳1 ⊘3 ✕4', 'processed 7'],
      ['Dec 23 03:00', 'smart notes', 'failed', '2m 5s', '1 surfaced, 4 pending', '—', '—', '—', 'synthetic provider error'],
      ['Dec 22 03:00', 'curate', 'skipped', '0ms', '0 chars', '—', '—', '—', 'Skipped: no work'],
    ]);
    const first = rows(view)[0]!;
    assert.equal(first.children[5]!.getAttribute('title'), 'input 1,200 · output 300 · cache 7,000/500');
    assert.deepEqual(rows(view).map((row) => classes(row.children[2]!.children[0]!)[1]), ['success', 'error', 'neutral']);
    assert.deepEqual(rows(view).map((row) => classes(row.children[8]!)[1]), ['neutral', 'error', 'neutral']);
    assert.equal(rows(view)[1]!.children[8]!.getAttribute('title'), 'synthetic provider error');
    assert.deepEqual(rows(view).map((row) => classes(row).includes('clickable')), [true, false, false]);
  });

  test('shows the memories that a run changed when its row is opened, and reads them once', async () => {
    let asked = 0;
    const view = await openTab({
      runs: () => runs([run(7, { memoryChanges: { written: 1, deleted: 0, archived: 1, merged: 1 } }), run(6)]),
      changes: (query) => {
        asked += 1;
        assert.deepEqual(query, { run: '7' });
        return changes({ changes: {
          written: [change(1, '<b>written</b> memory')], merged: [change(2, 'merged memory')], archived: [change(3, 'archived memory', { category: 'NAMING' })],
        } });
      },
    });
    await press(rows(view)[1]!);
    assert.equal(asked, 0, 'a run without changes does not open');
    view.hold();
    await press(rows(view)[0]!);
    assert.match(view.text(), /Loading…/);
    assert.equal(rows(view)[0]!.children[7]!.text, '▾ +1 ⤳1 ⊘1');
    await view.release();
    assert.deepEqual(texts(view, 'dream-run-memory-group-label'), ['Written (1)', 'Merged (1)', 'Archived (1)']);
    assert.deepEqual(texts(view, 'dream-run-memory-item'), ['CONSTRAINTS <b>written</b> memory', 'CONSTRAINTS merged memory', 'NAMING archived memory']);
    assert.equal(view.byTag('b').length, 0);
    assert.equal(view.byClass('dream-run-flat-detail-row')[0]!.children[0]!.getAttribute('colspan'), '9');
    await press(rows(view)[0]!);
    assert.doesNotMatch(view.text(), /merged memory/);
    await press(rows(view)[0]!);
    assert.match(view.text(), /merged memory/);
    assert.equal(asked, 1);

    const element = view.byClass('mcp-dreamer')[0]!;
    await view.click('project-tab:sessions');
    assert.equal(element.text, '');
  });

  test('says why the changed memories could not be read, and reads them again on Retry only', async () => {
    let fail = true;
    let asked = 0;
    const view = await openTab({
      runs: () => runs([run(7, { memoryChanges: { written: 1, deleted: 0, archived: 0, merged: 0 } })]),
      changes: () => { asked += 1; return fail ? null : changes({ changes: { written: [change(1, 'written memory')], archived: [], merged: [] }, truncated: true }); },
    });
    await press(rows(view)[0]!);
    assert.match(view.text(), /Failed to load memory changes: Unavailable: the data could not be read\./);
    await press(rows(view)[0]!);
    await press(rows(view)[0]!);
    assert.equal(asked, 1);
    fail = false;
    await view.click('run-retry:7');
    assert.equal(asked, 2);
    assert.match(view.text(), /written memory/);
    assert.match(view.text(), /This list is shortened\./);

    const gone = await openTab({
      runs: () => runs([run(7, { memoryChanges: { written: 1, deleted: 0, archived: 0, merged: 0 } })]),
      changes: () => changes({ changes: null }),
    });
    await press(rows(gone)[0]!);
    assert.match(gone.text(), /No detail available\./);
  });

  test('says that there is no detail when none of the changed memories exists now', async () => {
    const view = await openTab({ runs: () => runs([run(7, { memoryChanges: { written: 1, deleted: 0, archived: 0, merged: 0 } })]), changes: () => changes() });
    await press(rows(view)[0]!);
    assert.match(view.byClass('dreamer-detail')[0]!.text, /No detail available\./);
  });

  test('keeps the focus on the button of the run while Retry reads its changes, and after', async () => {
    for (const fails of [false, true]) {
      let fail = true;
      const view = await openTab({
        runs: () => runs([run(7, { memoryChanges: { written: 1, deleted: 0, archived: 0, merged: 0 } })]),
        changes: () => fail ? null : changes({ changes: { written: [change(1, 'written memory')], archived: [], merged: [] } }),
      });
      await press(rows(view)[0]!);
      const focused = () => (document.activeElement as unknown as FakeElement | null)?.getAttribute('data-focus');
      view.byFocus('run-retry:7')!.focus();
      fail = fails;
      view.hold();
      await view.click('run-retry:7');
      assert.equal(focused(), 'run:7', 'while it reads');
      assert.equal(document.activeElement, view.byFocus('run:7') as unknown, 'the button on screen');
      await view.release();
      assert.match(view.text(), fails ? /Failed to load memory changes/ : /written memory/);
      assert.equal(document.activeElement, view.byFocus('run:7') as unknown, 'after the read');
    }
  });

  test('reads the changes of a closed run again after Refresh, and never claims a newer read time than it shows', async () => {
    mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    try {
      let content = 'old memory';
      let asked = 0;
      const view = await openTab({
        runs: () => runs([run(7, { memoryChanges: { written: 1, deleted: 0, archived: 0, merged: 0 } })]),
        changes: () => { asked += 1; return changes({ changes: { written: [change(1, content)], archived: [], merged: [] } }); },
      });
      // The page shows the read time of the first resource, and Refresh reads all of them again.
      const readAt = () => view.view.resources()[0]!.readAt!.getTime();
      const refresh = () => Promise.all(view.view.resources().map((resource) => resource.reload()));
      await press(rows(view)[0]!);
      await press(rows(view)[0]!);

      mock.timers.tick(60_000);
      content = 'new memory';
      await refresh();
      await settle();
      view.hold();
      await press(rows(view)[0]!);
      assert.doesNotMatch(view.text(), /old memory/);
      await view.release();
      assert.match(view.text(), /new memory/);
      assert.equal(asked, 2);

      // While Refresh runs, the schedules can arrive before the changes of the open run.
      const shown = readAt();
      mock.timers.tick(60_000);
      await view.view.resources().find((resource) => resource.data && 'lease' in resource.data)!.reload();
      assert.equal(readAt(), shown);
      assert.match(view.text(), /new memory/);
    } finally {
      mock.timers.reset();
    }
  });

  test('says that the history loads and that there is none, as the dashboard does', async () => {
    const view = await open();
    view.hold();
    await view.click('project-tab:dreamer');
    assert.match(view.text(), /Loading dream history\.\.\./);
    assert.doesNotMatch(view.text(), /No dream runs yet|No dreamer activity/);
    await view.release();
    assert.match(view.text(), /🌙 No dream runs yet Run the dreamer to start building project history\./);
    assert.doesNotMatch(view.text(), /No dreamer activity/);

    const idle = await openTab({ dreamer: () => dreamer([]) });
    assert.match(idle.text(), /🌙 No dreamer activity Enable the dreamer and schedule tasks, or run\s+\/ctx-dream\s+in your session\./);

    const ran = await openTab({ dreamer: () => dreamer([], { lease: { holder: null, lastRunAt: ago(HOUR) } }) });
    assert.doesNotMatch(ran.text(), /No dreamer activity/);
  });

  test('shows data that could not be read as unavailable, never as empty or zero', async () => {
    const view = await openTab({ dreamer: () => dreamer(null, { state: 'partial', lease: null }), runs: () => runs(null, { state: 'unsupported' }) });
    assert.match(view.text(), /Unavailable: the data could not be read\./);
    assert.match(view.text(), /Unavailable: this page cannot read the form/);
    assert.doesNotMatch(view.text(), /No dream runs yet|No dreamer activity|Run History|Loading|\b0\b/);

    const unknown = await openTab({
      dreamer: () => dreamer([project([task('verify', { schedule: null, lastStatus: 'completed' })], { configState: 'cannot_parse' })], { state: 'partial' }),
      runs: () => runs([run(1, {
        startedAt: null, finishedAt: null, durationMs: null, tasksFailed: null,
        tasks: [runTask('verify', { resultChars: null, status: null, backlog: { pendingAtStart: null, totalAtStart: null, pendingAtEnd: null, totalAtEnd: null, processed: null } })],
      }), run(2, { tasks: null, tasksFailed: null })], { state: 'partial' }),
    });
    assert.deepEqual(texts(unknown, 'dreamer-task-card-foot'), ['Schedule unavailable']);
    assert.equal(unknown.byClass('dreamer-embedded-head')[0]!.text, '/work/alpha');
    assert.match(unknown.text(), /The Dreamer configuration could not be read\./);
    assert.deepEqual(rows(unknown).map(cells), [
      ['—', 'verify', '—', '—', '—', '—', '—/— pending · −— (start —)', '—', '—'],
      ['Dec 24 03:00', '—', '—', '1m 0s', '—', '—', '—', '—', '—'],
    ]);
  });

  test('says when a list is shortened', async () => {
    const view = await openTab({ dreamer: () => dreamer([project([task('verify')])], { truncated: true }), runs: () => runs([run(1)], { truncated: true }) });
    assert.equal(view.text().match(/This list is shortened\./g)?.length, 2);
  });
});
