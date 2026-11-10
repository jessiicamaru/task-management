/**
 * Development-only fault injection, so every error path can be exercised by hand rather than once,
 * on the day it was written. Set from the panel in the corner of the app (dev builds only), or in
 * the console: `sessionStorage.setItem('tm_fault', '500')`. Never active in production builds.
 */
export const FAULTS = [
  'none',
  '401',
  '403',
  '404',
  '409',
  '429',
  '500',
  'network',
  'slow',
] as const;
export type Fault = (typeof FAULTS)[number];

const KEY = 'tm_fault';
/** Long enough to cross the "server is waking up" threshold (10 s). */
export const SLOW_FAULT_MS = 12_000;

export function getFault(): Fault {
  if (!import.meta.env.DEV) return 'none';
  try {
    const value = sessionStorage.getItem(KEY) as Fault | null;
    return value && FAULTS.includes(value) ? value : 'none';
  } catch {
    return 'none';
  }
}

export function setFault(fault: Fault): void {
  try {
    if (fault === 'none') sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, fault);
  } catch {
    // Storage unavailable: nothing to inject.
  }
}
