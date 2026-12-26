import type { AppKitWithLakebase } from './db-types';

export interface RagSource {
  index: number;
  noteId: number;
  title: string;
  content: string;
  similarity: number;
}

export interface ChatRow {
  id: string;
  user_id: string;
  title: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ChatMessageRow {
  id: string;
  chat_id: string;
  role: string;
  content: string;
  sources: RagSource[];
  created_at: Date | string;
}

export async function setupChatTables(appkit: AppKitWithLakebase): Promise<void> {
  await appkit.lakebase.query('CREATE SCHEMA IF NOT EXISTS chat');
  await appkit.lakebase.query(`
    CREATE TABLE IF NOT EXISTS chat.chats (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await appkit.lakebase.query(`
    CREATE TABLE IF NOT EXISTS chat.messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      chat_id UUID NOT NULL REFERENCES chat.chats(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
      content TEXT NOT NULL,
      sources JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await appkit.lakebase.query(
    `ALTER TABLE chat.messages ADD COLUMN IF NOT EXISTS sources JSONB NOT NULL DEFAULT '[]'`,
  );
  try {
    await appkit.lakebase.query(`
      CREATE INDEX IF NOT EXISTS idx_messages_chat_id_created_at
        ON chat.messages(chat_id, created_at)
    `);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '42501') {
      console.log('[chat] Skipping index creation — table owned by another identity');
    } else {
      throw err;
    }
  }
}

export async function listChats(appkit: AppKitWithLakebase, userId: string): Promise<ChatRow[]> {
  const { rows } = await appkit.lakebase.query<ChatRow>(
    `SELECT id, user_id, title, created_at, updated_at
     FROM chat.chats
     WHERE user_id = $1
     ORDER BY updated_at DESC`,
    [userId],
  );
  return rows;
}

export async function createChat(
  appkit: AppKitWithLakebase,
  input: { userId: string; title: string },
): Promise<ChatRow> {
  const { rows } = await appkit.lakebase.query<ChatRow>(
    `INSERT INTO chat.chats (user_id, title)
     VALUES ($1, $2)
     RETURNING id, user_id, title, created_at, updated_at`,
    [input.userId, input.title],
  );
  return rows[0];
}

export async function getChatForUser(
  appkit: AppKitWithLakebase,
  chatId: string,
  userId: string,
): Promise<ChatRow | null> {
  const { rows } = await appkit.lakebase.query<ChatRow>(
    `SELECT id, user_id, title, created_at, updated_at
     FROM chat.chats
     WHERE id = $1 AND user_id = $2`,
    [chatId, userId],
  );
  return rows[0] ?? null;
}

export async function getChatMessages(
  appkit: AppKitWithLakebase,
  chatId: string,
  userId: string,
): Promise<ChatMessageRow[]> {
  const { rows } = await appkit.lakebase.query<ChatMessageRow>(
    `SELECT m.id, m.chat_id, m.role, m.content, m.sources, m.created_at
     FROM chat.messages m
     JOIN chat.chats c ON c.id = m.chat_id
     WHERE m.chat_id = $1 AND c.user_id = $2
     ORDER BY m.created_at ASC`,
    [chatId, userId],
  );
  return rows;
}

export async function deleteChat(
  appkit: AppKitWithLakebase,
  chatId: string,
  userId: string,
): Promise<boolean> {
  const { rows } = await appkit.lakebase.query<{ id: string }>(
    `DELETE FROM chat.chats WHERE id = $1 AND user_id = $2 RETURNING id`,
    [chatId, userId],
  );
  return rows.length > 0;
}

export async function appendMessage(
  appkit: AppKitWithLakebase,
  input: {
    chatId: string;
    userId: string;
    role: string;
    content: string;
    sources?: RagSource[];
  },
): Promise<ChatMessageRow> {
  const { rows } = await appkit.lakebase.query<ChatMessageRow>(
    `INSERT INTO chat.messages (chat_id, role, content, sources)
     SELECT $1, $2, $3, $4::jsonb
     WHERE EXISTS (SELECT 1 FROM chat.chats WHERE id = $1 AND user_id = $5)
     RETURNING id, chat_id, role, content, sources, created_at`,
    [input.chatId, input.role, input.content, JSON.stringify(input.sources ?? []), input.userId],
  );
  if (rows.length === 0) {
    throw new Error(`Chat ${input.chatId} not found or not owned by user`);
  }
  await appkit.lakebase.query(`UPDATE chat.chats SET updated_at = NOW() WHERE id = $1`, [
    input.chatId,
  ]);
  return rows[0];
}
