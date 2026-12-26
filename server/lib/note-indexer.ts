import type { AppKitWithLakebase } from './db-types';
import { chunkText } from './chunking';
import { generateEmbedding } from './embeddings';
import { replaceNoteEmbeddings } from './rag-store';

export interface IndexableNote {
  id: number;
  title: string;
  content: string;
}

export async function indexNote(
  appkit: AppKitWithLakebase,
  note: IndexableNote,
): Promise<number | null> {
  try {
    if (!note.content.trim()) {
      await replaceNoteEmbeddings(appkit, note.id, []);
      return 0;
    }

    const chunks = chunkText(note.content);
    const rows = [];
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const chunk = chunks[chunkIndex];
      const embedding = await generateEmbedding(`${note.title}\n\n${chunk}`);
      rows.push({ chunkIndex, chunk, embedding });
    }

    await replaceNoteEmbeddings(appkit, note.id, rows);
    return rows.length;
  } catch (err) {
    console.error(`[rag:index] Failed to index note ${note.id}:`, (err as Error).message);
    return null;
  }
}

export async function reindexAllNotes(
  appkit: AppKitWithLakebase,
): Promise<{ notes: number; chunks: number; failed: number }> {
  const { rows } = await appkit.lakebase.query<IndexableNote>(
    'SELECT id, title, content FROM app.notes ORDER BY id',
  );

  let chunks = 0;
  let failed = 0;
  for (const note of rows) {
    const indexed = await indexNote(appkit, note);
    if (indexed === null) {
      failed += 1;
    } else {
      chunks += indexed;
    }
  }

  return { notes: rows.length, chunks, failed };
}
