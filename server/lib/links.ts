import type { PoolClient } from 'pg';
import { extractWikiLinkTitles, resolveWikiLinks, type WikiLinkNote } from '../../shared/wiki-links';

export type LinkSourceNote = {
  id: number;
  title: string;
  content: string;
};

export type ComputedLink = {
  source_note_id: number;
  target_note_id: number;
};

export function computeLinks(notes: LinkSourceNote[]): ComputedLink[] {
  const linkNotes: WikiLinkNote[] = notes.map(({ id, title }) => ({ id, title }));
  const links: ComputedLink[] = [];

  for (const note of notes) {
    const titles = extractWikiLinkTitles(note.content);
    for (const target of resolveWikiLinks(titles, linkNotes, note.id)) {
      links.push({ source_note_id: note.id, target_note_id: target.id });
    }
  }

  return links;
}

export async function rebuildNoteLinks(client: PoolClient): Promise<void> {
  const { rows } = await client.query<LinkSourceNote>('SELECT id, title, content FROM app.notes');
  const links = computeLinks(rows);

  await client.query('DELETE FROM app.note_links');
  if (links.length === 0) return;

  const values: number[] = [];
  const placeholders: string[] = [];
  links.forEach((link, index) => {
    values.push(link.source_note_id, link.target_note_id);
    placeholders.push(`($${index * 2 + 1}, $${index * 2 + 2})`);
  });

  await client.query(
    `INSERT INTO app.note_links (source_note_id, target_note_id)
     VALUES ${placeholders.join(', ')}
     ON CONFLICT DO NOTHING`,
    values,
  );
}
