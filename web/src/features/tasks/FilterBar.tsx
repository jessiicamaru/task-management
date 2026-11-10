import { ArrowDownWideNarrow, ArrowUpNarrowWide, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  activeFilterCount,
  SORT_FIELDS,
  SORT_LABELS,
  sortParam,
  type useTaskFilters,
} from './filters';
import { STATUS_LABELS, TASK_STATUSES } from './transitions';
import { Button } from '../../components/ui';
import type { ProjectMember, TaskPriority } from '../../lib/api-types';
import { cn } from '../../lib/utils';

const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const SEARCH_DEBOUNCE_MS = 300;

function Toggle({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'rounded-full border px-2.5 py-1 text-xs',
        pressed ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted',
      )}
    >
      {children}
    </button>
  );
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export interface FilterBarProps {
  state: ReturnType<typeof useTaskFilters>;
  members: ProjectMember[];
  /** Status chips are hidden in the board layout, where columns already are the statuses. */
  showStatus: boolean;
}

export function FilterBar({ state, members, showStatus }: FilterBarProps) {
  const { filters, params, setList, setValue, clearFilters } = state;
  const active = activeFilterCount(filters);

  // The box is local state; the URL — and so the query — changes once typing pauses.
  const urlQ = params.get('q') ?? '';
  const [search, setSearch] = useState(urlQ);
  // Follow the URL when it changes from outside the box (clear-all, back button).
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setSearch(urlQ);
  }
  useEffect(() => {
    if (search === urlQ) return;
    const timer = setTimeout(() => setValue('q', search.trim() || null), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search, urlQ, setValue]);

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative flex-1 min-w-48">
          <span className="sr-only">Search tasks</span>
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-fg-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search titles (2+ characters)"
            className="w-full rounded-md border border-border bg-surface py-2 pl-8 pr-3 text-sm"
          />
        </label>

        <label className="flex items-center gap-2 text-sm">
          <span className="text-fg-muted">Assignee</span>
          <select
            value={filters.assignee ?? ''}
            onChange={(event) => setValue('assignee', event.target.value || null)}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            <option value="">Anyone</option>
            <option value="me">Me</option>
            <option value="unassigned">Unassigned</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm">
          <span className="text-fg-muted">Due from</span>
          <input
            type="date"
            value={filters.dueAfter ?? ''}
            onChange={(event) => setValue('dueAfter', event.target.value || null)}
            className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-fg-muted">to</span>
          <input
            type="date"
            value={filters.dueBefore ?? ''}
            onChange={(event) => setValue('dueBefore', event.target.value || null)}
            className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
          />
        </label>

        <label className="flex items-center gap-2 text-sm">
          <span className="text-fg-muted">Sort</span>
          <select
            value={filters.sortField}
            onChange={(event) =>
              setValue(
                'sort',
                sortParam({
                  ...filters,
                  sortField: event.target.value as typeof filters.sortField,
                }),
              )
            }
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            {SORT_FIELDS.map((field) => (
              <option key={field} value={field}>
                {SORT_LABELS[field]}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="ghost"
          size="icon"
          aria-label={filters.sortDir === 'desc' ? 'Sorted descending' : 'Sorted ascending'}
          onClick={() =>
            setValue(
              'sort',
              sortParam({ ...filters, sortDir: filters.sortDir === 'desc' ? 'asc' : 'desc' }),
            )
          }
        >
          {filters.sortDir === 'desc' ? (
            <ArrowDownWideNarrow className="h-4 w-4" />
          ) : (
            <ArrowUpNarrowWide className="h-4 w-4" />
          )}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {showStatus && (
          <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
            {TASK_STATUSES.map((status) => (
              <Toggle
                key={status}
                pressed={filters.status.includes(status)}
                onClick={() => setList('status', toggle(filters.status, status))}
              >
                {STATUS_LABELS[status]}
              </Toggle>
            ))}
          </div>
        )}
        <div role="group" aria-label="Priority" className="flex flex-wrap gap-1.5">
          {PRIORITIES.map((priority) => (
            <Toggle
              key={priority}
              pressed={filters.priority.includes(priority)}
              onClick={() => setList('priority', toggle(filters.priority, priority))}
            >
              {priority[0]!.toUpperCase() + priority.slice(1)}
            </Toggle>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2 text-sm text-fg-muted">
          <span aria-live="polite">
            {active === 0 ? 'No filters' : `${active} filter${active === 1 ? '' : 's'} active`}
          </span>
          {active > 0 && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-4 w-4" aria-hidden="true" />
              Clear all
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
