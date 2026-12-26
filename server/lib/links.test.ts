import { describe, expect, it } from 'vitest';
import { computeLinks } from './links';

describe('computeLinks', () => {
  it('resolves wiki links case-insensitively to target ids', () => {
    const links = computeLinks([
      { id: 1, title: 'Source', content: 'See [[target]] and [[Other Note]].' },
      { id: 2, title: 'Target', content: '' },
      { id: 3, title: 'Other Note', content: '' },
    ]);

    expect(links).toEqual([
      { source_note_id: 1, target_note_id: 2 },
      { source_note_id: 1, target_note_id: 3 },
    ]);
  });

  it('ignores unknown titles and self-links', () => {
    const links = computeLinks([
      { id: 1, title: 'Alpha', content: '[[Alpha]] [[Missing]]' },
      { id: 2, title: 'Beta', content: '[[alpha]]' },
    ]);

    expect(links).toEqual([{ source_note_id: 2, target_note_id: 1 }]);
  });

  it('dedupes repeated links', () => {
    const links = computeLinks([
      { id: 1, title: 'Alpha', content: '[[Beta]] [[beta]] [[Beta]]' },
      { id: 2, title: 'Beta', content: '' },
    ]);

    expect(links).toEqual([{ source_note_id: 1, target_note_id: 2 }]);
  });

  it('returns no links when there are no notes', () => {
    expect(computeLinks([])).toEqual([]);
  });
});
