import { onlineManager, useMutationState } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import { useSyncExternalStore } from 'react';

function useOnline(): boolean {
  return useSyncExternalStore(
    (notify) => onlineManager.subscribe(notify),
    () => onlineManager.isOnline(),
    () => true,
  );
}

/**
 * Offline, TanStack Query pauses mutations and resumes them on reconnect. Without this banner the
 * UI looks frozen; with it, the user knows their changes are queued, not lost.
 */
export function OfflineBanner() {
  const online = useOnline();
  const paused = useMutationState({
    filters: { status: 'pending' },
    select: (mutation) => mutation.state.isPaused,
  }).filter(Boolean).length;

  if (online) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-warning-muted px-4 py-2 text-sm text-warning-fg shadow"
    >
      <WifiOff className="h-4 w-4" aria-hidden="true" />
      You’re offline.
      {paused > 0
        ? ` ${paused} change${paused === 1 ? '' : 's'} will be sent when you reconnect.`
        : ' Changes will be sent when you reconnect.'}
    </div>
  );
}
