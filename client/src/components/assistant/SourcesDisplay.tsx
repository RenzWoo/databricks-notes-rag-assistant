import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { RagSource } from '@/lib/chat-types';

function formatSimilarity(similarity: number): string {
  if (!Number.isFinite(similarity)) return '—';
  return `${(similarity * 100).toFixed(1)}%`;
}

interface SourcesDisplayProps {
  sources: RagSource[];
}

export function SourcesDisplay({ sources }: SourcesDisplayProps) {
  const [expanded, setExpanded] = useState(true);

  if (sources.length === 0) return null;

  return (
    <div className="mt-2 rounded-md border bg-muted/20 text-xs">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="flex w-full items-center gap-1 px-3 py-2 text-left text-muted-foreground transition-colors hover:text-foreground"
      >
        {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <span className="font-medium">Sources ({sources.length})</span>
      </button>
      {expanded && (
        <div className="space-y-2 border-t px-3 py-2">
          {sources.map((source) => (
            <div key={`${source.index}-${source.noteId}`} className="rounded border bg-background p-2">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-muted-foreground">
                <span className="font-medium">Source {source.index}</span>
                <span>similarity: {formatSimilarity(source.similarity)}</span>
              </div>
              <Link
                to={`/notes/${source.noteId}`}
                className="inline-block text-sm font-medium text-primary underline-offset-2 hover:underline"
              >
                {source.title}
              </Link>
              <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-foreground">{source.content}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
