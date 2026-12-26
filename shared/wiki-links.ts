const WIKI_LINK_PATTERN = /\[\[([^[\]\n]+)\]\]/g;

export interface WikiLinkNote {
  id: number;
  title: string;
}

export function titleKey(title: string): string {
  return title.trim().toLowerCase();
}

export function extractWikiLinkTitles(content: string): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];

  for (const match of content.matchAll(WIKI_LINK_PATTERN)) {
    const title = match[1].trim();
    if (!title) continue;

    const key = titleKey(title);
    if (seen.has(key)) continue;

    seen.add(key);
    titles.push(title);
  }

  return titles;
}

export function extractUnresolvedWikiLinkTitles(
  content: string,
  notes: WikiLinkNote[],
  sourceNoteId?: number
): string[] {
  const resolvedKeys = new Set<string>();
  for (const note of notes) {
    if (sourceNoteId !== undefined && note.id === sourceNoteId) continue;
    resolvedKeys.add(titleKey(note.title));
  }

  return extractWikiLinkTitles(content).filter((title) => !resolvedKeys.has(titleKey(title)));
}

export function resolveWikiLinks(titles: string[], notes: WikiLinkNote[], sourceNoteId?: number): WikiLinkNote[] {
  const notesByTitle = new Map<string, WikiLinkNote>();
  for (const note of notes) {
    const key = titleKey(note.title);
    if (!notesByTitle.has(key)) {
      notesByTitle.set(key, note);
    }
  }

  const seenIds = new Set<number>();
  const resolved: WikiLinkNote[] = [];

  for (const title of titles) {
    const note = notesByTitle.get(titleKey(title));
    if (!note) continue;
    if (sourceNoteId !== undefined && note.id === sourceNoteId) continue;
    if (seenIds.has(note.id)) continue;

    seenIds.add(note.id);
    resolved.push({ id: note.id, title: note.title });
  }

  return resolved;
}
