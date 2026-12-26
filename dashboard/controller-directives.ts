// The User directives view.
import { directivesSchema, parseDto, type Directives } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { node, replaceKeepingFocus } from './dom.js';
import { unsavedNotice } from './editing.js';
import { createEntryWrites } from './entry-writes.js';
import { createResource } from './resource.js';
import { directivesStyles } from './styles-directives.js';
import { directivesPending, renderDirectives, type DirectiveFilter } from './view-directives.js';
import type { ViewFactory } from './view.js';

export const directivesView: ViewFactory = (page) => {
  let filter: DirectiveFilter = 'all';
  const element = node('div', 'mc-view mcs mc-directives');
  const resource = createResource(() => page.get('/dashboard/directives'), (body) => parseDto(directivesSchema, body), () => page.render());
  const writes = createEntryWrites(page, () => resource.reloadFresh());
  const render = (): void => {
    if (!resource.data) {
      if (!resource.failure) return element.replaceChildren(...directivesPending(page.locale()));
      // The open fields stand in the cards, which there are none of.
      return replaceKeepingFocus(element, ...writes.unsaved('directive:') ? [unsavedNotice(page.locale(), 'nav-directives', () => {
        writes.discard('directive:');
        page.render();
      })] : []);
    }
    renderDirectives(element, resource.data as Directives, filter, page.locale(), (next) => {
      filter = next;
      render();
    }, { writes, allowed: page.editing.allowed() });
  };
  const leave = (): void => {
    writes.leave('directive:');
    writes.leave('candidate:');
    // The stored texts leave with the view.
    resource.reset();
  };
  return { id: 'directives', label: () => copy[page.locale()].tabDirectives, element, resources: () => [resource, page.editing.state], refreshMs: null, leave, render, styles: directivesStyles };
};
