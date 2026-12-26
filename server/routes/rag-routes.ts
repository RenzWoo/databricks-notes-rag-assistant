import { authenticateUser } from '../lib/auth';
import type { AppKitWithLakebase } from '../lib/db-types';
import { reindexAllNotes } from '../lib/note-indexer';

export interface RagRouteOptions {
  isRagAvailable: () => boolean;
}

export function setupRagRoutes(appkit: AppKitWithLakebase, options: RagRouteOptions): void {
  appkit.server.extend((app) => {
    app.post('/api/rag/reindex', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;

      if (!options.isRagAvailable()) {
        res.status(503).json({
          error: 'RAG is unavailable: pgvector setup failed. Check server logs for details.',
        });
        return;
      }

      try {
        const result = await reindexAllNotes(appkit);
        console.log(
          `[rag] Reindex requested by ${userId}: ${result.notes} notes, ${result.chunks} chunks, ${result.failed} failed`,
        );
        res.json(result);
      } catch (err) {
        console.error('[rag:reindex]', (err as Error).message);
        res.status(500).json({ error: 'Failed to reindex notes' });
      }
    });
  });
}
