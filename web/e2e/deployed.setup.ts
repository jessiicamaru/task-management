/*
 * Wakes the free-plan API before the deployed suite (#67): the first request after 15 minutes idle
 * waits for a cold start. Fails after 3 minutes, with a message that says which side is down.
 */
export default async function wakeTheApi(): Promise<void> {
  const health = `${process.env.E2E_API_URL!.replace(/\/api\/v1\/?$/, '')}/readyz`;
  const deadline = Date.now() + 180_000;
  let last = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(health, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) return;
      last = `HTTP ${res.status}`;
    } catch (error) {
      last = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  throw new Error(`the API never became ready at ${health}: ${last}`);
}
