import { AlertCircle, Clock, FileQuestion, GitMerge, Lock, LogIn, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from './Button';
import { RequestId } from './RequestId';
import { ApiError } from '../../lib/api-client';
import { cn } from '../../lib/utils';

interface Treatment {
  icon: ReactNode;
  title: string;
  body: string;
  /** Whether retrying the same request could succeed. */
  retry: boolean;
}

/**
 * How each failure is explained to the user. One table, so the same status reads the same way on
 * every screen. 422s are rendered field by field by forms (`toFormErrors`); this is the fallback.
 */
export function describeError(error: unknown, roleNeeded?: string): Treatment {
  if (!(error instanceof ApiError)) {
    return {
      icon: <AlertCircle className="h-5 w-5" />,
      title: 'Something went wrong',
      body: error instanceof Error ? error.message : 'An unexpected error occurred.',
      retry: true,
    };
  }
  const { status } = error;
  if (status === 0) {
    return {
      icon: <WifiOff className="h-5 w-5" />,
      title: 'Can’t reach the server',
      body: 'Check your connection and try again.',
      retry: true,
    };
  }
  if (status === 401) {
    return {
      icon: <LogIn className="h-5 w-5" />,
      title: 'Your session ended',
      body: 'Sign in again to continue.',
      retry: false,
    };
  }
  if (status === 403) {
    return {
      icon: <Lock className="h-5 w-5" />,
      title: 'You don’t have permission to do this',
      body: roleNeeded
        ? `This needs the ${roleNeeded} role in the project.`
        : 'Ask a project owner or admin if you need access.',
      retry: false,
    };
  }
  if (status === 404) {
    // Never hint at permissions: a 404 is also what non-members get (#23).
    return {
      icon: <FileQuestion className="h-5 w-5" />,
      title: 'Not found',
      body: 'It may have been deleted, or the link is wrong.',
      retry: false,
    };
  }
  if (status === 409) {
    return {
      icon: <GitMerge className="h-5 w-5" />,
      title: 'This changed while you were working',
      body: 'Someone else updated it. Reload to see the latest version, then reapply your change.',
      retry: true,
    };
  }
  if (status === 422) {
    const fields = error.details?.map((d) => d.path).filter(Boolean) ?? [];
    return {
      icon: <AlertCircle className="h-5 w-5" />,
      title: 'Some fields need attention',
      body: fields.length > 0 ? `Check: ${fields.join(', ')}.` : error.message,
      retry: false,
    };
  }
  if (status === 429) {
    return {
      icon: <Clock className="h-5 w-5" />,
      title: 'Too many requests',
      body: error.retryAfter
        ? `Try again in ${error.retryAfter} second${error.retryAfter === 1 ? '' : 's'}.`
        : 'Wait a moment and try again.',
      retry: true,
    };
  }
  return {
    icon: <AlertCircle className="h-5 w-5" />,
    title: status === 408 ? 'The request timed out' : 'The server had a problem',
    body: 'This is on our side. Try again; if it keeps happening, quote the request ID.',
    retry: true,
  };
}

export interface ApiErrorViewProps {
  error: unknown;
  onRetry?: (() => unknown) | undefined;
  /** For 403: the project role this action requires. */
  roleNeeded?: string | undefined;
  compact?: boolean | undefined;
  className?: string | undefined;
}

/** The single renderer for a failed request. */
export function ApiErrorView({
  error,
  onRetry,
  roleNeeded,
  compact,
  className,
}: ApiErrorViewProps) {
  const treatment = describeError(error, roleNeeded);
  const requestId = error instanceof ApiError ? error.requestId : undefined;

  return (
    <div
      role="alert"
      className={cn(
        'flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-muted text-fg',
        compact ? 'p-2 text-xs' : 'p-4 text-sm',
        className,
      )}
    >
      <span className="shrink-0 text-danger">{treatment.icon}</span>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-semibold">{treatment.title}</p>
        <p className="text-fg-muted">{treatment.body}</p>
        <RequestId id={requestId} />
        {treatment.retry && onRetry && (
          <div>
            <Button size="sm" variant="outline" onClick={() => void onRetry()}>
              Try again
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
