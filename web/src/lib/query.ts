import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { ApiError } from './api-client';
import { notifySessionExpired } from './session-expiry';

/**
 * A 401 that reaches the cache is one the silent refresh could not recover: the session is over.
 * Every query and mutation reports it; session-expiry turns many reports into one redirect.
 */
function onError(error: unknown) {
  if (error instanceof ApiError && error.status === 401) notifySessionExpired();
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 1000 * 60, // 1 minute
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          // Never retry client errors (4xx) like 422, 401, 403, 404, 429
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
            return false;
          }
          // Retry server errors (5xx) at most once with exponential backoff
          return failureCount < 1;
        },
      },
      mutations: {
        retry: false, // Mutations should generally not retry automatically
      },
    },
  });
}
