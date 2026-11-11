import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';

import { LoginScreen } from './LoginScreen';
import { RegisterScreen } from './RegisterScreen';
import { Providers } from '../../app/providers';
import { API, apiError } from '../../test/msw/handlers';
import { setupMswServer } from '../../test/msw/server';

const server = setupMswServer();

/* Each error status the auth forms must handle, as tabled in #54. Real API shapes via MSW. */

function renderScreen(screenEl: React.ReactElement) {
  render(
    <Providers>
      <MemoryRouter>{screenEl}</MemoryRouter>
    </Providers>,
  );
}

const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

function submitLogin() {
  type(/email address/i, 'ada@example.com');
  type(/password/i, 'correct horse battery staple');
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
}

function submitRegister() {
  type(/name/i, 'Ada');
  type(/email address/i, 'ada@example.com');
  type(/password/i, 'correct horse battery staple');
  fireEvent.click(screen.getByRole('button', { name: /create account/i }));
}

describe('LoginScreen errors', () => {
  it('401: one form-level message, the same for a wrong password and an unknown email', async () => {
    server.use(
      http.post(`${API}/auth/login`, () =>
        apiError(401, 'invalid_credentials', 'Invalid email or password'),
      ),
    );
    renderScreen(<LoginScreen />);

    submitLogin();

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
    // Nothing that would tell the two cases apart.
    expect(screen.getByRole('alert')).not.toHaveTextContent(/not found|no account|unknown/i);
  });

  it('429: says when to try again, from Retry-After, and disables the submit button', async () => {
    server.use(
      http.post(`${API}/auth/login`, () =>
        apiError(429, 'rate_limited', 'Too many authentication attempts', {
          headers: { 'Retry-After': '120' },
        }),
      ),
    );
    renderScreen(<LoginScreen />);

    submitLogin();

    expect(await screen.findByRole('alert')).toHaveTextContent(/try again in 2 minutes/i);
    expect(screen.getByRole('button', { name: /sign in/i })).toBeDisabled();
  });

  it('429: unlocks the form by itself once Retry-After has passed', async () => {
    server.use(
      http.post(`${API}/auth/login`, () =>
        apiError(429, 'rate_limited', 'Too many', { headers: { 'Retry-After': '1' } }),
      ),
    );
    renderScreen(<LoginScreen />);

    submitLogin();

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 1 second.');
    expect(screen.getByRole('button', { name: /sign in/i })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: /sign in/i })).toBeEnabled(), {
      timeout: 3000,
    });
  });

  it('network failure: a retryable message', async () => {
    server.use(http.post(`${API}/auth/login`, () => HttpResponse.error()));
    renderScreen(<LoginScreen />);

    submitLogin();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /reach the server|network|connection/i,
    );
    expect(screen.getByRole('button', { name: /sign in/i })).toBeEnabled();
  });

  it('5xx: a message carrying the request id', async () => {
    server.use(
      http.post(`${API}/auth/login`, () =>
        apiError(500, 'internal_error', 'Internal server error'),
      ),
    );
    renderScreen(<LoginScreen />);

    submitLogin();

    expect(await screen.findByRole('alert')).toHaveTextContent(/req_msw_\d+/);
  });
});

describe('RegisterScreen errors', () => {
  it('409: a field-level message on email, with a way to sign in', async () => {
    server.use(
      http.post(`${API}/auth/register`, () =>
        apiError(409, 'email_already_registered', 'Email already registered'),
      ),
    );
    renderScreen(<RegisterScreen />);

    submitRegister();

    expect(await screen.findByText('This email is already registered.')).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByRole('link', { name: /sign in/i }).length).toBeGreaterThan(0);
  });

  it('422: the server message on the offending field (details paths are body.<field>)', async () => {
    server.use(
      http.post(`${API}/auth/register`, () =>
        apiError(422, 'validation_failed', 'Request validation failed', {
          details: [{ path: 'body.password', message: 'Password is too common' }],
        }),
      ),
    );
    renderScreen(<RegisterScreen />);

    submitRegister();

    expect(await screen.findByText('Password is too common')).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('network failure: a retryable message', async () => {
    server.use(http.post(`${API}/auth/register`, () => HttpResponse.error()));
    renderScreen(<RegisterScreen />);

    submitRegister();

    expect(await screen.findByRole('alert')).toHaveTextContent(/reach the server|network/i);
  });
});
