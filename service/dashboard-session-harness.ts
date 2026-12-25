// An opened session on the fake DOM, for the tests of its parts.
import { projectsView } from '../dashboard/controller-projects.js';
import { envelope, openView, type Ask } from './dashboard-view-harness.js';

export const card = { identity: 'git:abc1234', name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null };
export const row = { id: 'ses_one', harness: 'opencode2', title: 'First session', project: 'git:abc1234', projectName: 'alpha', lastActivity: null, subagent: false };
export const sessions = { ...envelope, sessions: [row], total: 1, offset: 0, hasMore: false, projects: [], truncated: false };
export const detail = (over: object = {}) => ({
  ...envelope,
  session: {
    id: 'ses_one', harness: 'opencode2', title: 'First session', project: 'git:abc1234', projectName: 'alpha', path: '/work/alpha',
    messagesCount: 7, cacheEventsCount: 3, historianRuns: 1, compartmentCount: 2, factCount: 0, noteCount: 1, smartNoteCount: 1,
    meta: null, tokens: null, historian: [], historianTruncated: false, overhead: [], unavailable: [], ...over,
  },
});
export const compartment = (id: number, over: object = {}) => ({
  id, sequence: id, startMessage: id * 10, endMessage: id * 10 + 9, startMessageId: null, endMessageId: null, startTime: null, endTime: null,
  title: `Heading ${id}`, content: `U: content ${id}\nanswer ${id}`, p1: null, p2: null, p3: null, p4: null, importance: 50, episodeType: null,
  legacy: false, createdAt: null, cut: false, ...over,
});
export const compartmentPage = (compartments: object[] | null, over: object = {}) => ({ ...envelope, offset: 0, hasMore: false, truncated: false, compartments, ...over });

export type Answers = Record<string, (query: Record<string, string>) => object | null>;
export const openSession = async (answers: Answers = {}) => {
  const view = await openView(projectsView, ({ path, query }: Ask) => {
    if (answers[path]) return answers[path]!(query);
    if (path === '/dashboard/projects') return { ...envelope, cards: [card], truncated: false };
    if (path === '/dashboard/sessions') return sessions;
    if (path === '/dashboard/sessions/detail') return detail();
    if (path === '/dashboard/sessions/compartments') return compartmentPage([compartment(2, { title: 'Second part' }), compartment(1)]);
    return null;
  });
  await view.click('project:git:abc1234');
  view.asked();
  await view.click('session:ses_one');
  return view;
};

