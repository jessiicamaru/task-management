import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/**
 * The request id from an API error, copyable. It is what turns a screenshot into a log search, so
 * every error surface shows it whenever the response carried one.
 */
export function RequestId({ id }: { id: string | undefined }) {
  const [copied, setCopied] = useState(false);
  if (!id || id === 'unknown') return null;

  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-fg-muted">
      <span>
        Request ID: <span className="select-all">{id}</span>
      </span>
      <button
        type="button"
        aria-label={copied ? 'Request ID copied' : 'Copy request ID'}
        className="rounded p-0.5 hover:text-fg"
        onClick={() => {
          void navigator.clipboard?.writeText(id).then(() => setCopied(true));
        }}
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </button>
    </span>
  );
}
