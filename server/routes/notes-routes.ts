import { CreateNoteBody, UpdateNoteBody } from '../../shared/schemas';
import type { NoteSummary } from '../../shared/types';
import type { AppKitWithLakebase, NoteSummaryRow } from '../lib/db-types';
import { rebuildNoteLinks } from '../lib/links';
import { indexNote } from '../lib/note-indexer';
import { getNoteDetail, mapNoteSummaryRow } from '../lib/notes-store';
import { isPgError, parsePositiveIntParam, sendValidationError } from '../lib/route-helpers';
import { withTransaction } from '../lib/tx';

const LIST_NOTES_SQL = `
  SELECT
    n.id,
    n.title,
    n.priority,
    n.created_at,
    n.updated_at,
    COALESCE(
      (
        SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY lower(t.name), t.id)
        FROM app.note_tags nt
        JOIN app.tags t ON t.id = nt.tag_id
        WHERE nt.note_id = n.id
      ),
      '[]'::json
    ) AS tags,
    COALESCE(
      (
        SELECT SUM(EXTRACT(EPOCH FROM (COALESCE(te.ended_at, NOW()) - te.started_at)))::int
        FROM app.time_entries te
        WHERE te.note_id = n.id
      ),
      0
    ) AS total_seconds
  FROM app.notes n
  WHERE (
    $1::text IS NULL
    OR EXISTS (
      SELECT 1
      FROM app.note_tags nt
      JOIN app.tags t ON t.id = nt.tag_id
      WHERE nt.note_id = n.id AND lower(t.name) = lower($1)
    )
  )
  ORDER BY n.updated_at DESC, n.id DESC
`;

export function setupNotesRoutes(appkit: AppKitWithLakebase): void {
  appkit.server.extend((app) => {
    app.get('/api/notes', async (req, res) => {
      try {
        const rawTag = req.query.tag;
        const tag = typeof rawTag === 'string' && rawTag.trim() ? rawTag.trim() : null;
        const { rows } = await appkit.lakebase.query<NoteSummaryRow>(LIST_NOTES_SQL, [tag]);
        const notes: NoteSummary[] = rows.map(mapNoteSummaryRow);
        res.json(notes);
      } catch (err) {
        console.error('[notes:list]', (err as Error).message);
        res.status(500).json({ error: 'Failed to list notes' });
      }
    });

    app.post('/api/notes', async (req, res) => {
      const parsed = CreateNoteBody.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
      }

      const { title, content = '', priority = 'medium' } = parsed.data;

      try {
        const detail = await withTransaction(appkit, async (client) => {
          const inserted = await client.query<{ id: number }>(
            'INSERT INTO app.notes (title, content, priority) VALUES ($1, $2, $3) RETURNING id',
            [title, content, priority],
          );
          await rebuildNoteLinks(client);
          return getNoteDetail(client, inserted.rows[0].id);
        });
        if (detail) await indexNote(appkit, detail);
        res.status(201).json(detail);
      } catch (err) {
        if (isPgError(err, '23505')) {
          res.status(409).json({ error: `A note titled "${title}" already exists` });
          return;
        }
        console.error('[notes:create]', (err as Error).message);
        res.status(500).json({ error: 'Failed to create note' });
      }
    });

    app.get('/api/notes/:id', async (req, res) => {
      const id = parsePositiveIntParam(req.params.id);
      if (id === null) {
        res.status(400).json({ error: 'Invalid note id' });
        return;
      }

      try {
        const note = await getNoteDetail(appkit.lakebase, id);
        if (!note) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        res.json(note);
      } catch (err) {
        console.error('[notes:get]', (err as Error).message);
        res.status(500).json({ error: 'Failed to load note' });
      }
    });

    app.patch('/api/notes/:id', async (req, res) => {
      const id = parsePositiveIntParam(req.params.id);
      if (id === null) {
        res.status(400).json({ error: 'Invalid note id' });
        return;
      }

      const parsed = UpdateNoteBody.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
      }

      const { title, content, priority } = parsed.data;
      const assignments: string[] = [];
      const values: unknown[] = [];

      if (title !== undefined) {
        values.push(title);
        assignments.push(`title = $${values.length}`);
      }
      if (content !== undefined) {
        values.push(content);
        assignments.push(`content = $${values.length}`);
      }
      if (priority !== undefined) {
        values.push(priority);
        assignments.push(`priority = $${values.length}`);
      }

      if (assignments.length === 0) {
        res.status(400).json({ error: 'At least one of title, content, or priority is required' });
        return;
      }

      values.push(id);
      const sql = `UPDATE app.notes SET ${assignments.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING id`;

      try {
        const result = await withTransaction(appkit, async (client) => {
          const existing = await client.query<{ title: string; content: string }>(
            'SELECT title, content FROM app.notes WHERE id = $1 FOR UPDATE',
            [id],
          );
          if (existing.rows.length === 0) return null;

          const updated = await client.query<{ id: number }>(sql, values);
          if (updated.rows.length === 0) return null;
          await rebuildNoteLinks(client);
          const detail = await getNoteDetail(client, id);
          if (detail === null) return null;

          const titleChanged =
            title !== undefined && title !== existing.rows[0].title;
          const contentChanged =
            content !== undefined && content !== existing.rows[0].content;
          return { detail, shouldIndex: titleChanged || contentChanged };
        });

        if (result === null) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        if (result.shouldIndex) await indexNote(appkit, result.detail);
        res.json(result.detail);
      } catch (err) {
        if (isPgError(err, '23505')) {
          res.status(409).json({ error: 'A note with this title already exists' });
          return;
        }
        console.error('[notes:update]', (err as Error).message);
        res.status(500).json({ error: 'Failed to update note' });
      }
    });

    app.delete('/api/notes/:id', async (req, res) => {
      const id = parsePositiveIntParam(req.params.id);
      if (id === null) {
        res.status(400).json({ error: 'Invalid note id' });
        return;
      }

      try {
        const deleted = await withTransaction(appkit, async (client) => {
          const result = await client.query<{ id: number }>(
            'DELETE FROM app.notes WHERE id = $1 RETURNING id',
            [id],
          );
          if (result.rows.length === 0) return false;
          await rebuildNoteLinks(client);
          return true;
        });

        if (!deleted) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        res.status(204).send();
      } catch (err) {
        console.error('[notes:delete]', (err as Error).message);
        res.status(500).json({ error: 'Failed to delete note' });
      }
    });
  });
}
