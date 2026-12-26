import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Badge, Button, Input } from '@databricks/appkit-ui/react';
import { Loader2, Plus, Tag as TagIcon, X } from 'lucide-react';
import { AttachTagBody } from '../../../../shared/schemas';
import type { Tag } from '../../../../shared/types';
import { apiDelete, apiGet, apiPost, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

interface TagPickerProps {
  noteId: number;
  tags: Tag[];
  onTagsChange: (tags: Tag[]) => void;
}

type PendingAction = { type: 'attach' } | { type: 'detach'; tagId: number } | null;

function sortTags(tags: Tag[]): Tag[] {
  return [...tags].sort((left, right) => {
    const byName = left.name.toLowerCase().localeCompare(right.name.toLowerCase());
    return byName !== 0 ? byName : left.id - right.id;
  });
}

export function TagPicker({ noteId, tags, onTagsChange }: TagPickerProps) {
  const [availableTags, setAvailableTags] = useState<Tag[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);
  const [suggestionsReloadKey, setSuggestionsReloadKey] = useState(0);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    apiGet<Tag[]>('/api/tags', signal)
      .then((data) => {
        if (signal.aborted) return;
        setAvailableTags(sortTags(data));
        setSuggestionsError(null);
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        setSuggestionsError(getErrorMessage(error, 'Failed to load tag suggestions'));
      })
      .finally(() => {
        if (!signal.aborted) setSuggestionsLoading(false);
      });

    return () => controller.abort();
  }, [suggestionsReloadKey]);

  const busy = pending !== null;
  const query = input.trim().toLowerCase();

  const attachedKeys = useMemo(() => new Set(tags.map((tag) => tag.name.toLowerCase())), [tags]);

  const suggestions = useMemo(
    () =>
      availableTags.filter(
        (tag) => !attachedKeys.has(tag.name.toLowerCase()) && (query === '' || tag.name.toLowerCase().includes(query))
      ),
    [availableTags, attachedKeys, query]
  );

  const mergeAvailableTags = (returned: Tag[]) => {
    setAvailableTags((previous) => {
      const byName = new Map(previous.map((tag) => [tag.name.toLowerCase(), tag]));
      for (const tag of returned) {
        byName.set(tag.name.toLowerCase(), { id: tag.id, name: tag.name });
      }
      return sortTags([...byName.values()]);
    });
  };

  const attachTag = async (rawName: string) => {
    if (busy) return;

    if (!rawName.trim()) {
      setError('Tag name is required');
      return;
    }

    const parsed = AttachTagBody.safeParse({ name: rawName });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid tag name');
      return;
    }

    setPending({ type: 'attach' });
    setError(null);
    try {
      const updated = await apiPost<Tag[]>(`/api/notes/${noteId}/tags`, { name: parsed.data.name });
      mergeAvailableTags(updated);
      onTagsChange(updated);
      setInput('');
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to attach tag'));
    } finally {
      setPending(null);
    }
  };

  const detachTag = async (tag: Tag) => {
    if (busy) return;

    setPending({ type: 'detach', tagId: tag.id });
    setError(null);
    try {
      const updated = await apiDelete<Tag[]>(`/api/notes/${noteId}/tags/${tag.id}`);
      mergeAvailableTags([...tags, ...updated]);
      onTagsChange(updated);
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Failed to detach tag'));
    } finally {
      setPending(null);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void attachTag(input);
  };

  const retrySuggestions = () => {
    setSuggestionsLoading(true);
    setSuggestionsError(null);
    setSuggestionsReloadKey((key) => key + 1);
  };

  return (
    <div className="space-y-3">
      {tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map((tag) => (
            <Badge key={tag.id} variant="secondary" className="gap-1 pr-1 font-normal">
              <TagIcon className="h-3 w-3" aria-hidden="true" />
              <span>{tag.name}</span>
              <button
                type="button"
                aria-label={`Remove tag ${tag.name}`}
                title={`Remove tag ${tag.name}`}
                disabled={busy}
                onClick={() => void detachTag(tag)}
                className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full transition-colors hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                {pending?.type === 'detach' && pending.tagId === tag.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <X className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No tags attached.</p>
      )}

      <form onSubmit={handleSubmit} className="flex gap-2">
        <label htmlFor="tag-input" className="sr-only">
          Add tag
        </label>
        <Input
          id="tag-input"
          value={input}
          autoComplete="off"
          placeholder="Add a tag..."
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'tag-picker-error' : undefined}
          onChange={(event) => {
            setInput(event.target.value);
            if (error) setError(null);
          }}
        />
        <Button type="submit" variant="outline" size="sm" disabled={busy} className="shrink-0">
          {pending?.type === 'attach' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="h-4 w-4" aria-hidden="true" />
          )}
          Add
        </Button>
      </form>

      {error && (
        <p id="tag-picker-error" role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Suggestions</p>
        {suggestionsLoading && <p className="text-xs text-muted-foreground">Loading suggestions...</p>}
        {!suggestionsLoading && suggestionsError && (
          <p className="text-xs text-destructive">
            {suggestionsError}{' '}
            <button
              type="button"
              disabled={busy}
              onClick={retrySuggestions}
              className="underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              Retry
            </button>
          </p>
        )}
        {!suggestionsLoading && !suggestionsError && suggestions.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {query ? 'Press Enter to add a new tag.' : 'No more tags to suggest.'}
          </p>
        )}
        {!suggestionsLoading && !suggestionsError && suggestions.length > 0 && (
          <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
            {suggestions.map((tag) => (
              <button
                key={tag.id}
                type="button"
                disabled={busy}
                onClick={() => void attachTag(tag.name)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors',
                  'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50'
                )}
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                {tag.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
