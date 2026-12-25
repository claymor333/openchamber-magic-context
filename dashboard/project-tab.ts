import type { ProjectCard } from '../dashboard-shared.js';
import type { Resource } from './resource.js';
import type { Page } from './view.js';

/** A tab of the project page. Each one has its own files and one entry in `project-tabs.ts`. */
export type ProjectTab = {
  id: string;
  label: () => string;
  /** The page keeps this element while the tab is open and lets `render` fill it. */
  element: HTMLElement;
  /** What the tab shows now. The first one gives the "read at" time. */
  resources: () => Resource<{ state: string }>[];
  render: () => void;
  /** True while the tab takes the whole page, so that the project header and the tabs hide. */
  fullPage?: () => boolean;
  /** Forgets everything that the tab read. Called when the user leaves the tab or the project. */
  leave?: () => void;
  /** The style sheet of this tab. The page adds it once. */
  styles?: string;
};

export type ProjectTabFactory = (page: Page, project: ProjectCard) => ProjectTab;
