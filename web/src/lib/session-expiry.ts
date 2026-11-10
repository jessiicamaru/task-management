/**
 * One signal for "the session has ended", however many requests discover it. Three queries that
 * 401 together must redirect to sign-in once, not three times: the first 401 of an episode
 * notifies; the rest are ignored until a new session starts.
 */
type Listener = () => void;

const listeners = new Set<Listener>();
let ended = false;

export function onSessionExpired(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called for every 401 that the silent refresh could not recover. */
export function notifySessionExpired(): void {
  if (ended) return;
  ended = true;
  for (const listener of listeners) listener();
}

/** A new session started (sign-in or refresh): the next 401 is a new episode. */
export function resetSessionExpiry(): void {
  ended = false;
}
