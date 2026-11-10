import { useState } from 'react';

import { FAULTS, getFault, setFault, type Fault } from '../lib/fault-injector';

const LABELS: Record<Fault, string> = {
  none: 'No fault',
  '401': '401 session ended',
  '403': '403 forbidden',
  '404': '404 not found',
  '409': '409 conflict',
  '429': '429 rate limited',
  '500': '500 server error',
  network: 'Network down',
  slow: 'Slow (12 s, cold start)',
};

/**
 * Development only (not rendered in production builds): forces every API call outside /auth to
 * fail a chosen way, so each error treatment can be checked by hand.
 */
export function FaultInjectorPanel() {
  const [fault, setLocalFault] = useState<Fault>(getFault);

  return (
    <label
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs shadow"
      title="Dev-only fault injector"
    >
      <span className="font-semibold">Fault</span>
      <select
        value={fault}
        onChange={(event) => {
          const next = event.target.value as Fault;
          setFault(next);
          setLocalFault(next);
        }}
        className="rounded border border-border bg-surface px-1 py-0.5"
      >
        {FAULTS.map((f) => (
          <option key={f} value={f}>
            {LABELS[f]}
          </option>
        ))}
      </select>
    </label>
  );
}
