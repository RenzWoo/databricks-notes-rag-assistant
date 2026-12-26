import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { Clock, FilePlus2, Plus, Tag as TagIcon, X } from 'lucide-react';
import { CreateNoteBody } from '../../../../shared/schemas';
import type { NoteDetail, NoteSummary, TagWithCount } from '../../../../shared/types';
import { apiGet, apiPost, getErrorMessage } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PriorityBadge } from '@/components/notes/PriorityBadge';

const SKELETON_ROWS = [0, 1, 2];

interface NotesResult {
  key: string;
  notes: NoteSummary[];
  tags: TagWithCount[];
}

interface NotesError {
  key: string;
  message: string;
}

function chipClass(active: boolean): string {
  return cn(
    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    active
      ? 'border-primary bg-primary text-primary-foreground'
      : 'border-border bg-card text-foreground hover:bg-muted'
  );
}

export function NotesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTag = searchParams.get('tag')?.trim() || null;
  const [result, setResult] = useState<NotesResult | null>(null);
  const [errorState, setErrorState] = useState<NotesError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const requestKey = `${selectedTag ?? ''}::${reloadKey}`;
  const error = errorState?.key === requestKey ? errorState.message : null;
  const loading = error === null && result?.key !== requestKey;
  const notes = error === null && result?.key === requestKey ? result.notes : [];
  const tags = result?.tags ?? [];
  const activeTag = selectedTag ? tags.find((tag) => tag.name.toLowerCase() === selectedTag.toLowerCase()) : undefined;
  const activeTagName = activeTag?.name ?? selectedTag ?? '';

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const notesUrl = selectedTag ? `/api/notes?tag=${encodeURIComponent(selectedTag)}` : '/api/notes';

    Promise.all([apiGet<NoteSummary[]>(notesUrl, signal), apiGet<TagWithCount[]>('/api/tags', signal)])
      .then(([notesData, tagsData]) => {
        if (signal.aborted) return;
        setResult({ key: requestKey, notes: notesData, tags: tagsData });
        setErrorState(null);
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        setErrorState({ key: requestKey, message: getErrorMessage(error, 'Failed to load notes') });
      });

    return () => controller.abort();
  }, [selectedTag, requestKey]);

  const retry = () => {
    setReloadKey((key) => key + 1);
  };

  const selectTag = (tagName: string | null) => {
    const current = searchParams.get('tag')?.trim() || null;
    if (tagName === null && current === null) return;
    if (tagName !== null && current?.toLowerCase() === tagName.toLowerCase()) return;

    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (tagName === null) {
        next.delete('tag');
      } else {
        next.set('tag', tagName);
      }
      return next;
    });
  };

  const openCreateDialog = () => {
    setNewTitle('');
    setCreateError(null);
    setDialogOpen(true);
  };

  const handleDialogOpenChange = (open: boolean) => {
    if (creating) return;
    setDialogOpen(open);
    if (!open) {
      setNewTitle('');
      setCreateError(null);
    }
  };

  const createNote = async (title: string) => {
    setCreating(true);
    setCreateError(null);
    try {
      const created = await apiPost<NoteDetail>('/api/notes', { title });
      setDialogOpen(false);
      setNewTitle('');
      void navigate(`/notes/${created.id}`);
    } catch (err) {
      setCreateError(getErrorMessage(err, 'Failed to create note'));
    } finally {
      setCreating(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = CreateNoteBody.safeParse({ title: newTitle });
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Invalid title');
      return;
    }
    void createNote(parsed.data.title);
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Notes</h2>
          <p className="mt-1 text-sm text-muted-foreground">Your knowledge base, stored in Lakebase.</p>
        </div>
        <Button onClick={openCreateDialog}>
          <Plus className="h-4 w-4" />
          New note
        </Button>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter notes by tag">
          <button
            type="button"
            aria-pressed={selectedTag === null}
            onClick={() => selectTag(null)}
            className={chipClass(selectedTag === null)}
          >
            All
          </button>
          {tags.map((tag) => {
            const active = selectedTag?.toLowerCase() === tag.name.toLowerCase();
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectTag(tag.name)}
                className={chipClass(active)}
              >
                <TagIcon className="h-3 w-3" aria-hidden="true" />
                <span>{tag.name}</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 text-[11px] tabular-nums',
                    active ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-muted-foreground'
                  )}
                >
                  {tag.note_count}
                </span>
              </button>
            );
          })}
        </div>

        {selectedTag && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="status">
            <span className="inline-flex items-center gap-1.5">
              Filtering by
              <Badge variant="secondary" className="font-normal">
                {activeTagName}
              </Badge>
            </span>
            <Button variant="ghost" size="sm" onClick={() => selectTag(null)}>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filter
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <span>{error}</span>
          <div className="flex flex-wrap items-center gap-2">
            {selectedTag && (
              <Button variant="outline" size="sm" onClick={() => selectTag(null)}>
                Clear filter
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          </div>
        </div>
      )}

      {loading && (
        <div className="space-y-3" aria-busy="true" aria-label="Loading notes">
          {SKELETON_ROWS.map((row) => (
            <Card key={`skeleton-${row}`} className="gap-0 py-4">
              <CardContent className="space-y-3 px-4">
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className="h-5 w-2/5" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <div className="flex gap-4">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3.5 w-16" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!loading && !error && notes.length === 0 && selectedTag && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-10 text-center">
            <TagIcon className="h-10 w-10 text-muted-foreground/70" />
            <div>
              <h3 className="font-semibold text-foreground">No notes with this tag</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                No notes match the tag &ldquo;{activeTagName}&rdquo;.
              </p>
            </div>
            <Button variant="outline" onClick={() => selectTag(null)}>
              <X className="h-4 w-4" aria-hidden="true" />
              Clear filter
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && !error && notes.length === 0 && !selectedTag && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-4 py-10 text-center">
            <FilePlus2 className="h-10 w-10 text-muted-foreground/70" />
            <div>
              <h3 className="font-semibold text-foreground">No notes yet</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Create your first note to start building your knowledge base.
              </p>
            </div>
            <Button onClick={openCreateDialog}>
              <Plus className="h-4 w-4" />
              New note
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && !error && notes.length > 0 && (
        <div className="space-y-3">
          {notes.map((note) => (
            <Link
              key={note.id}
              to={`/notes/${note.id}`}
              className="group block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Card className="gap-0 py-4 transition-colors group-hover:border-ring/40 group-hover:bg-muted/50">
                <CardContent className="flex flex-col gap-3 px-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-base font-semibold text-foreground transition-colors group-hover:text-primary">
                      {note.title}
                    </h3>
                    <PriorityBadge priority={note.priority} className="shrink-0" />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                    <span>Updated {formatDate(note.updated_at)}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="sr-only">Total time: </span>
                      {formatDuration(note.total_seconds)}
                    </span>
                  </div>

                  {note.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {note.tags.map((tag) => (
                        <Badge key={tag.id} variant="secondary" className="font-normal">
                          <TagIcon className="h-3 w-3" aria-hidden="true" />
                          {tag.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>New note</DialogTitle>
              <DialogDescription>
                Give your note a title. You can start writing as soon as it is created.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <label htmlFor="new-note-title" className="text-sm font-medium text-foreground">
                Title
              </label>
              <Input
                id="new-note-title"
                autoFocus
                placeholder="Note title"
                value={newTitle}
                maxLength={200}
                disabled={creating}
                aria-invalid={createError ? true : undefined}
                aria-describedby={createError ? 'new-note-error' : undefined}
                onChange={(event) => {
                  setNewTitle(event.target.value);
                  if (createError) setCreateError(null);
                }}
              />
              {createError && (
                <p id="new-note-error" role="alert" className="text-sm text-destructive">
                  {createError}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" disabled={creating} onClick={() => handleDialogOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creating || !newTitle.trim()}>
                {creating ? 'Creating...' : 'Create note'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
