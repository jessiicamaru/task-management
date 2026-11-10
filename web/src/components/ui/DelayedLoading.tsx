import { Hourglass } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

/** Below this, a response is fast enough that a skeleton would only flash. */
export const SKELETON_DELAY_MS = 200;
/** Past this, the free-tier server is most likely cold-starting; say so. */
export const SLOW_THRESHOLD_MS = 10_000;

export type LoadingPhase = 'idle' | 'waiting' | 'loading' | 'slow';

/**
 * Where a load is in time: nothing for the first 200 ms, then a skeleton, then — past 10 s — a
 * "the server is waking up" message. That message is the difference between a cold start reading
 * as a slow app and reading as a broken one.
 */
export function useLoadingPhase(active: boolean): LoadingPhase {
  const [phase, setPhase] = useState<Exclude<LoadingPhase, 'idle'>>('waiting');

  useEffect(() => {
    if (!active) return;
    const skeleton = setTimeout(() => setPhase('loading'), SKELETON_DELAY_MS);
    const slow = setTimeout(() => setPhase('slow'), SLOW_THRESHOLD_MS);
    return () => {
      clearTimeout(skeleton);
      clearTimeout(slow);
      setPhase('waiting');
    };
  }, [active]);

  return active ? phase : 'idle';
}

export interface DelayedLoadingProps {
  active: boolean;
  /** The skeleton, shaped like the content it replaces. */
  children: ReactNode;
}

export function DelayedLoading({ active, children }: DelayedLoadingProps) {
  const phase = useLoadingPhase(active);
  if (phase === 'idle' || phase === 'waiting') return null;

  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      {phase === 'slow' && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-md border border-border bg-surface-muted p-3 text-sm text-fg"
        >
          <Hourglass className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
          The server is waking up — this can take up to a minute on the first request.
        </p>
      )}
      {children}
    </div>
  );
}
