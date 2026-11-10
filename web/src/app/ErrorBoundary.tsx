import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';

import { RequestId } from '../components/ui/RequestId';
import { ApiError } from '../lib/api-client';

function Fallback({ error }: { error: unknown }) {
  const requestId = error instanceof ApiError ? error.requestId : undefined;
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <main role="alert" className="mx-auto flex max-w-xl flex-col gap-3 p-8">
      <h1 className="text-xl font-semibold text-fg">
        {notFound ? 'Page not found' : 'Something went wrong'}
      </h1>
      <p className="text-fg-muted">
        {notFound
          ? 'The address may be mistyped, or the page has moved.'
          : 'This part of the app hit an unexpected error. Reloading usually fixes it.'}
      </p>
      <RequestId id={requestId} />
      <div>
        <button
          type="button"
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    </main>
  );
}

/**
 * Catches render errors anywhere below it, so one broken component shows a fallback instead of a
 * white page. Errors from data fetching are rendered where they happen (ApiErrorView); this is the
 * last line.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: unknown } {
    return { error };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Unhandled render error', error, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.error ? <Fallback error={this.state.error} /> : this.props.children;
  }
}

/** Per-route boundary (`errorElement`): a failing screen keeps the rest of the router alive. */
export function RouteErrorBoundary() {
  return <Fallback error={useRouteError()} />;
}
