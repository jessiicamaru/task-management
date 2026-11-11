import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';

import { ProjectDetailPage } from './ProjectDetailPage';
import { Providers } from '../../app/providers';
import type { ProjectRole } from '../../lib/api-types';
import { makeMember, makeProjectDetail, makeUser } from '../../test/msw/fixtures';
import { getJson, signedInAs } from '../../test/msw/handlers';
import { setupMswServer } from '../../test/msw/server';

const server = setupMswServer();

/*
 * The member table rendered as each of the four roles (#58), with one member of each role in the
 * project and the caller being the member who holds `role`. The expectations are written out from
 * the authorization matrix (#23) — not computed with can() — so deleting a permission check from the
 * table, or loosening one in permissions.ts, changes what renders and fails here.
 *
 * One rule is not separately observable here: "an admin cannot remove the owner" is shadowed by
 * "nobody removes the last owner", because a project has exactly one owner (transfer swaps it).
 *
 * The UI hides; the server enforces (tests/db/api/authorization-matrix.test.ts on the server).
 */

const ROLES: ProjectRole[] = ['owner', 'admin', 'member', 'viewer'];
// A second admin, so the admin rules about *other* admins are visible (the first is the caller).
const otherAdmin = makeMember('admin', {
  id: 'usr_admin2',
  name: 'Second Admin',
  email: 'admin2@example.com',
});
const members = [...ROLES.map((role) => makeMember(role)), otherAdmin];

type Target = ProjectRole | 'otherAdmin';
type Actions = Record<Target, string[]>;
const none: Actions = { owner: [], admin: [], member: [], viewer: [], otherAdmin: [] };
const REMOVE = 'Remove from Project';
const TRANSFER = 'Transfer Ownership';

const EXPECTED: Record<ProjectRole, { header: string[]; addMember: boolean; rows: Actions }> = {
  owner: {
    // The only owner can neither leave nor be removed (last owner).
    header: ['Edit', 'Delete Project'],
    addMember: true,
    rows: {
      owner: [],
      admin: ['Make Member', 'Make Viewer', TRANSFER, REMOVE],
      member: ['Make Admin', 'Make Viewer', TRANSFER, REMOVE],
      viewer: ['Make Admin', 'Make Member', TRANSFER, REMOVE],
      otherAdmin: ['Make Member', 'Make Viewer', TRANSFER, REMOVE],
    },
  },
  admin: {
    header: ['Edit', 'Leave'],
    addMember: true,
    rows: {
      // Admins cannot touch the owner or another admin, nor grant admin.
      owner: [],
      admin: [REMOVE], // themselves: leaving
      member: ['Make Viewer', REMOVE],
      viewer: ['Make Member', REMOVE],
      otherAdmin: [],
    },
  },
  member: {
    header: ['Leave'],
    addMember: false,
    rows: { ...none, member: [REMOVE] },
  },
  viewer: {
    header: ['Leave'],
    addMember: false,
    rows: { ...none, viewer: [REMOVE] },
  },
};

const HEADER_ACTIONS = ['Edit', 'Leave', 'Delete Project'];

async function renderAs(role: ProjectRole) {
  const me = members.find((m) => m.role === role)!;
  server.use(
    ...signedInAs(makeUser({ id: me.id, name: me.name, email: me.email })),
    getJson('/projects/prj_1', { project: makeProjectDetail({ role }) }),
    getJson('/projects/prj_1/members', { members }),
  );
  render(
    <Providers>
      <MemoryRouter initialEntries={['/projects/prj_1']}>
        <Routes>
          <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>
    </Providers>,
  );
  await screen.findByRole('heading', { name: 'Apollo' });
}

async function menuItemsFor(memberName: string): Promise<string[]> {
  const row = screen.getByText(memberName).closest('tr')!;
  const trigger = within(row).getByRole('button', { name: 'Actions' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  const menu = await screen.findByRole('menu');
  const items = within(menu)
    .queryAllByRole('menuitem')
    .map((item) => item.textContent?.trim() ?? '');
  fireEvent.keyDown(menu, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  return items;
}

describe.each(ROLES)('the project page as %s', (role) => {
  const expected = EXPECTED[role];

  it(`shows the header actions ${JSON.stringify(expected.header)}`, async () => {
    await renderAs(role);

    // Wait for the session: Leave depends on knowing who the caller is.
    await waitFor(() =>
      expect(
        HEADER_ACTIONS.filter((name) =>
          screen.queryByRole('button', { name: new RegExp(`^${name}$`) }),
        ),
      ).toEqual(expected.header),
    );
  });

  it('offers exactly the permitted actions on each member', async () => {
    await renderAs(role);
    fireEvent.click(screen.getByRole('button', { name: /members/i }));
    await screen.findByText('Viewer Person');
    // The "(you)" marker means the session has loaded, so self-rules apply.
    await screen.findByText('(you)');

    expect(Boolean(screen.queryByRole('button', { name: /add member/i }))).toBe(expected.addMember);
    for (const target of [...ROLES, 'otherAdmin'] as const) {
      const name =
        target === 'otherAdmin' ? otherAdmin.name : members.find((m) => m.role === target)!.name;
      expect({ target, items: await menuItemsFor(name) }).toEqual({
        target,
        items: expected.rows[target],
      });
    }
  });
});
