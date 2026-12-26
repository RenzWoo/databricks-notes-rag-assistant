import { getWorkspaceClient } from '@databricks/appkit';

const workspaceClient = getWorkspaceClient({});
const EMBEDDING_DIMENSIONS = 1024;

export async function generateEmbedding(text: string): Promise<number[]> {
  const endpoint = process.env.DATABRICKS_EMBEDDING_ENDPOINT || 'databricks-gte-large-en';
  const result = await workspaceClient.servingEndpoints.query({
    name: endpoint,
    input: text,
  });

  const embedding = result.data?.[0]?.embedding;
  if (
    !Array.isArray(embedding) ||
    embedding.length !== EMBEDDING_DIMENSIONS ||
    !embedding.every((value) => typeof value === 'number' && Number.isFinite(value))
  ) {
    throw new Error(
      `[rag] Embedding endpoint ${endpoint} did not return an array of ${EMBEDDING_DIMENSIONS} numbers`,
    );
  }

  return embedding;
}
