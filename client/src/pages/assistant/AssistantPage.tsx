import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import {
  Streamdown,
  defaultRehypePlugins,
  defaultUrlTransform,
  type StreamdownProps,
  type UrlTransform,
} from 'streamdown';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Skeleton,
  Textarea,
} from '@databricks/appkit-ui/react';
import {
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  RefreshCw,
  SendHorizontal,
  Trash2,
} from 'lucide-react';
import { apiDelete, apiGet, apiPost, getErrorMessage } from '@/lib/api';
import type { Chat, PersistedChatMessage, RagSource, ReindexResult } from '@/lib/chat-types';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { SourcesDisplay } from '@/components/assistant/SourcesDisplay';

const MAX_INPUT_LENGTH = 10000;
const MAX_HISTORY_MESSAGES = 200;
const TITLE_MAX_LENGTH = 80;

const CHAT_SKELETON_KEYS = ['chat-skeleton-1', 'chat-skeleton-2', 'chat-skeleton-3', 'chat-skeleton-4'];
const MESSAGE_SKELETONS = [
  { key: 'message-skeleton-1', className: 'w-3/5' },
  { key: 'message-skeleton-2', className: 'ml-auto w-2/3' },
  { key: 'message-skeleton-3', className: 'w-4/5' },
  { key: 'message-skeleton-4', className: 'ml-auto w-1/2' },
];

type RehypePluggable = NonNullable<StreamdownProps['rehypePlugins']>[number];
const [harden] = defaultRehypePlugins.harden as Extract<RehypePluggable, unknown[]>;
const markdownRehypePlugins: StreamdownProps['rehypePlugins'] = [
  defaultRehypePlugins.raw,
  defaultRehypePlugins.sanitize,
  [
    harden,
    {
      defaultOrigin: window.location.origin,
      allowedImagePrefixes: [`${window.location.origin}/`],
      allowedLinkPrefixes: [`${window.location.origin}/`],
      allowDataImages: false,
    },
  ],
];

const markdownUrlTransform: UrlTransform = (url, key, node) => {
  if (key === 'href' && !/^(https?:|\/|#)/i.test(url)) return null;
  return defaultUrlTransform(url, key, node);
};

type ChatsState =
  | { status: 'loading' }
  | { status: 'ready'; chats: Chat[] }
  | { status: 'error'; message: string };

type ReindexState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; result: ReindexResult }
  | { status: 'error'; message: string };

type HistoryState = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string };

interface PendingPrompt {
  chatId: string;
  text: string;
}

interface WireMessage {
  role: 'user' | 'assistant';
  parts: { type: 'text'; text: string }[];
}

function buildChatTitle(text: string): string {
  const title = text.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX_LENGTH);
  return title || 'New Chat';
}

function pluralize(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

function getMessageText(message: UIMessage): string {
  let text = '';
  for (const part of message.parts) {
    if (part.type === 'text') text += part.text;
  }
  return text;
}

function isRagSource(value: unknown): value is RagSource {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.index === 'number' &&
    typeof record.noteId === 'number' &&
    typeof record.title === 'string' &&
    typeof record.content === 'string' &&
    typeof record.similarity === 'number'
  );
}

function getPartData(part: UIMessage['parts'][number]): unknown {
  const record = part as { type?: unknown; data?: unknown };
  return record.type === 'data-sources' ? record.data : undefined;
}

function getMessageSources(message: UIMessage): RagSource[] {
  const sources: RagSource[] = [];
  for (const part of message.parts) {
    const data = getPartData(part);
    if (!Array.isArray(data)) continue;
    for (const item of data) {
      if (isRagSource(item)) sources.push(item);
    }
  }
  return sources;
}

function toUIMessage(message: PersistedChatMessage): UIMessage {
  const parts: UIMessage['parts'] = [{ type: 'text', text: message.content }];
  if (message.sources.length > 0) {
    parts.push({ type: 'data-sources', data: message.sources });
  }
  return {
    id: message.id,
    role: message.role === 'assistant' ? 'assistant' : 'user',
    parts,
  };
}

function toWireMessages(messages: UIMessage[]): WireMessage[] {
  return messages.flatMap((message) => {
    if (message.role !== 'user' && message.role !== 'assistant') return [];
    const parts = message.parts.flatMap((part) =>
      part.type === 'text' ? [{ type: 'text' as const, text: part.text }] : []
    );
    return [{ role: message.role, parts }];
  });
}

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void | Promise<void>;
  disabled?: boolean;
  pending?: boolean;
  placeholder: string;
}

function Composer({ value, onChange, onSubmit, disabled = false, pending = false, placeholder }: ComposerProps) {
  const blocked = disabled || pending || value.trim().length === 0;

  const submit = () => {
    if (blocked) return;
    void onSubmit();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-1.5">
      <div className="flex items-end gap-2">
        <Textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled || pending}
          maxLength={MAX_INPUT_LENGTH}
          rows={2}
          placeholder={placeholder}
          aria-label="Message"
          className="max-h-48 min-h-[60px] resize-y"
        />
        <Button type="submit" disabled={blocked} size="icon" aria-label="Send message">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Enter to send, Shift+Enter for a new line</span>
        <span className="tabular-nums">
          {value.length}/{MAX_INPUT_LENGTH}
        </span>
      </div>
    </form>
  );
}

interface ChatThreadProps {
  chatId: string;
  initialPrompt: string | null;
  onPromptConsumed: () => void;
}

function ChatThread({ chatId, initialPrompt, onPromptConsumed }: ChatThreadProps) {
  const [historyState, setHistoryState] = useState<HistoryState>({ status: 'loading' });
  const [historyReloadKey, setHistoryReloadKey] = useState(0);
  const [input, setInput] = useState('');
  const initialPromptSentRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/chat',
        body: () => ({ chatId }),
        prepareSendMessagesRequest: ({ messages, body }) => ({
          body: {
            ...(body ?? {}),
            chatId,
            messages: toWireMessages(messages.slice(-MAX_HISTORY_MESSAGES)),
          },
        }),
      }),
    [chatId]
  );

  const { messages, setMessages, sendMessage, status, error, clearError } = useChat({
    id: chatId,
    transport,
  });

  useEffect(() => {
    const controller = new AbortController();
    apiGet<PersistedChatMessage[]>(`/api/chats/${chatId}/messages`, controller.signal)
      .then((saved) => {
        if (controller.signal.aborted) return;
        setMessages(saved.map(toUIMessage));
        setHistoryState({ status: 'ready' });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setHistoryState({ status: 'error', message: getErrorMessage(error, 'Failed to load conversation') });
      });
    return () => controller.abort();
  }, [chatId, historyReloadKey, setMessages]);

  useEffect(() => {
    if (historyState.status !== 'ready' || !initialPrompt || initialPromptSentRef.current) return;
    initialPromptSentRef.current = true;
    stickToBottomRef.current = true;
    void sendMessage({ text: initialPrompt }).catch(() => undefined);
    onPromptConsumed();
  }, [historyState.status, initialPrompt, sendMessage, onPromptConsumed]);

  const isBusy = status === 'submitted' || status === 'streaming';

  useEffect(() => {
    const element = scrollRef.current;
    if (element && stickToBottomRef.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages, status]);

  const retryHistory = () => {
    setHistoryState({ status: 'loading' });
    setHistoryReloadKey((key) => key + 1);
  };

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    stickToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
  };

  const handleSend = () => {
    const text = input.trim();
    if (!text || isBusy) return;
    setInput('');
    clearError();
    stickToBottomRef.current = true;
    void sendMessage({ text }).catch(() => undefined);
  };

  if (historyState.status === 'loading') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" aria-busy="true" aria-label="Loading conversation">
        <div className="flex-1 space-y-5 overflow-hidden p-4">
          {MESSAGE_SKELETONS.map((skeleton) => (
            <div key={skeleton.key} className="space-y-2">
              <Skeleton className="h-3 w-14" />
              <Skeleton className={cn('h-16 rounded-xl', skeleton.className)} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (historyState.status === 'error') {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p role="alert" className="max-w-md text-sm text-destructive">
          {historyState.message}
        </p>
        <Button variant="outline" size="sm" onClick={retryHistory}>
          Retry
        </Button>
      </div>
    );
  }

  const lastMessageId = messages[messages.length - 1]?.id;

  return (
    <>
      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-3xl space-y-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
              <MessageSquare className="h-6 w-6 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">No messages yet</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                Ask a question below to search your notes.
              </p>
            </div>
          ) : (
            messages.map((message) => {
              const isUser = message.role === 'user';
              const text = getMessageText(message);
              const sources = getMessageSources(message);
              const isWaiting = !isUser && isBusy && message.id === lastMessageId && text.length === 0;

              return (
                <div
                  key={message.id}
                  className={cn('flex flex-col gap-1.5', isUser ? 'items-end' : 'items-start')}
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    {isUser ? 'You' : 'Assistant'}
                  </span>
                  <div
                    className={cn(
                      'max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm',
                      isUser ? 'bg-primary text-primary-foreground' : 'w-full border bg-background sm:max-w-[85%]'
                    )}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words">{text}</p>
                    ) : (
                      <>
                        {isWaiting ? (
                          <p className="flex items-center gap-2 text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Thinking...
                          </p>
                        ) : (
                          <div className="markdown-preview">
                            <Streamdown
                              animated={false}
                              rehypePlugins={markdownRehypePlugins}
                              urlTransform={markdownUrlTransform}
                              className="text-sm"
                            >
                              {text}
                            </Streamdown>
                          </div>
                        )}
                        {sources.length > 0 && <SourcesDisplay sources={sources} />}
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="border-t p-3 md:p-4">
        {error && (
          <div
            role="alert"
            className="mx-auto mb-2 flex max-w-3xl items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <span>{getErrorMessage(error, 'Chat request failed')}</span>
            <button
              type="button"
              onClick={() => clearError()}
              className="shrink-0 text-xs font-medium underline underline-offset-2 hover:opacity-80"
            >
              Dismiss
            </button>
          </div>
        )}
        <div className="mx-auto max-w-3xl">
          <Composer
            value={input}
            onChange={setInput}
            onSubmit={handleSend}
            disabled={isBusy}
            pending={isBusy}
            placeholder="Ask a question about your notes..."
          />
        </div>
      </div>
    </>
  );
}

interface EmptyThreadProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => Promise<void>;
  disabled: boolean;
  pending: boolean;
  error: string | null;
}

function EmptyThread({ value, onChange, onSubmit, disabled, pending, error }: EmptyThreadProps) {
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="rounded-full bg-muted p-3 text-muted-foreground">
          <MessageSquare className="h-6 w-6" />
        </div>
        <div>
          <p className="text-base font-medium text-foreground">Ask your notes anything</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            The assistant searches your indexed notes and shows the sources behind each answer.
          </p>
        </div>
      </div>

      <div className="border-t p-3 md:p-4">
        {error && (
          <div
            role="alert"
            className="mx-auto mb-2 max-w-3xl rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </div>
        )}
        <div className="mx-auto max-w-3xl">
          <Composer
            value={value}
            onChange={onChange}
            onSubmit={onSubmit}
            disabled={disabled}
            pending={pending}
            placeholder="Ask a question about your notes..."
          />
        </div>
      </div>
    </>
  );
}

export function AssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedChatId = searchParams.get('chat');

  const [chatsState, setChatsState] = useState<ChatsState>({ status: 'loading' });
  const [chatsReloadKey, setChatsReloadKey] = useState(0);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPrompt | null>(null);
  const [newMessage, setNewMessage] = useState('');
  const [newMessageError, setNewMessageError] = useState<string | null>(null);
  const [creatingChat, setCreatingChat] = useState(false);
  const [chatToDelete, setChatToDelete] = useState<Chat | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reindexState, setReindexState] = useState<ReindexState>({ status: 'idle' });

  useEffect(() => {
    const controller = new AbortController();
    apiGet<Chat[]>('/api/chats', controller.signal)
      .then((chats) => {
        if (controller.signal.aborted) return;
        setChatsState({ status: 'ready', chats });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setChatsState({ status: 'error', message: getErrorMessage(error, 'Failed to load chats') });
      });
    return () => controller.abort();
  }, [chatsReloadKey]);

  const clearPendingPrompt = useCallback(() => setPendingPrompt(null), []);

  const activePendingPrompt =
    pendingPrompt && pendingPrompt.chatId === selectedChatId ? pendingPrompt.text : null;
  const selectedChat =
    chatsState.status === 'ready' ? chatsState.chats.find((chat) => chat.id === selectedChatId) : undefined;

  const retryChats = () => {
    setChatsState({ status: 'loading' });
    setChatsReloadKey((key) => key + 1);
  };

  const startNewChat = () => {
    setPendingPrompt(null);
    setNewMessage('');
    setNewMessageError(null);
    const next = new URLSearchParams(searchParams);
    next.delete('chat');
    setSearchParams(next);
  };

  const handleNewChatSubmit = async () => {
    const text = newMessage.trim();
    if (!text || creatingChat) return;
    setCreatingChat(true);
    setNewMessageError(null);
    try {
      const created = await apiPost<Chat>('/api/chats', { title: buildChatTitle(text) });
      setNewMessage('');
      setPendingPrompt({ chatId: created.id, text });
      setChatsState((previous) => ({
        status: 'ready',
        chats: [
          created,
          ...(previous.status === 'ready' ? previous.chats.filter((chat) => chat.id !== created.id) : []),
        ],
      }));
      const next = new URLSearchParams(searchParams);
      next.set('chat', created.id);
      setSearchParams(next);
    } catch (error) {
      setNewMessageError(getErrorMessage(error, 'Failed to start a new chat'));
    } finally {
      setCreatingChat(false);
    }
  };

  const confirmDelete = async () => {
    if (!chatToDelete || deleting) return;
    const target = chatToDelete;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiDelete(`/api/chats/${target.id}`);
      setChatsState((previous) =>
        previous.status === 'ready'
          ? { status: 'ready', chats: previous.chats.filter((chat) => chat.id !== target.id) }
          : previous
      );
      if (selectedChatId === target.id) {
        setPendingPrompt(null);
        const next = new URLSearchParams(searchParams);
        next.delete('chat');
        setSearchParams(next);
      }
      setChatToDelete(null);
    } catch (error) {
      setDeleteError(getErrorMessage(error, 'Failed to delete chat'));
    } finally {
      setDeleting(false);
    }
  };

  const handleReindex = async () => {
    if (reindexState.status === 'loading') return;
    setReindexState({ status: 'loading' });
    try {
      const result = await apiPost<ReindexResult>('/api/rag/reindex', {});
      setReindexState({ status: 'success', result });
    } catch (error) {
      setReindexState({ status: 'error', message: getErrorMessage(error, 'Failed to reindex notes') });
    }
  };

  return (
    <div className="mx-auto flex h-[calc(100dvh-7rem)] min-h-[560px] max-w-6xl flex-col gap-4 md:flex-row">
      <aside className="flex max-h-64 w-full shrink-0 flex-col overflow-hidden rounded-xl border bg-card md:max-h-none md:w-72">
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
          <h2 className="text-sm font-semibold text-foreground">Chats</h2>
          <Button variant="outline" size="sm" onClick={startNewChat} className="gap-1.5">
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New chat
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {chatsState.status === 'loading' && (
            <div className="space-y-1" aria-label="Loading chats">
              {CHAT_SKELETON_KEYS.map((key) => (
                <div key={key} className="flex items-center gap-2 px-2.5 py-2">
                  <Skeleton className="h-4 w-4 rounded" />
                  <Skeleton className="h-4 flex-1" />
                </div>
              ))}
            </div>
          )}

          {chatsState.status === 'error' && (
            <div className="space-y-2 px-2 py-2">
              <p role="alert" className="text-xs text-destructive">
                {chatsState.message}
              </p>
              <Button variant="outline" size="sm" onClick={retryChats}>
                Retry
              </Button>
            </div>
          )}

          {chatsState.status === 'ready' && chatsState.chats.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">No chats yet</p>
          )}

          {chatsState.status === 'ready' && chatsState.chats.length > 0 && (
            <ul className="space-y-1">
              {chatsState.chats.map((chat) => (
                <li
                  key={chat.id}
                  className={cn(
                    'flex items-center gap-1 rounded-md pr-1 transition-colors',
                    selectedChatId === chat.id
                      ? 'bg-primary/10 text-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <Link
                    to={`/assistant?chat=${chat.id}`}
                    onClick={() => {
                      setPendingPrompt(null);
                      setNewMessageError(null);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          'block truncate',
                          selectedChatId === chat.id ? 'font-medium text-foreground' : 'text-foreground'
                        )}
                      >
                        {chat.title}
                      </span>
                      <span className="block text-xs text-muted-foreground">{formatDate(chat.updated_at)}</span>
                    </span>
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete chat ${chat.title}`}
                    title="Delete chat"
                    className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      setDeleteError(null);
                      setChatToDelete(chat);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2 border-t p-3">
          <Button
            variant="outline"
            size="sm"
            className="w-full gap-1.5"
            disabled={reindexState.status === 'loading'}
            onClick={() => void handleReindex()}
          >
            {reindexState.status === 'loading' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {reindexState.status === 'loading' ? 'Reindexing...' : 'Reindex notes'}
          </Button>
          {reindexState.status === 'success' && (
            <p role="status" className="text-xs text-muted-foreground">
              Reindexed {pluralize(reindexState.result.notes, 'note')} (
              {pluralize(reindexState.result.chunks, 'chunk')}
              {reindexState.result.failed > 0 ? `, ${reindexState.result.failed} failed` : ''})
            </p>
          )}
          {reindexState.status === 'error' && (
            <p role="alert" className="text-xs text-destructive">
              {reindexState.message}
            </p>
          )}
        </div>
      </aside>

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <h1 className="truncate text-sm font-semibold text-foreground">
            {selectedChat ? selectedChat.title : 'Assistant'}
          </h1>
          <p className="text-xs text-muted-foreground">Ask questions about your notes</p>
        </div>

        {selectedChatId ? (
          <ChatThread
            key={selectedChatId}
            chatId={selectedChatId}
            initialPrompt={activePendingPrompt}
            onPromptConsumed={clearPendingPrompt}
          />
        ) : (
          <EmptyThread
            value={newMessage}
            onChange={setNewMessage}
            onSubmit={handleNewChatSubmit}
            disabled={chatsState.status === 'loading'}
            pending={creatingChat}
            error={newMessageError}
          />
        )}
      </section>

      <AlertDialog
        open={chatToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setChatToDelete(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes {chatToDelete ? `"${chatToDelete.title}"` : 'this chat'} and all of its
              messages.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <AlertDialogFooter>
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => {
                setChatToDelete(null);
                setDeleteError(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting ? 'Deleting...' : 'Delete chat'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
