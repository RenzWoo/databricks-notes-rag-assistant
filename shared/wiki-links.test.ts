import { describe, expect, it } from 'vitest';
import { extractUnresolvedWikiLinkTitles, extractWikiLinkTitles, resolveWikiLinks } from './wiki-links';

describe('extractWikiLinkTitles', () => {
  it('extracts titles in order', () => {
    expect(extractWikiLinkTitles('See [[Alpha]] and [[Beta]].')).toEqual(['Alpha', 'Beta']);
  });

  it('trims whitespace and drops empty titles', () => {
    expect(extractWikiLinkTitles('[[  Alpha  ]] [[]] [[   ]] [[Beta]]')).toEqual(['Alpha', 'Beta']);
  });

  it('dedupes case-insensitively and preserves first-seen casing', () => {
    expect(extractWikiLinkTitles('[[Alpha]] [[alpha]] [[ALPHA]] [[Beta]]')).toEqual(['Alpha', 'Beta']);
  });

  it('ignores newlines and brackets inside links', () => {
    expect(extractWikiLinkTitles('[[Line\nBreak]] [[Nested[Link]]')).toEqual([]);
  });

  it('returns an empty list when there are no links', () => {
    expect(extractWikiLinkTitles('No links here')).toEqual([]);
  });
});

describe('resolveWikiLinks', () => {
  const notes = [
    { id: 1, title: 'Alpha' },
    { id: 2, title: 'Beta Note' },
    { id: 3, title: 'Gamma' },
  ];

  it('resolves titles case-insensitively', () => {
    expect(resolveWikiLinks(['alpha', 'BETA NOTE'], notes)).toEqual([
      { id: 1, title: 'Alpha' },
      { id: 2, title: 'Beta Note' },
    ]);
  });

  it('returns canonical note titles and skips unknown titles', () => {
    expect(resolveWikiLinks(['beta note', 'Missing'], notes)).toEqual([{ id: 2, title: 'Beta Note' }]);
  });

  it('skips self-links', () => {
    expect(resolveWikiLinks(['Alpha', 'Beta Note'], notes, 1)).toEqual([{ id: 2, title: 'Beta Note' }]);
  });

  it('dedupes resolved targets', () => {
    expect(resolveWikiLinks(['Alpha', 'alpha'], notes)).toEqual([{ id: 1, title: 'Alpha' }]);
  });
});

describe('extractUnresolvedWikiLinkTitles', () => {
  const notes = [
    { id: 1, title: 'Alpha' },
    { id: 2, title: 'Beta Note' },
  ];

  it('returns mentions that do not match any note, preserving first-seen casing', () => {
    expect(extractUnresolvedWikiLinkTitles('[[Alpha]] [[Missing]] [[missing]] [[BETA NOTE]] [[Other]]', notes)).toEqual(
      ['Missing', 'Other']
    );
  });

  it('resolves titles case-insensitively', () => {
    expect(extractUnresolvedWikiLinkTitles('[[alpha]] [[beta note]]', notes)).toEqual([]);
  });

  it('treats self-links as unresolved', () => {
    expect(extractUnresolvedWikiLinkTitles('[[Alpha]] [[Beta Note]]', notes, 1)).toEqual(['Alpha']);
  });

  it('returns an empty list when there are no mentions', () => {
    expect(extractUnresolvedWikiLinkTitles('No links here', notes)).toEqual([]);
  });
});
