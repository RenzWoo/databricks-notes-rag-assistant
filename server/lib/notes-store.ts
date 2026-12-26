import type { NoteDetail, NoteSummary, Tag, TimeEntry } from '../../shared/types';
import type { NoteRow, NoteSummaryRow, Queryable, TagRow, TimeEntryRow } from './db-types';

export function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapTimeEntry(row: TimeEntryRow): TimeEntry {
  return {
    id: row.id,
    note_id: row.note_id,
    started_at: toIso(row.started_at),
    ended_at: row.ended_at === null ? null : toIso(row.ended_at),
  };
}

export function mapNoteSummaryRow(row: NoteSummaryRow): NoteSummary {
  return {
    id: row.id,
    title: row.title,
    priority: row.priority,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
    tags: row.tags ?? [],
    total_seconds: row.total_seconds ?? 0,
  };
}

export async function getNoteTags(queryable: Queryable, noteId: number): Promise<Tag[]> {
  const { rows } = await queryable.query<TagRow>(
    `SELECT t.id, t.name, t.created_at
     FROM app.tags t
     JOIN app.note_tags nt ON nt.tag_id = t.id
     WHERE nt.note_id = $1
     ORDER BY lower(t.name), t.id`,
    [noteId],
  );

  return rows.map((row) => ({ id: row.id, name: row.name }));
}

export async function getTotalSeconds(queryable: Queryable, noteId: number): Promise<number> {
  const { rows } = await queryable.query<{ total_seconds: number }>(
    `SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at))), 0)::int AS total_seconds
     FROM app.time_entries
     WHERE note_id = $1`,
    [noteId],
  );

  return rows[0]?.total_seconds ?? 0;
}

export async function getNoteDetail(queryable: Queryable, id: number): Promise<NoteDetail | null> {
  const noteResult = await queryable.query<NoteRow>(
    `SELECT id, title, content, priority, created_at, updated_at
     FROM app.notes
     WHERE id = $1`,
    [id],
  );
  const note = noteResult.rows[0];
  if (!note) return null;

  const tags = await getNoteTags(queryable, id);
  const outgoing = await queryable.query<{ id: number; title: string }>(
    `SELECT n.id, n.title
     FROM app.note_links l
     JOIN app.notes n ON n.id = l.target_note_id
     WHERE l.source_note_id = $1
     ORDER BY lower(n.title), n.id`,
    [id],
  );
  const backlinks = await queryable.query<{ id: number; title: string }>(
    `SELECT n.id, n.title
     FROM app.note_links l
     JOIN app.notes n ON n.id = l.source_note_id
     WHERE l.target_note_id = $1
     ORDER BY lower(n.title), n.id`,
    [id],
  );
  const activeEntry = await queryable.query<TimeEntryRow>(
    `SELECT id, note_id, started_at, ended_at
     FROM app.time_entries
     WHERE note_id = $1 AND ended_at IS NULL
     LIMIT 1`,
    [id],
  );
  const totalSeconds = await getTotalSeconds(queryable, id);

  return {
    id: note.id,
    title: note.title,
    content: note.content,
    priority: note.priority,
    created_at: toIso(note.created_at),
    updated_at: toIso(note.updated_at),
    tags,
    total_seconds: totalSeconds,
    outgoing_links: outgoing.rows,
    backlinks: backlinks.rows,
    active_entry: activeEntry.rows[0] ? mapTimeEntry(activeEntry.rows[0]) : null,
  };
}
