// The Primers tab of a project: the promoted primers and the candidates that wait to recur.
import { primersSchema, type Primers } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, node } from './dom.js';
import type { ProjectTabFactory } from './project-tab.js';
import { createResource } from './resource.js';
import { primerStyles } from './styles-primers.js';
import { candidateCard, primerCard } from './view-primers.js';

export const primersTab: ProjectTabFactory = (page, project) => {
  const list = createResource<Primers>(
    () => page.get('/dashboard/primers', { project: project.identity }),
    (body) => parseDto(primersSchema, body),
    () => page.render(),
  );
  const element = node('div', 'mcp-tab mcp-primers');

  type Section = { title: string; loading: string; mark: string; none: string; hint: string };
  const section = (about: Section, cards: HTMLElement[] | null): HTMLElement => {
    const t = copy[page.locale()];
    const failure = list.failure === 'missing' ? t.missing : list.failure === 'unsupported' ? t.unsupported : t.unavailable;
    // A count is shown only for a list that was read.
    const header = append(node('div', 'category-header'), node('span', '', about.title), cards !== null && node('span', 'category-count', `(${cards.length})`));
    const body = cards === null
      ? [list.loading ? node('div', 'empty-state', about.loading) : list.data || list.failure ? node('p', 'mcp-note', failure) : null]
      : cards.length ? cards
      : [append(node('div', 'empty-state'), node('span', 'empty-state-icon', about.mark), node('span', '', about.none), node('span', 'primer-hint', about.hint))];
    return append(node('div', 'list-gap'), header, ...body);
  };

  return {
    id: 'primers',
    label: () => copy[page.locale()].tabPrimers,
    element,
    styles: primerStyles,
    resources: () => [list],
    render: () => {
      const locale = page.locale();
      const t = copy[locale];
      const data = list.data;
      element.replaceChildren(
        ...data?.truncated ? [node('p', 'mcp-note', t.primerCut)] : [],
        section({ title: t.primerPromoted, loading: t.primerLoading, mark: '❓', none: t.primerNone, hint: t.primerNoneHint },
          data?.primers?.map((primer) => primerCard(primer, locale)) ?? null),
        section({ title: t.primerCandidates, loading: t.primerCandidatesLoading, mark: '📝', none: t.primerCandidatesNone, hint: t.primerCandidatesHint },
          data?.candidates?.map((candidate) => candidateCard(candidate, locale)) ?? null));
    },
    leave: () => {
      list.reset();
      element.replaceChildren();
    },
  };
};
