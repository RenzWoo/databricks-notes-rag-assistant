import { AttachTagBody, CreateTagBody } from '../../shared/schemas';
import type { Tag, TagWithCount } from '../../shared/types';
import type { AppKitWithLakebase, Queryable, TagRow, TagWithCountRow } from '../lib/db-types';
import { getNoteTags } from '../lib/notes-store';
import { parsePositiveIntParam, sendValidationError } from '../lib/route-helpers';
import { withTransaction } from '../lib/tx';

const LIST_TAGS_SQL = `
  SELECT t.id, t.name, t.created_at, COUNT(nt.note_id)::int AS note_count
  FROM app.tags t
  LEFT JOIN app.note_tags nt ON nt.tag_id = t.id
  GROUP BY t.id, t.name, t.created_at
  ORDER BY lower(t.name), t.id
`;

async function findOrCreateTag(
  queryable: Queryable,
  name: string,
): Promise<{ tag: Tag; created: boolean }> {
  const inserted = await queryable.query<TagRow>(
    `INSERT INTO app.tags (name)
     VALUES ($1)
     ON CONFLICT (lower(name)) DO NOTHING
     RETURNING id, name, created_at`,
    [name],
  );
  if (inserted.rows.length > 0) {
    const row = inserted.rows[0];
    return { tag: { id: row.id, name: row.name }, created: true };
  }

  const existing = await queryable.query<TagRow>(
    'SELECT id, name, created_at FROM app.tags WHERE lower(name) = lower($1)',
    [name],
  );
  if (existing.rows.length === 0) {
    throw new Error(`Tag "${name}" could not be created or found`);
  }
  const row = existing.rows[0];
  return { tag: { id: row.id, name: row.name }, created: false };
}

export function setupTagsRoutes(appkit: AppKitWithLakebase): void {
  appkit.server.extend((app) => {
    app.get('/api/tags', async (_req, res) => {
      try {
        const { rows } = await appkit.lakebase.query<TagWithCountRow>(LIST_TAGS_SQL);
        const tags: TagWithCount[] = rows.map((row) => ({
          id: row.id,
          name: row.name,
          note_count: row.note_count,
        }));
        res.json(tags);
      } catch (err) {
        console.error('[tags:list]', (err as Error).message);
        res.status(500).json({ error: 'Failed to list tags' });
      }
    });

    app.post('/api/tags', async (req, res) => {
      const parsed = CreateTagBody.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
      }

      try {
        const { tag, created } = await findOrCreateTag(appkit.lakebase, parsed.data.name);
        res.status(created ? 201 : 200).json(tag);
      } catch (err) {
        console.error('[tags:create]', (err as Error).message);
        res.status(500).json({ error: 'Failed to create tag' });
      }
    });

    app.post('/api/notes/:id/tags', async (req, res) => {
      const noteId = parsePositiveIntParam(req.params.id);
      if (noteId === null) {
        res.status(400).json({ error: 'Invalid note id' });
        return;
      }

      const parsed = AttachTagBody.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
      }

      try {
        const tags = await withTransaction(appkit, async (client) => {
          const note = await client.query<{ id: number }>('SELECT id FROM app.notes WHERE id = $1', [
            noteId,
          ]);
          if (note.rows.length === 0) return null;

          const { tag } = await findOrCreateTag(client, parsed.data.name);
          await client.query(
            `INSERT INTO app.note_tags (note_id, tag_id)
             VALUES ($1, $2)
             ON CONFLICT DO NOTHING`,
            [noteId, tag.id],
          );
          return getNoteTags(client, noteId);
        });

        if (tags === null) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        res.json(tags);
      } catch (err) {
        console.error('[tags:attach]', (err as Error).message);
        res.status(500).json({ error: 'Failed to attach tag' });
      }
    });

    app.delete('/api/notes/:id/tags/:tagId', async (req, res) => {
      const noteId = parsePositiveIntParam(req.params.id);
      const tagId = parsePositiveIntParam(req.params.tagId);
      if (noteId === null || tagId === null) {
        res.status(400).json({ error: 'Invalid id' });
        return;
      }

      try {
        const tags = await withTransaction(appkit, async (client) => {
          const removed = await client.query<{ tag_id: number }>(
            `DELETE FROM app.note_tags
             WHERE note_id = $1 AND tag_id = $2
             RETURNING tag_id`,
            [noteId, tagId],
          );
          if (removed.rows.length === 0) return null;
          return getNoteTags(client, noteId);
        });

        if (tags === null) {
          res.status(404).json({ error: 'Note or tag attachment not found' });
          return;
        }
        res.json(tags);
      } catch (err) {
        console.error('[tags:detach]', (err as Error).message);
        res.status(500).json({ error: 'Failed to detach tag' });
      }
    });
  });
}
