import type { PoolClient } from 'pg';
import type { AppKitWithLakebase, Queryable } from './db-types';

export const EMBEDDING_DIMENSIONS = 1024;

export interface RagChunkRow {
  note_id: number;
  title: string;
  chunk_index: number;
  chunk: string;
  similarity: number;
}

export interface NoteEmbeddingInput {
  chunkIndex: number;
  chunk: string;
  embedding: number[];
}

const VECTOR_SCHEMA_SQL = `
  SELECT quote_ident(n.nspname) AS schema,
         has_schema_privilege(n.oid, 'USAGE') AS usable
  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'vector'
`;

let vectorSchema = 'public';

async function resolveVectorSchema(appkit: Queryable): Promise<string> {
  const { rows } = await appkit.query<{ schema: string; usable: boolean }>(VECTOR_SCHEMA_SQL);
  if (rows.length === 0) {
    throw new Error(
      '[rag] The pgvector extension is not installed and this app could not create it. ' +
        'Run `CREATE EXTENSION vector SCHEMA public;` in the Lakebase database as a role that can.',
    );
  }

  const { schema, usable } = rows[0];
  if (!usable) {
    throw new Error(
      `[rag] pgvector is installed in schema ${schema}, which this app's role cannot use. ` +
        `Grant access (\`GRANT USAGE ON SCHEMA ${schema} TO <app service principal>;\`) ` +
        'or reinstall pgvector in `public`.',
    );
  }

  return schema;
}

export async function setupRagTables(appkit: AppKitWithLakebase): Promise<void> {
  try {
    await appkit.lakebase.query('CREATE EXTENSION IF NOT EXISTS vector');
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '42501') {
      console.log('[rag] Skipping extension creation — insufficient privileges (likely already exists)');
    } else {
      throw err;
    }
  }

  vectorSchema = await resolveVectorSchema(appkit.lakebase);

  await appkit.lakebase.query(`
    CREATE TABLE IF NOT EXISTS app.note_embeddings (
      note_id INTEGER NOT NULL REFERENCES app.notes(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      chunk TEXT NOT NULL,
      embedding ${vectorSchema}.vector(${EMBEDDING_DIMENSIONS}) NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (note_id, chunk_index)
    )
  `);

  console.log(`[rag] Schema ready (app.note_embeddings, vector schema ${vectorSchema})`);
}

export async function replaceNoteEmbeddings(
  appkit: AppKitWithLakebase,
  noteId: number,
  rows: NoteEmbeddingInput[],
): Promise<void> {
  const client: PoolClient = await appkit.lakebase.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM app.note_embeddings WHERE note_id = $1', [noteId]);
    for (const row of rows) {
      await client.query(
        `INSERT INTO app.note_embeddings (note_id, chunk_index, chunk, embedding)
         VALUES ($1, $2, $3, $4::${vectorSchema}.vector)`,
        [noteId, row.chunkIndex, row.chunk, JSON.stringify(row.embedding)],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback failures so the original error is preserved.
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function retrieveSimilar(
  appkit: AppKitWithLakebase,
  queryEmbedding: number[],
  limit = 5,
): Promise<RagChunkRow[]> {
  const { rows } = await appkit.lakebase.query<RagChunkRow>(
    `SELECT e.note_id, n.title, e.chunk_index, e.chunk,
            1 - (e.embedding OPERATOR(${vectorSchema}.<=>) $1::${vectorSchema}.vector) AS similarity
     FROM app.note_embeddings e
     JOIN app.notes n ON n.id = e.note_id
     WHERE e.embedding IS NOT NULL
     ORDER BY e.embedding OPERATOR(${vectorSchema}.<=>) $1::${vectorSchema}.vector
     LIMIT $2`,
    [JSON.stringify(queryEmbedding), limit],
  );
  return rows;
}

export async function countEmbeddings(appkit: AppKitWithLakebase): Promise<number> {
  const { rows } = await appkit.lakebase.query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM app.note_embeddings',
  );
  return rows[0]?.count ?? 0;
}
