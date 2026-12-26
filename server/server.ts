import { createApp, lakebase, server } from '@databricks/appkit';
import { setupChatTables } from './lib/chat-store';
import { countEmbeddings, setupRagTables } from './lib/rag-store';
import { setupNotesSchema } from './lib/schema';
import { reindexAllNotes } from './lib/note-indexer';
import { setupChatPersistenceRoutes } from './routes/chat-persistence-routes';
import { setupChatRoutes } from './routes/chat-routes';
import { setupNotesRoutes } from './routes/notes-routes';
import { setupRagRoutes } from './routes/rag-routes';
import { setupTagsRoutes } from './routes/tags-routes';
import { setupTimerRoutes } from './routes/timer-routes';

createApp({
  plugins: [
    lakebase(),
    server(),
  ],
  async onPluginsReady(appkit) {
    try {
      await setupNotesSchema(appkit);
    } catch (err) {
      const error = err as Error & { code?: string };
      console.warn('[notes] Database setup failed:', error.message);
      if (error.code === '42501') {
        console.warn(
          '[notes] Permission denied. Ensure the app service principal owns the app schema or has CREATE on it.',
        );
      }
      console.warn('[notes] Routes will be registered but may return errors');
    }

    let ragAvailable = false;
    try {
      await setupRagTables(appkit);
      ragAvailable = true;

      const notesCount = await appkit.lakebase.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM app.notes',
      );
      const noteCount = notesCount.rows[0]?.count ?? 0;
      const embeddingCount = await countEmbeddings(appkit);
      if (noteCount > 0 && embeddingCount === 0) {
        console.log(`[rag] No embeddings found for ${noteCount} notes; starting background backfill`);
        void reindexAllNotes(appkit)
          .then((result) => {
            console.log(
              `[rag] Backfill complete: ${result.notes} notes, ${result.chunks} chunks, ${result.failed} failed`,
            );
          })
          .catch((err: unknown) => {
            console.warn('[rag] Backfill failed:', (err as Error).message);
          });
      }
    } catch (err) {
      console.warn('[rag] Setup failed:', (err as Error).message);
      console.warn('[rag] Chat and reindex routes will return 503 until pgvector setup succeeds');
    }

    let chatAvailable = false;
    try {
      await setupChatTables(appkit);
      chatAvailable = true;
    } catch (err) {
      console.warn('[chat] Setup failed:', (err as Error).message);
      console.warn('[chat] Chat routes will return 503 until chat tables setup succeeds');
    }

    setupNotesRoutes(appkit);
    setupTagsRoutes(appkit);
    setupTimerRoutes(appkit);
    setupChatRoutes(appkit, {
      isRagAvailable: () => ragAvailable,
      isChatAvailable: () => chatAvailable,
    });
    setupChatPersistenceRoutes(appkit, { isChatAvailable: () => chatAvailable });
    setupRagRoutes(appkit, { isRagAvailable: () => ragAvailable });
  },
}).catch(console.error);
