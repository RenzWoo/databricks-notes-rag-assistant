import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useIsMobile,
} from '@databricks/appkit-ui/react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  FileQuestion,
  Link2,
  Loader2,
  Save,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { PrioritySchema, UpdateNoteBody } from '../../../../shared/schemas';
import type {
  NoteDetail,
  NoteLink,
  NoteSummary,
  Priority,
  Tag,
  TimeEntry,
  UpdateNotePayload,
} from '../../../../shared/types';
import { ApiError, apiDelete, apiGet, apiPatch, getErrorMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { extractUnresolvedWikiLinkTitles } from '@/lib/wiki-markdown';
import { MarkdownPreview } from '@/components/notes/MarkdownPreview';
import { PriorityBadge } from '@/components/notes/PriorityBadge';
import { TagPicker } from '@/components/notes/TagPicker';
import { TimerControls } from '@/components/notes/TimerControls';

const AUTOSAVE_DELAY_MS = 800;

interface Draft {
  title: string;
  content: string;
}

type SaveStatus =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'error'; message: string };

type PriorityStatus =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'error'; message: string };

type LoadState =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'error'; message: string }
  | { status: 'ready'; note: NoteDetail };

function parseNoteId(value: string | undefined): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id > 2_147_483_647) return null;
  return id;
}

function getTitleError(title: string): string | null {
  const parsed = UpdateNoteBody.safeParse({ title });
  if (parsed.success) return null;
  const message = parsed.error.issues[0]?.message ?? 'Invalid title';
  return message.charAt(0).toUpperCase() + message.slice(1);
}

export function NoteEditorPage() {
  const { id } = useParams();
  const noteId = parseNoteId(id);

  if (noteId === null) return <NoteNotFound />;
  return <NoteEditorLoader key={noteId} noteId={noteId} />;
}

function NoteEditorLoader({ noteId }: { noteId: number }) {
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [notesIndex, setNotesIndex] = useState<NoteSummary[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const notePromise = apiGet<NoteDetail>(`/api/notes/${noteId}`, signal);
    const indexPromise = apiGet<NoteSummary[]>('/api/notes', signal).catch((): NoteSummary[] => []);

    Promise.all([notePromise, indexPromise])
      .then(([note, index]) => {
        if (signal.aborted) return;
        setNotesIndex(index);
        setLoadState({ status: 'ready', note });
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
          setLoadState({ status: 'not-found' });
          return;
        }
        setLoadState({ status: 'error', message: getErrorMessage(error, 'Failed to load note') });
      });

    return () => controller.abort();
  }, [noteId, reloadKey]);

  const retry = () => {
    setLoadState({ status: 'loading' });
    setReloadKey((key) => key + 1);
  };

  if (loadState.status === 'loading') return <EditorLoading />;
  if (loadState.status === 'not-found') return <NoteNotFound />;
  if (loadState.status === 'error') {
    return <NoteLoadError message={loadState.message} onRetry={retry} />;
  }

  return <NoteEditor note={loadState.note} notesIndex={notesIndex} />;
}

function NoteEditor({ note, notesIndex: initialNotesIndex }: { note: NoteDetail; notesIndex: NoteSummary[] }) {
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const [notesIndex, setNotesIndex] = useState(initialNotesIndex);
  const [priority, setPriority] = useState<Priority>(note.priority);
  const [priorityStatus, setPriorityStatus] = useState<PriorityStatus>({ status: 'idle' });
  const [tags, setTags] = useState<Tag[]>(note.tags);
  const [links, setLinks] = useState<{ outgoing: NoteLink[]; backlinks: NoteLink[] }>(() => ({
    outgoing: note.outgoing_links,
    backlinks: note.backlinks,
  }));
  const [timer, setTimer] = useState<{ totalSeconds: number; activeEntry: TimeEntry | null }>(() => ({
    totalSeconds: note.total_seconds,
    activeEntry: note.active_entry,
  }));
  const [updatedAt, setUpdatedAt] = useState(note.updated_at);

  const [draft, setDraft] = useState<Draft>(() => ({ title: note.title, content: note.content }));
  const [saved, setSaved] = useState<Draft>(() => ({ title: note.title, content: note.content }));
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ status: 'idle' });
  const [mobileTab, setMobileTab] = useState<'write' | 'preview'>('write');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const draftRef = useRef<Draft>({ title: note.title, content: note.content });
  const savedRef = useRef<Draft>({ title: note.title, content: note.content });
  const savingRef = useRef(false);
  const prioritySavingRef = useRef(false);
  const allowLeaveRef = useRef(false);

  const titleError = getTitleError(draft.title);
  const dirty = draft.title.trim() !== saved.title || draft.content !== saved.content;

  const unresolvedMentions = useMemo(() => {
    const knownNotes = [
      ...notesIndex.map((item) => ({ id: item.id, title: item.title })),
      ...links.outgoing.map((item) => ({ id: item.id, title: item.title })),
    ];
    return extractUnresolvedWikiLinkTitles(draft.content, knownNotes, note.id);
  }, [draft.content, notesIndex, links.outgoing, note.id]);

  const runSave = useCallback(async () => {
    if (savingRef.current) return;

    const current = draftRef.current;
    const baseline = savedRef.current;
    const payload: UpdateNotePayload = {};
    let hasChanges = false;

    if (current.title.trim() !== baseline.title) {
      payload.title = current.title.trim();
      hasChanges = true;
    }
    if (current.content !== baseline.content) {
      payload.content = current.content;
      hasChanges = true;
    }
    if (!hasChanges) return;

    const parsed = UpdateNoteBody.safeParse(payload);
    if (!parsed.success) {
      setSaveStatus({ status: 'idle' });
      return;
    }

    savingRef.current = true;
    setSaveStatus({ status: 'saving' });

    try {
      const updated = await apiPatch<NoteDetail>(`/api/notes/${note.id}`, parsed.data);

      setLinks({ outgoing: updated.outgoing_links, backlinks: updated.backlinks });
      setUpdatedAt(updated.updated_at);

      const [freshNote, freshIndex] = await Promise.all([
        apiGet<NoteDetail>(`/api/notes/${note.id}`).catch(() => updated),
        apiGet<NoteSummary[]>('/api/notes').catch(() => null),
      ]);
      setLinks({ outgoing: freshNote.outgoing_links, backlinks: freshNote.backlinks });
      setUpdatedAt(freshNote.updated_at);
      if (freshIndex !== null) setNotesIndex(freshIndex);

      const nextSaved: Draft = { title: updated.title, content: updated.content };
      savedRef.current = nextSaved;
      setSaved(nextSaved);

      const latest = draftRef.current;
      const stillDirty = latest.title.trim() !== nextSaved.title || latest.content !== nextSaved.content;
      setSaveStatus(stillDirty ? { status: 'idle' } : { status: 'saved' });
    } catch (error) {
      setSaveStatus({ status: 'error', message: getErrorMessage(error, 'Failed to save note') });
    } finally {
      savingRef.current = false;
    }
  }, [note.id]);

  useEffect(() => {
    if (draft.title.trim() === saved.title && draft.content === saved.content) return;
    if (getTitleError(draft.title) !== null) return;

    const timer = window.setTimeout(() => {
      void runSave();
    }, AUTOSAVE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [draft, saved, runSave]);

  const shouldBlock = useCallback(
    () => !allowLeaveRef.current && (dirty || saveStatus.status === 'saving'),
    [dirty, saveStatus.status]
  );
  const blocker = useBlocker(shouldBlock);

  useEffect(() => {
    if (!dirty) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  const updateDraft = (patch: Partial<Draft>) => {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    setDraft(next);
    setSaveStatus((previous) => (previous.status === 'error' ? { status: 'idle' } : previous));
  };

  const handleTitleChange = (event: ChangeEvent<HTMLInputElement>) => {
    updateDraft({ title: event.target.value });
  };

  const handleContentChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    updateDraft({ content: event.target.value });
  };

  const handleSaveClick = () => {
    void runSave();
  };

  const handlePriorityChange = async (event: ChangeEvent<HTMLSelectElement>) => {
    const parsed = PrioritySchema.safeParse(event.target.value);
    if (!parsed.success || prioritySavingRef.current) return;

    const next = parsed.data;
    const previous = priority;
    if (next === previous) return;

    prioritySavingRef.current = true;
    setPriority(next);
    setPriorityStatus({ status: 'saving' });

    try {
      const updated = await apiPatch<NoteDetail>(`/api/notes/${note.id}`, { priority: next });
      setPriority(updated.priority);
      setPriorityStatus({ status: 'saved' });
    } catch (error) {
      setPriority(previous);
      setPriorityStatus({ status: 'error', message: getErrorMessage(error, 'Failed to save priority') });
    } finally {
      prioritySavingRef.current = false;
    }
  };

  const handleTimerChange = useCallback((next: { active_entry: TimeEntry | null; total_seconds: number }) => {
    setTimer({ totalSeconds: next.total_seconds, activeEntry: next.active_entry });
  }, []);

  const deleteNote = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiDelete(`/api/notes/${note.id}`);
      allowLeaveRef.current = true;
      setDeleteOpen(false);
      void navigate('/notes');
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        allowLeaveRef.current = true;
        setDeleteOpen(false);
        void navigate('/notes');
        return;
      }
      setDeleteError(getErrorMessage(error, 'Failed to delete note'));
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteConfirm = () => {
    void deleteNote();
  };

  const handleDeleteOpenChange = (open: boolean) => {
    if (deleting) return;
    setDeleteOpen(open);
    if (!open) setDeleteError(null);
  };

  const editorPane = (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="border-b border-border px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Markdown
      </div>
      <Textarea
        id="note-content"
        aria-label="Note content"
        value={draft.content}
        onChange={handleContentChange}
        maxLength={100000}
        placeholder="Write in Markdown... Use [[Note Title]] to link to another note."
        spellCheck
        className="min-h-[55vh] flex-1 resize-y rounded-none border-0 bg-transparent p-4 font-mono text-sm leading-6 shadow-none [field-sizing:fixed] focus-visible:ring-0 dark:bg-transparent"
      />
    </div>
  );

  const previewPane = (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="border-b border-border px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Preview
      </div>
      <div className="min-h-[55vh] flex-1 overflow-auto p-4">
        {draft.content.trim() ? (
          <MarkdownPreview content={draft.content} notes={notesIndex} currentNoteId={note.id} />
        ) : (
          <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground">
            <Link to="/notes">
              <ArrowLeft className="h-4 w-4" />
              All notes
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Updated {formatDate(updatedAt)}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <label htmlFor="note-title" className="sr-only">
                Title
              </label>
              <Input
                id="note-title"
                value={draft.title}
                onChange={handleTitleChange}
                maxLength={200}
                placeholder="Note title"
                aria-invalid={titleError ? true : undefined}
                aria-describedby={titleError ? 'note-title-error' : undefined}
                className="h-auto border-transparent bg-transparent px-0 py-1 text-2xl font-bold shadow-none focus-visible:border-transparent focus-visible:ring-0 md:text-3xl dark:bg-transparent"
              />
              {titleError && (
                <p id="note-title-error" role="alert" className="text-sm text-destructive">
                  {titleError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PriorityBadge priority={priority} />
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </Button>
              <Button
                size="sm"
                onClick={handleSaveClick}
                disabled={!dirty || titleError !== null || saveStatus.status === 'saving'}
              >
                {saveStatus.status === 'saving' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save
              </Button>
            </div>
          </div>

          <SaveStatusIndicator status={saveStatus} dirty={dirty} titleError={titleError} />
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0">
            {isMobile ? (
              <Tabs
                value={mobileTab}
                onValueChange={(value) => setMobileTab(value === 'preview' ? 'preview' : 'write')}
              >
                <TabsList className="w-full">
                  <TabsTrigger value="write">Write</TabsTrigger>
                  <TabsTrigger value="preview">Preview</TabsTrigger>
                </TabsList>
                <TabsContent value="write">{editorPane}</TabsContent>
                <TabsContent value="preview">{previewPane}</TabsContent>
              </Tabs>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {editorPane}
                {previewPane}
              </div>
            )}
          </div>

          <aside className="grid content-start gap-4 md:grid-cols-2 xl:grid-cols-1" aria-label="Note details">
            <SidebarSection title="Priority">
              <div className="space-y-2">
                <label htmlFor="note-priority" className="sr-only">
                  Priority
                </label>
                <select
                  id="note-priority"
                  value={priority}
                  disabled={priorityStatus.status === 'saving'}
                  onChange={(event) => void handlePriorityChange(event)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
                <PrioritySaveFeedback status={priorityStatus} />
              </div>
            </SidebarSection>

            <SidebarSection title="Time tracking">
              <TimerControls
                noteId={note.id}
                totalSeconds={timer.totalSeconds}
                activeEntry={timer.activeEntry}
                onTimerChange={handleTimerChange}
              />
            </SidebarSection>

            <SidebarSection title="Tags">
              <TagPicker noteId={note.id} tags={tags} onTagsChange={setTags} />
            </SidebarSection>

            <SidebarSection title="Links to">
              {links.outgoing.length > 0 ? (
                <LinkList links={links.outgoing} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {unresolvedMentions.length > 0 ? 'No resolved links yet.' : 'No outgoing links yet.'}
                </p>
              )}
              {unresolvedMentions.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                  <p className="text-xs font-medium text-muted-foreground">Unresolved mentions</p>
                  <ul className="space-y-1">
                    {unresolvedMentions.map((title) => (
                      <li
                        key={title.toLowerCase()}
                        title="No note with this title exists"
                        className="flex items-start gap-1.5 text-sm text-muted-foreground/80"
                      >
                        <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="break-words">[[{title}]]</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </SidebarSection>

            <SidebarSection title="Linked from">
              {links.backlinks.length > 0 ? (
                <LinkList links={links.backlinks} />
              ) : (
                <p className="text-sm text-muted-foreground">No backlinks yet.</p>
              )}
            </SidebarSection>
          </aside>
        </div>
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={handleDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this note?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{note.title}&rdquo; will be permanently deleted, along with its links, tags, and time entries. This
              action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <AlertDialogFooter>
            <Button variant="outline" disabled={deleting} onClick={() => handleDeleteOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={handleDeleteConfirm}>
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {deleting ? 'Deleting...' : 'Delete note'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {blocker.state === 'blocked' && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) blocker.reset();
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
              <AlertDialogDescription>
                You have unsaved changes. If you leave this page now, they will be lost.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button variant="outline" onClick={() => blocker.reset()}>
                Stay
              </Button>
              <Button variant="destructive" onClick={() => blocker.proceed()}>
                Leave page
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}

function SidebarSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function LinkList({ links }: { links: NoteLink[] }) {
  return (
    <ul className="space-y-1.5">
      {links.map((link) => (
        <li key={link.id}>
          <Link
            to={`/notes/${link.id}`}
            className="group inline-flex max-w-full items-center gap-1.5 rounded-sm text-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{link.title}</span>
            <ArrowUpRight
              className="h-3.5 w-3.5 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
              aria-hidden="true"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function PrioritySaveFeedback({ status }: { status: PriorityStatus }) {
  if (status.status === 'saving') {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Saving priority...
      </p>
    );
  }
  if (status.status === 'saved') {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        Priority saved
      </p>
    );
  }
  if (status.status === 'error') {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs text-destructive" role="alert">
        <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
        {status.message}
      </p>
    );
  }
  return null;
}

function SaveStatusIndicator({
  status,
  dirty,
  titleError,
}: {
  status: SaveStatus;
  dirty: boolean;
  titleError: string | null;
}) {
  if (status.status === 'saving') {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Saving...
      </p>
    );
  }
  if (status.status === 'error') {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs text-destructive" role="alert">
        <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
        {status.message}
      </p>
    );
  }
  if (titleError) {
    return (
      <p className="text-xs text-destructive" role="status">
        Fix the title to save your changes.
      </p>
    );
  }
  if (dirty) {
    return (
      <p className="text-xs text-muted-foreground" role="status">
        Unsaved changes
      </p>
    );
  }
  return (
    <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
      Saved
    </p>
  );
}

function EditorLoading() {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-4" aria-busy="true" aria-label="Loading note">
      <Skeleton className="h-8 w-28" />
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 flex-1" />
        <Skeleton className="h-6 w-16 rounded-full" />
        <Skeleton className="h-8 w-20" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-[55vh]" />
        <Skeleton className="h-[55vh]" />
      </div>
    </div>
  );
}

function NoteNotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center">
      <FileQuestion className="h-10 w-10 text-muted-foreground" />
      <div>
        <h2 className="text-xl font-semibold text-foreground">Note not found</h2>
        <p className="mt-1 text-sm text-muted-foreground">This note does not exist or may have been deleted.</p>
      </div>
      <Button variant="outline" asChild>
        <Link to="/notes">
          <ArrowLeft className="h-4 w-4" />
          Back to notes
        </Link>
      </Button>
    </div>
  );
}

function NoteLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center">
      <TriangleAlert className="h-10 w-10 text-destructive" />
      <div>
        <h2 className="text-xl font-semibold text-foreground">Could not load this note</h2>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" asChild>
          <Link to="/notes">
            <ArrowLeft className="h-4 w-4" />
            Back to notes
          </Link>
        </Button>
        <Button onClick={onRetry}>Retry</Button>
      </div>
    </div>
  );
}
