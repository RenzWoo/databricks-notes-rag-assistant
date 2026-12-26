import { createOpenAI } from '@ai-sdk/openai';
import { streamText, createUIMessageStream, pipeUIMessageStreamToResponse } from 'ai';
import { z } from 'zod';
import { authenticateUser } from '../lib/auth';
import { appendMessage, getChatForUser, type RagSource } from '../lib/chat-store';
import { getDatabricksToken, servingEndpointsBaseUrl } from '../lib/databricks-auth';
import type { AppKitWithLakebase } from '../lib/db-types';
import { generateEmbedding } from '../lib/embeddings';
import { retrieveSimilar } from '../lib/rag-store';

export interface ChatRouteOptions {
  isRagAvailable: () => boolean;
  isChatAvailable: () => boolean;
}

const MAX_HISTORY_MESSAGES = 200;
const MAX_TEXT_LENGTH = 20000;

interface ChatErrorDetails {
  name?: string;
  message?: string;
  url?: string;
  statusCode?: number;
  responseBody?: string;
  data?: unknown;
}

function logChatError(context: string, error: unknown): void {
  const details: ChatErrorDetails[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    if (seen.has(current)) break;
    seen.add(current);
    const record = current as {
      name?: string;
      message?: string;
      url?: string;
      statusCode?: number;
      responseBody?: string;
      data?: unknown;
      lastError?: unknown;
      cause?: unknown;
    };
    details.push({
      name: record.name,
      message: record.message,
      url: record.url,
      statusCode: record.statusCode,
      responseBody: record.responseBody,
      data: record.data,
    });
    current = record.lastError ?? record.cause;
  }
  console.error(`[chat] ${context}:`, JSON.stringify(details));
}

const ChatRequest = z.object({
  chatId: z.guid(),
  messages: z
    .array(
      z.looseObject({
        role: z.enum(['user', 'assistant']),
        parts: z
          .array(z.looseObject({ type: z.string().max(100), text: z.string().optional() }))
          .max(100),
      }),
    )
    .min(1),
});

export function setupChatRoutes(appkit: AppKitWithLakebase, options: ChatRouteOptions): void {
  appkit.server.extend((app) => {
    app.post('/api/chat', async (req, res) => {
      const userId = authenticateUser(req, res);
      if (!userId) return;

      if (!options.isRagAvailable()) {
        res.status(503).json({
          error: 'RAG is unavailable: pgvector setup failed. Check server logs for details.',
        });
        return;
      }
      if (!options.isChatAvailable()) {
        res.status(503).json({
          error: 'RAG is unavailable: chat storage setup failed. Check server logs for details.',
        });
        return;
      }

      const parsed = ChatRequest.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid chat request' });
        return;
      }
      const { chatId } = parsed.data;

      const lastUserRequestMsg = parsed.data.messages.filter((m) => m.role === 'user').pop();
      const lastUserTextLength = (lastUserRequestMsg?.parts ?? [])
        .filter((p) => p.type === 'text')
        .reduce((total, p) => total + (p.text?.length ?? 0), 0);
      if (lastUserTextLength > MAX_TEXT_LENGTH) {
        res.status(400).json({ error: 'Message too long' });
        return;
      }
      const messages = parsed.data.messages.slice(-MAX_HISTORY_MESSAGES);

      const coreMessages = messages.map((m) => ({
        role: m.role,
        content: m.parts
          .filter((p) => p.type === 'text')
          .map((p) => (p.text ?? '').slice(0, MAX_TEXT_LENGTH))
          .join(''),
      }));

      try {
        const chat = await getChatForUser(appkit, chatId, userId);
        if (!chat) {
          res.status(404).json({ error: 'Chat not found' });
          return;
        }

        const lastUserMsg = coreMessages.filter((m) => m.role === 'user').pop();
        if (lastUserMsg) {
          await appendMessage(appkit, {
            chatId,
            userId,
            role: 'user',
            content: lastUserMsg.content,
          });
        }

        let sources: RagSource[] = [];
        let contextPrefix = '';
        if (lastUserMsg) {
          const embedding = await generateEmbedding(lastUserMsg.content);
          const similar = await retrieveSimilar(appkit, embedding, 5);
          sources = similar.map((row, index) => ({
            index: index + 1,
            noteId: row.note_id,
            title: row.title,
            content: row.chunk,
            similarity: row.similarity,
          }));
          if (sources.length > 0) {
            contextPrefix =
              'Use the following context to inform your answer. If not relevant, say so.\n\n' +
              sources.map((source) => `[${source.index}] ${source.content}`).join('\n\n');
          }
        }

        const augmented = [
          ...(contextPrefix ? [{ role: 'system' as const, content: contextPrefix }] : []),
          ...coreMessages,
        ];

        const token = await getDatabricksToken();
        const endpoint = process.env.DATABRICKS_ENDPOINT || 'databricks-qwen3-next-80b-a3b-instruct';
        const databricks = createOpenAI({
          baseURL: await servingEndpointsBaseUrl(),
          apiKey: token,
        });

        const stream = createUIMessageStream({
          execute: ({ writer }) => {
            if (sources.length > 0) {
              writer.write({ type: 'data-sources', data: sources, transient: false });
            }
            const result = streamText({
              model: databricks.chat(endpoint),
              messages: augmented,
              maxOutputTokens: 1000,
              onError: ({ error }) => {
                logChatError('model request failed', error);
              },
              onFinish: async ({ text }) => {
                await appendMessage(appkit, {
                  chatId,
                  userId,
                  role: 'assistant',
                  content: text,
                  sources,
                });
              },
            });
            writer.merge(result.toUIMessageStream());
          },
        });

        await pipeUIMessageStreamToResponse({ stream, response: res });
      } catch (err) {
        logChatError('request failed', err);
        if (!res.headersSent) res.status(502).json({ error: 'Chat request failed' });
      }
    });
  });
}
