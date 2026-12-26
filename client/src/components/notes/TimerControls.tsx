import { useEffect, useState } from 'react';
import { Badge, Button } from '@databricks/appkit-ui/react';
import { Clock, Loader2, Play, Square, TriangleAlert } from 'lucide-react';
import type { NoteDetail, TimeEntry, TimerResponse } from '../../../../shared/types';
import { ApiError, apiGet, apiPost, getErrorMessage } from '@/lib/api';
import { formatDuration } from '@/lib/format';

interface TimerControlsProps {
  noteId: number;
  totalSeconds: number;
  activeEntry: TimeEntry | null;
  onTimerChange: (timer: { active_entry: TimeEntry | null; total_seconds: number }) => void;
}

const CONFLICT_NOTICE_MS = 4000;

export function TimerControls({ noteId, totalSeconds, activeEntry, onTimerChange }: TimerControlsProps) {
  const [pending, setPending] = useState<'start' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isRunning = activeEntry !== null && activeEntry.ended_at === null;
  const snapshotKey = activeEntry
    ? `${activeEntry.id}:${activeEntry.started_at}:${totalSeconds}`
    : `idle:${totalSeconds}`;

  useEffect(() => {
    if (!notice) return;
    const timeoutId = window.setTimeout(() => setNotice(null), CONFLICT_NOTICE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [notice]);

  const refreshAfterConflict = async (message: string) => {
    try {
      const fresh = await apiGet<NoteDetail>(`/api/notes/${noteId}`);
      onTimerChange({ active_entry: fresh.active_entry, total_seconds: fresh.total_seconds });
      setNotice(message);
    } catch (refreshError: unknown) {
      setError(getErrorMessage(refreshError, 'Timer state changed, but refreshing the note failed'));
    }
  };

  const startTimer = async () => {
    if (pending) return;

    setPending('start');
    setError(null);
    setNotice(null);
    try {
      const response = await apiPost<TimerResponse>(`/api/notes/${noteId}/timer/start`, {});
      onTimerChange({
        active_entry: response.entry.ended_at === null ? response.entry : null,
        total_seconds: response.total_seconds,
      });
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 409) {
        await refreshAfterConflict('A timer is already running. Timer state was refreshed.');
      } else {
        setError(getErrorMessage(error, 'Failed to start timer'));
      }
    } finally {
      setPending(null);
    }
  };

  const stopTimer = async () => {
    if (pending) return;

    setPending('stop');
    setError(null);
    setNotice(null);
    try {
      const response = await apiPost<TimerResponse>(`/api/notes/${noteId}/timer/stop`, {});
      onTimerChange({
        active_entry: response.entry.ended_at === null ? response.entry : null,
        total_seconds: response.total_seconds,
      });
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 409) {
        await refreshAfterConflict('No timer was running. Timer state was refreshed.');
      } else {
        setError(getErrorMessage(error, 'Failed to stop timer'));
      }
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="space-y-3">
      <LiveTimer key={snapshotKey} totalSeconds={totalSeconds} isRunning={isRunning} />

      {isRunning ? (
        <Button variant="outline" size="sm" disabled={pending !== null} onClick={() => void stopTimer()}>
          {pending === 'stop' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Square className="h-4 w-4" aria-hidden="true" />
          )}
          {pending === 'stop' ? 'Stopping...' : 'Stop'}
        </Button>
      ) : (
        <Button size="sm" disabled={pending !== null} onClick={() => void startTimer()}>
          {pending === 'start' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          {pending === 'start' ? 'Starting...' : 'Start'}
        </Button>
      )}

      {error && (
        <p role="alert" className="inline-flex items-start gap-1.5 text-xs text-destructive">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {notice && (
        <p role="status" className="text-xs text-muted-foreground">
          {notice}
        </p>
      )}
    </div>
  );
}

function LiveTimer({ totalSeconds, isRunning }: { totalSeconds: number; isRunning: boolean }) {
  const [liveSeconds, setLiveSeconds] = useState(totalSeconds);

  useEffect(() => {
    if (!isRunning) return;
    const intervalId = window.setInterval(() => {
      setLiveSeconds((seconds) => seconds + 1);
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isRunning]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-baseline gap-2">
        <Clock className="h-4 w-4 self-center text-muted-foreground" aria-hidden="true" />
        <span className="text-2xl font-semibold tabular-nums text-foreground">
          <span className="sr-only">Total time: </span>
          {formatDuration(liveSeconds)}
        </span>
      </div>
      {isRunning && (
        <Badge variant="secondary" className="font-normal">
          <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-primary" aria-hidden="true" />
          Running
        </Badge>
      )}
    </div>
  );
}
