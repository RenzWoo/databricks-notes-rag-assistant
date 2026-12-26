import type { PoolClient } from 'pg';
import type { AppKitWithLakebase } from './db-types';

async function rollbackQuietly(client: PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // Ignore rollback failures so the original error is preserved.
  }
}

export async function withTransaction<T>(
  appkit: AppKitWithLakebase,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await appkit.lakebase.pool.connect();

  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await rollbackQuietly(client);
    throw err;
  } finally {
    client.release();
  }
}
