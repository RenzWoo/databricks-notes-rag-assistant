import type { Request, Response } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../lib/auth';
import {
  appendMessage,
  createChat,
  deleteChat,
  getChatForUser,
  getChatMessages,
  listChats,
} from '../lib/chat-store';
import type { AppKitWithLakebase } from '../lib/db-types';

export interface ChatPersistenceRouteOptions {
  isChatAvailable: () => boolean;
}

const ChatId = z.guid();

function parseChatId(req: Request, res: Response): string | null {
  const parsed = ChatId.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat id' });
    return null;
  }
  return parsed.data;
}

const CreateChatBody = z.object({ title: z.string().max(200).optional() });
const SourceSchema = z.looseObject({
  index: z.number().int().positive(),
  noteId: z.number().int().positive(),
  title: z.string(),
  content: z.string(),
  similarity: z.number(),
});
const AppendMessageBody = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(20000),
  sources: z.array(SourceSchema).max(50).optional(),
});

const CHAT_UNAVAILABLE_ERROR =
  'RAG is unavailable: chat storage setup failed. Check server logs for details.';

export function setupChatPersistenceRoutes(
  appkit: AppKitWithLakebase,
  options: ChatPersistenceRouteOptions,
): void {
  appkit.server.extend((app) => {
    app.get('/api/chats', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;
      if (!options.isChatAvailable()) {
        res.status(503).json({ error: CHAT_UNAVAILABLE_ERROR });
        return;
      }
      try {
        const chats = await listChats(appkit, userId);
        res.json(chats);
      } catch (err) {
        console.error('[chats:list]', (err as Error).message);
        res.status(500).json({ error: 'Failed to list chats' });
      }
    });

    app.post('/api/chats', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;
      if (!options.isChatAvailable()) {
        res.status(503).json({ error: CHAT_UNAVAILABLE_ERROR });
        return;
      }
      const parsed = CreateChatBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid chat' });
        return;
      }
      try {
        const { title } = parsed.data;
        const chat = await createChat(appkit, { userId, title: title || 'New Chat' });
        res.status(201).json(chat);
      } catch (err) {
        console.error('[chats:create]', (err as Error).message);
        res.status(500).json({ error: 'Failed to create chat' });
      }
    });

    app.get('/api/chats/:id/messages', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;
      const chatId = parseChatId(req, res);
      if (!chatId) return;
      if (!options.isChatAvailable()) {
        res.status(503).json({ error: CHAT_UNAVAILABLE_ERROR });
        return;
      }
      try {
        const chat = await getChatForUser(appkit, chatId, userId);
        if (!chat) {
          res.status(404).json({ error: 'Chat not found' });
          return;
        }
        const messages = await getChatMessages(appkit, chatId, userId);
        res.json(messages);
      } catch (err) {
        console.error('[chats:messages]', (err as Error).message);
        res.status(500).json({ error: 'Failed to load messages' });
      }
    });

    app.delete('/api/chats/:id', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;
      const chatId = parseChatId(req, res);
      if (!chatId) return;
      if (!options.isChatAvailable()) {
        res.status(503).json({ error: CHAT_UNAVAILABLE_ERROR });
        return;
      }
      try {
        const deleted = await deleteChat(appkit, chatId, userId);
        if (!deleted) {
          res.status(404).json({ error: 'Chat not found' });
          return;
        }
        res.status(204).end();
      } catch (err) {
        console.error('[chats:delete]', (err as Error).message);
        res.status(500).json({ error: 'Failed to delete chat' });
      }
    });

    app.post('/api/chats/:id/messages', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;
      const chatId = parseChatId(req, res);
      if (!chatId) return;
      if (!options.isChatAvailable()) {
        res.status(503).json({ error: CHAT_UNAVAILABLE_ERROR });
        return;
      }
      const parsed = AppendMessageBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid message' });
        return;
      }
      try {
        const chat = await getChatForUser(appkit, chatId, userId);
        if (!chat) {
          res.status(404).json({ error: 'Chat not found' });
          return;
        }
        const { role, content, sources } = parsed.data;
        const message = await appendMessage(appkit, {
          chatId,
          userId,
          role,
          content,
          sources,
        });
        res.status(201).json(message);
      } catch (err) {
        console.error('[chats:save-message]', (err as Error).message);
        res.status(500).json({ error: 'Failed to save message' });
      }
    });
  });
}
