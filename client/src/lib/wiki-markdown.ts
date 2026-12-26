import type { Root } from 'mdast';
import type { Plugin } from 'unified';

export { extractUnresolvedWikiLinkTitles, extractWikiLinkTitles, titleKey } from '../../../shared/wiki-links';

export const NOTE_URL_PREFIX = 'note:';

const WIKI_LINK_PATTERN = /\[\[([^[\]\n]+)\]\]/g;
const SKIP_DESCEND_TYPES = new Set(['code', 'inlineCode', 'link']);

export interface WikiMdNode {
  type: string;
  value?: string;
  url?: string;
  children?: WikiMdNode[];
}

export function noteUrl(title: string): string {
  return `${NOTE_URL_PREFIX}${encodeURIComponent(title.trim())}`;
}

export function parseNoteUrl(url: string): string | null {
  if (!url.startsWith(NOTE_URL_PREFIX)) return null;
  try {
    return decodeURIComponent(url.slice(NOTE_URL_PREFIX.length));
  } catch {
    return null;
  }
}

function splitWikiLinks(value: string): WikiMdNode[] | null {
  const nodes: WikiMdNode[] = [];
  let lastIndex = 0;
  let found = false;
  WIKI_LINK_PATTERN.lastIndex = 0;

  for (const match of value.matchAll(WIKI_LINK_PATTERN)) {
    const title = match[1].trim();
    if (!title) continue;

    const index = match.index ?? 0;
    if (index > lastIndex) {
      nodes.push({ type: 'text', value: value.slice(lastIndex, index) });
    }

    nodes.push({
      type: 'link',
      url: noteUrl(title),
      children: [{ type: 'text', value: `[[${title}]]` }],
    });
    lastIndex = index + match[0].length;
    found = true;
  }

  if (!found) return null;
  if (lastIndex < value.length) {
    nodes.push({ type: 'text', value: value.slice(lastIndex) });
  }
  return nodes;
}

export function transformWikiLinks(tree: WikiMdNode): void {
  if (!tree.children) return;

  const nextChildren: WikiMdNode[] = [];
  for (const child of tree.children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const replacement = splitWikiLinks(child.value);
      if (replacement) {
        nextChildren.push(...replacement);
        continue;
      }
    }

    if (!SKIP_DESCEND_TYPES.has(child.type)) {
      transformWikiLinks(child);
    }
    nextChildren.push(child);
  }
  tree.children = nextChildren;
}

export const wikiLinks: Plugin<[], Root> = () => (tree) => {
  transformWikiLinks(tree);
};
