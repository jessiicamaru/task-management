import { EyeOff, FolderOpen, SearchX } from 'lucide-react';
import { type ReactNode } from 'react';

import { cn } from '../../lib/utils';

/**
 * Three different situations that are routinely shown as the same blank screen:
 * - `none-yet`: nothing exists yet — offer to create;
 * - `no-matches`: things exist, the filters hide them — offer to clear;
 * - `not-visible`: things may exist, but not for you — explain why.
 */
export type EmptyKind = 'none-yet' | 'no-matches' | 'not-visible';

const ICONS: Record<EmptyKind, ReactNode> = {
  'none-yet': <FolderOpen className="h-6 w-6" aria-hidden="true" />,
  'no-matches': <SearchX className="h-6 w-6" aria-hidden="true" />,
  'not-visible': <EyeOff className="h-6 w-6" aria-hidden="true" />,
};

export interface EmptyStateProps {
  title: string;
  kind?: EmptyKind | undefined;
  description?: string | undefined;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string | undefined;
}

export function EmptyState({
  title,
  kind = 'none-yet',
  description,
  icon,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      data-empty-kind={kind}
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-border p-8 text-center bg-surface',
        className,
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-muted text-fg-muted mb-4">
        {icon ?? ICONS[kind]}
      </div>
      <h3 className="text-base font-semibold text-fg">{title}</h3>
      {description && <p className="mt-1 text-sm text-fg-muted max-w-sm">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
