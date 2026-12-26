import { describe, expect, it } from 'vitest';
import { noteUrl, parseNoteUrl, titleKey, transformWikiLinks, type WikiMdNode } from './wiki-markdown';

function root(...children: WikiMdNode[]): WikiMdNode {
  return { type: 'root', children };
}

describe('titleKey', () => {
  it('normalizes trimming and casing for case-insensitive lookups', () => {
    expect(titleKey('  My Note  ')).toBe('my note');
    expect(titleKey('MY NOTE')).toBe(titleKey('my note'));
  });
});

describe('note URL helpers', () => {
  it('encodes and decodes titles', () => {
    const url = noteUrl('  Q4 Planning / 2026?  ');
    expect(url.startsWith('note:')).toBe(true);
    expect(parseNoteUrl(url)).toBe('Q4 Planning / 2026?');
  });

  it('rejects non-note URLs and malformed encodings', () => {
    expect(parseNoteUrl('https://example.com')).toBeNull();
    expect(parseNoteUrl('note:%E0%A4%A')).toBeNull();
  });
});

describe('transformWikiLinks', () => {
  it('replaces wiki links in text nodes while preserving surrounding text', () => {
    const tree = root({
      type: 'paragraph',
      children: [{ type: 'text', value: 'See [[ Other Note ]] and [[Third]].' }],
    });

    transformWikiLinks(tree);

    const children = tree.children?.[0].children;
    expect(children).toEqual([
      { type: 'text', value: 'See ' },
      {
        type: 'link',
        url: noteUrl('Other Note'),
        children: [{ type: 'text', value: '[[Other Note]]' }],
      },
      { type: 'text', value: ' and ' },
      {
        type: 'link',
        url: noteUrl('Third'),
        children: [{ type: 'text', value: '[[Third]]' }],
      },
      { type: 'text', value: '.' },
    ]);
  });

  it('handles multiple links, duplicates, and case-insensitive title keys', () => {
    const tree = root({
      type: 'paragraph',
      children: [{ type: 'text', value: '[[Alpha]] [[alpha]] [[ALPHA]]' }],
    });

    transformWikiLinks(tree);

    const links = tree.children?.[0].children?.filter((node) => node.type === 'link') ?? [];
    expect(links).toHaveLength(3);
    expect(new Set(links.map((node) => titleKey(parseNoteUrl(node.url ?? '') ?? '')))).toEqual(new Set(['alpha']));
  });

  it('ignores empty brackets and whitespace-only titles', () => {
    const tree = root({
      type: 'paragraph',
      children: [{ type: 'text', value: 'Empty [[]] and [[   ]] stay as text.' }],
    });

    transformWikiLinks(tree);

    expect(tree.children?.[0].children).toEqual([{ type: 'text', value: 'Empty [[]] and [[   ]] stay as text.' }]);
  });

  it('does not transform code blocks or inline code', () => {
    const tree = root(
      { type: 'code', value: '[[Inside Fence]]' },
      {
        type: 'paragraph',
        children: [{ type: 'inlineCode', value: '[[Inline]]' }],
      }
    );

    transformWikiLinks(tree);

    expect(tree.children?.[0]).toEqual({ type: 'code', value: '[[Inside Fence]]' });
    expect(tree.children?.[1].children).toEqual([{ type: 'inlineCode', value: '[[Inline]]' }]);
  });

  it('does not create nested links inside existing links', () => {
    const tree = root({
      type: 'paragraph',
      children: [
        {
          type: 'link',
          url: 'https://example.com',
          children: [{ type: 'text', value: '[[Not A Wiki Link]]' }],
        },
      ],
    });

    transformWikiLinks(tree);

    expect(tree.children?.[0].children).toEqual([
      {
        type: 'link',
        url: 'https://example.com',
        children: [{ type: 'text', value: '[[Not A Wiki Link]]' }],
      },
    ]);
  });

  it('leaves plain text without wiki links untouched', () => {
    const tree = root({ type: 'paragraph', children: [{ type: 'text', value: 'No links here' }] });

    transformWikiLinks(tree);

    expect(tree.children?.[0].children).toEqual([{ type: 'text', value: 'No links here' }]);
  });
});
