import { describe, expect, it } from 'vitest';

import { activeFilterCount, parseFilters, toApiQuery } from './filters';
import { formatDueDate, isOverdue } from './format';
import { canTransition, TASK_TRANSITIONS } from './transitions';
// The API's published contract (#32) — a data file, not server code: web/ never imports from server/.
import spec from '../../../../server/openapi.json';

describe('TASK_TRANSITIONS', () => {
  it('matches the table the API publishes in its OpenAPI document', () => {
    expect(TASK_TRANSITIONS).toEqual(spec.info['x-task-status-transitions']);
  });

  it('permits and refuses moves exactly as the table says', () => {
    expect(canTransition('todo', 'done')).toBe(true);
    expect(canTransition('done', 'todo')).toBe(false);
    expect(canTransition('archived', 'done')).toBe(false);
    expect(canTransition('archived', 'todo')).toBe(true);
  });
});

describe('URL filters', () => {
  it('reads valid filters and drops what the API would reject', () => {
    const filters = parseFilters(
      new URLSearchParams(
        'status=todo&status=blocked&priority=high&assignee=me&dueAfter=2026-11-01&dueBefore=nope&q=a&sort=-password',
      ),
    );

    expect(filters).toEqual({
      status: ['todo'],
      priority: ['high'],
      assignee: 'me',
      dueAfter: '2026-11-01',
      dueBefore: null,
      q: null,
      sortField: 'createdAt',
      sortDir: 'desc',
    });
    expect(activeFilterCount(filters)).toBe(4);
  });

  it('builds the API query, turning local days into timestamps', () => {
    const query = toApiQuery(
      parseFilters(
        new URLSearchParams(
          'priority=low&priority=urgent&q=deploy&sort=dueDate&dueAfter=2026-11-01',
        ),
      ),
      { startOfDay: (d) => `start(${d})`, endOfDay: (d) => `end(${d})` },
    );

    expect(query.toString()).toBe(
      'priority=low&priority=urgent&dueAfter=start%282026-11-01%29&q=deploy&sort=dueDate',
    );
  });
});

describe('due dates', () => {
  const dueUtc = '2026-11-10T20:00:00.000Z';

  it('renders in the viewer’s timezone, not as the raw UTC string', () => {
    expect(formatDueDate(dueUtc, 'America/Los_Angeles')).toMatch(/10/);
    expect(formatDueDate(dueUtc, 'Asia/Ho_Chi_Minh')).toMatch(/11/);
  });

  it('marks open tasks past their due date as overdue, never done or archived ones', () => {
    const now = new Date('2026-11-11T00:00:00Z');
    expect(isOverdue({ dueDate: dueUtc, status: 'in_progress' }, now)).toBe(true);
    expect(isOverdue({ dueDate: dueUtc, status: 'done' }, now)).toBe(false);
    expect(isOverdue({ dueDate: dueUtc, status: 'archived' }, now)).toBe(false);
    expect(isOverdue({ dueDate: null, status: 'todo' }, now)).toBe(false);
  });
});
