// The project's memory mural above the list, as in the dashboard's MemoryBrowser.tsx. The reader
// withholds the picture when its cue text may not be shown.
import { muralSchema, type Mural } from '../dashboard-records-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { formatDateTime } from './cache-format.js';
import { copy } from './copy.js';
import { append, button, fill, node, replaceKeepingFocus } from './dom.js';
import { createResource } from './resource.js';
import type { Page } from './view.js';

const REASONS = { hidden_secret: 'muralHiddenSecret', unchecked: 'muralUnchecked', too_large: 'muralTooLarge' } as const;

export const createMural = (page: Page, project: string) => {
  const element = node('section', 'memory-mural-section');
  let collapsed = false;
  /** What is drawn. The picture is decoded again only when this changes. */
  let drawn = '';
  const read = createResource<Mural>(
    () => page.get('/dashboard/memories/mural', { project }),
    (body) => {
      const answer = parseDto(muralSchema, body);
      // A database without the mural table has no mural. Whether its memories can be read, their reads say.
      return answer?.state === 'unsupported' ? { ...answer, state: 'ready' as const, mural: null } : answer;
    },
    () => page.render(),
  );

  const picture = (): HTMLElement => {
    const t = copy[page.locale()];
    const mural = read.data?.mural;
    if (mural?.png) {
      const image = node('img', 'mcp-mural-image') as HTMLImageElement;
      image.src = `data:image/png;base64,${mural.png}`;
      image.alt = t.muralTitle;
      if (mural.width) image.width = mural.width;
      if (mural.height) image.height = mural.height;
      return image;
    }
    const reason = mural?.withheld && mural.withheld !== 'not_png' ? ` ${t[REASONS[mural.withheld]]}` : '';
    return node('div', 'empty-state', `${t.muralUnavailable}${reason}`);
  };

  const render = (): void => {
    const locale = page.locale();
    const t = copy[locale];
    const mural = read.data?.mural;
    // A project without a mural, or a Magic Context that makes none, has no section.
    const present = Boolean(mural) || (!read.data && read.failure === 'error');
    element.hidden = !present;
    const next = present ? `${locale} ${collapsed} ${mural ? `${mural.renderedAt} ${mural.byteLength} ${mural.withheld}` : ''}` : '';
    if (next === drawn) return;
    drawn = next;
    if (!present) {
      element.replaceChildren();
      return;
    }
    const head = button('category-header clickable', '', 'memory-mural', () => {
      collapsed = !collapsed;
      page.render();
    });
    head.setAttribute('aria-expanded', String(!collapsed));
    const chevron = node('span', collapsed ? 'category-chevron collapsed' : 'category-chevron', '▾');
    chevron.setAttribute('aria-hidden', 'true');
    append(head, node('span', 'mcp-category-name', t.muralTitle), node('span', 'category-divider'), chevron);
    const card = collapsed ? null : append(node('div', 'card mcp-mural'), picture(), mural ? append(node('div', 'card-meta'),
      node('span', '', fill(t.muralRendered, { time: mural.renderedAt ? formatDateTime(Date.parse(mural.renderedAt), locale) : '—' })),
      node('span', '', '·'),
      node('span', '', fill(t.muralTokens, { count: new Intl.NumberFormat(locale).format(mural.tokenEstimate) }))) : null);
    replaceKeepingFocus(element, head, ...card ? [card] : []);
  };

  return {
    element,
    resource: read,
    render,
    leave: (): void => {
      read.reset();
      collapsed = false;
      drawn = '';
      element.replaceChildren();
    },
  };
};
