import type { AppKitWithLakebase, TimeEntryRow } from '../lib/db-types';
import { getTotalSeconds, mapTimeEntry } from '../lib/notes-store';
import { isPgError, parsePositiveIntParam } from '../lib/route-helpers';
import { withTransaction } from '../lib/tx';

export function setupTimerRoutes(appkit: AppKitWithLakebase): void {
  appkit.server.extend((app) => {
    app.post('/api/notes/:id/timer/start', async (req, res) => {
      const noteId = parsePositiveIntParam(req.params.id);
      if (noteId === null) {
        res.status(400).json({ error: 'Invalid note id' });
        return;
      }

      try {
        const result = await withTransaction(appkit, async (client) => {
          const note = await client.query<{ id: number }>('SELECT id FROM app.notes WHERE id = $1', [
            noteId,
          ]);
          if (note.rows.length === 0) return null;

          const inserted = await client.query<TimeEntryRow>(
            `INSERT INTO app.time_entries (note_id)
             VALUES ($1)
             RETURNING id, note_id, started_at, ended_at`,
            [noteId],
          );
          const totalSeconds = await getTotalSeconds(client, noteId);
          return { entry: mapTimeEntry(inserted.rows[0]), total_seconds: totalSeconds };
        });

        if (result === null) {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        res.status(201).json(result);
      } catch (err) {
        if (isPgError(err, '23505')) {
          res.status(409).json({ error: 'A timer is already running for this note' });
          return;
        }
        console.error('[timer:start]', (err as Error).message);
        res.status(500).json({ error: 'Failed to start timer' });
      }
    });

    app.post('/api/notes/:id/timer/stop', async (req, res) => {
      const noteId = parsePositiveIntParam(req.params.id);
      if (noteId === null) {
        res.status(400).json({ error: 'Invalid note id' });
        return;
      }

      try {
        const result = await withTransaction(appkit, async (client) => {
          const note = await client.query<{ id: number }>('SELECT id FROM app.notes WHERE id = $1', [
            noteId,
          ]);
          if (note.rows.length === 0) return { status: 'not_found' as const };

          const stopped = await client.query<TimeEntryRow>(
            `UPDATE app.time_entries
             SET ended_at = NOW()
             WHERE note_id = $1 AND ended_at IS NULL
             RETURNING id, note_id, started_at, ended_at`,
            [noteId],
          );
          if (stopped.rows.length === 0) return { status: 'no_active_timer' as const };

          const totalSeconds = await getTotalSeconds(client, noteId);
          return {
            status: 'ok' as const,
            entry: mapTimeEntry(stopped.rows[0]),
            total_seconds: totalSeconds,
          };
        });

        if (result.status === 'not_found') {
          res.status(404).json({ error: 'Note not found' });
          return;
        }
        if (result.status === 'no_active_timer') {
          res.status(409).json({ error: 'No running timer for this note' });
          return;
        }
        res.json({ entry: result.entry, total_seconds: result.total_seconds });
      } catch (err) {
        console.error('[timer:stop]', (err as Error).message);
        res.status(500).json({ error: 'Failed to stop timer' });
      }
    });
  });
}
