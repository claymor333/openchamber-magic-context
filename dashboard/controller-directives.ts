// The User directives view.
import { directivesSchema, parseDto, type Directives } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { node } from './dom.js';
import { createResource } from './resource.js';
import { renderDirectives, type DirectiveFilter } from './view-directives.js';
import type { ViewFactory } from './view.js';

export const directivesView: ViewFactory = (page) => {
  let filter: DirectiveFilter = 'all';
  const element = node('div', 'mc-view');
  const resource = createResource(() => page.get('/dashboard/directives'), (body) => parseDto(directivesSchema, body), () => page.render());
  const render = (): void => {
    if (!resource.data) return element.replaceChildren();
    renderDirectives(element, resource.data as Directives, filter, page.locale(), (next) => {
      filter = next;
      render();
    });
  };
  return { id: 'directives', label: () => copy[page.locale()].tabDirectives, element, resources: () => [resource], refreshMs: null, render };
};
