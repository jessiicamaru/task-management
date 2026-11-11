import { randomBytes } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = process.env.E2E_API_URL ?? 'http://localhost:3000/api/v1';
export const PASSWORD = 'correct horse battery staple';

export interface E2EUser {
  name: string;
  email: string;
  password: string;
}

/** A user no other run has seen: tests never depend on seeded state or on each other. */
export function newUser(name: string): E2EUser {
  return {
    name,
    email: `${name.toLowerCase()}-${randomBytes(4).toString('hex')}@e2e.test`,
    password: PASSWORD,
  };
}

/** Registers through the API (for the other people in a story) and returns an access token. */
export async function registerViaApi(api: APIRequestContext, user: E2EUser): Promise<string> {
  const registered = await api.post(`${API}/auth/register`, { data: user });
  expect(registered.status(), await registered.text()).toBe(201);
  return loginViaApi(api, user);
}

export async function loginViaApi(api: APIRequestContext, user: E2EUser): Promise<string> {
  const res = await api.post(`${API}/auth/login`, {
    data: { email: user.email, password: user.password },
  });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { accessToken: string }).accessToken;
}

export async function signIn(page: Page, user: E2EUser) {
  await page.goto('/login');
  await page.getByLabel('Email Address').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(/\/projects$/);
}

/** Fails on serious and critical WCAG violations (#63); minor ones are reported, not fatal. */
export async function expectNoSeriousA11yViolations(page: Page, screen: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious.map(
      (v) =>
        `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    ),
    `axe on ${screen}`,
  ).toEqual([]);
}
