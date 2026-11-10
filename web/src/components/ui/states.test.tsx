import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiErrorView } from './ApiErrorView';
import { DelayedLoading, SKELETON_DELAY_MS, SLOW_THRESHOLD_MS } from './DelayedLoading';
import { EmptyState } from './EmptyState';
import { OfflineBanner } from './OfflineBanner';
import { ToastProvider, useToast } from './Toast';
import { Providers } from '../../app/providers';
import { ApiError } from '../../lib/api-client';

const apiError = (status: number, extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {}) =>
  new ApiError({
    status,
    code: `e${status}`,
    message: `Error ${status}`,
    requestId: 'req-123',
    ...extra,
  });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ApiErrorView: one treatment per status', () => {
  it.each([
    [0, 'Can’t reach the server', true],
    [401, 'Your session ended', false],
    [403, 'You don’t have permission to do this', false],
    [404, 'Not found', false],
    [409, 'This changed while you were working', true],
    [422, 'Some fields need attention', false],
    [429, 'Too many requests', true],
    [500, 'The server had a problem', true],
    [503, 'The server had a problem', true],
  ])('%i → “%s”', (status, title, retryable) => {
    const onRetry = vi.fn();
    render(<ApiErrorView error={apiError(status)} onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent(title);
    expect(screen.getByText(/req-123/)).toBeInTheDocument();
    const retry = screen.queryByRole('button', { name: 'Try again' });
    expect(Boolean(retry)).toBe(retryable);
    if (retry) {
      fireEvent.click(retry);
      expect(onRetry).toHaveBeenCalled();
    }
  });

  it('names the role a 403 needs', () => {
    render(<ApiErrorView error={apiError(403)} roleNeeded="admin" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This needs the admin role in the project.',
    );
  });

  it('never mentions permissions on a 404 (non-members get 404 too)', () => {
    render(<ApiErrorView error={apiError(404)} />);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/permission|access/i);
  });

  it('turns Retry-After into a wait on a 429', () => {
    render(<ApiErrorView error={apiError(429, { retryAfter: 30 })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Try again in 30 seconds.');
  });

  it('lists the fields of a 422', () => {
    render(
      <ApiErrorView
        error={apiError(422, { details: [{ path: 'body.title', message: 'Required' }] })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Check: body.title.');
  });

  it('makes the request id copyable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<ApiErrorView error={apiError(500)} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy request ID' }));

    expect(writeText).toHaveBeenCalledWith('req-123');
    expect(await screen.findByRole('button', { name: 'Request ID copied' })).toBeInTheDocument();
  });
});

describe('DelayedLoading', () => {
  it('shows nothing at first, a skeleton after 200 ms, and the waking-up message after 10 s', () => {
    vi.useFakeTimers();
    render(
      <DelayedLoading active>
        <div data-testid="skeleton" />
      </DelayedLoading>,
    );

    expect(screen.queryByTestId('skeleton')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS);
    });
    expect(screen.getByTestId('skeleton')).toBeInTheDocument();
    expect(screen.queryByText(/waking up/)).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(SLOW_THRESHOLD_MS - SKELETON_DELAY_MS);
    });
    expect(screen.getByRole('status')).toHaveTextContent('The server is waking up');
  });

  it('never flashes for a fast response', () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <DelayedLoading active>
        <div data-testid="skeleton" />
      </DelayedLoading>,
    );
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS - 50);
    });
    rerender(
      <DelayedLoading active={false}>
        <div data-testid="skeleton" />
      </DelayedLoading>,
    );
    act(() => {
      vi.advanceTimersByTime(SLOW_THRESHOLD_MS);
    });
    expect(screen.queryByTestId('skeleton')).not.toBeInTheDocument();
  });
});

describe('EmptyState', () => {
  it.each(['none-yet', 'no-matches', 'not-visible'] as const)('marks the %s case', (kind) => {
    const { container } = render(<EmptyState kind={kind} title="Empty" />);
    expect(container.querySelector(`[data-empty-kind="${kind}"]`)).not.toBeNull();
  });
});

describe('toasts', () => {
  function Trigger({ type }: { type: 'error' | 'success' }) {
    const { showToast } = useToast();
    return (
      <button
        type="button"
        onClick={() => showToast({ type, title: `A ${type}`, requestId: 'req-9' })}
      >
        show
      </button>
    );
  }

  it('keeps an error until it is dismissed, with its request id', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger type="error" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText('show'));
    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByRole('alert')).toHaveTextContent('A error');
    expect(screen.getByRole('alert')).toHaveTextContent('req-9');
    fireEvent.click(screen.getByRole('button', { name: 'Close notification' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('lets a success toast go by itself', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger type="success" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText('show'));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.queryByText('A success')).not.toBeInTheDocument();
  });
});

describe('OfflineBanner', () => {
  it('appears offline and goes away on reconnect, without a reload', () => {
    render(
      <Providers>
        <OfflineBanner />
      </Providers>,
    );
    expect(screen.queryByText(/You’re offline/)).not.toBeInTheDocument();

    act(() => {
      onlineManager.setOnline(false);
    });
    expect(screen.getByRole('status')).toHaveTextContent('You’re offline.');

    act(() => {
      onlineManager.setOnline(true);
    });
    expect(screen.queryByText(/You’re offline/)).not.toBeInTheDocument();
  });
});
