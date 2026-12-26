import { describe, expect, it } from 'vitest';
import { chunkText } from './chunking';

describe('chunkText', () => {
  it('returns no chunks for empty or whitespace-only text', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n  ')).toEqual([]);
  });

  it('keeps short paragraphs separate when they exceed maxLen together', () => {
    expect(chunkText('alpha\n\nbeta', 8)).toEqual(['alpha', 'beta']);
  });

  it('merges short paragraphs up to maxLen', () => {
    expect(chunkText('alpha\n\nbeta\n\ngamma', 12)).toEqual(['alpha\n\nbeta', 'gamma']);
  });

  it('hard-splits a paragraph longer than maxLen', () => {
    expect(chunkText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('drops empty paragraphs and trims whitespace', () => {
    expect(chunkText('  first  \n\n\n\n  second  ')).toEqual(['first\n\nsecond']);
  });
});
