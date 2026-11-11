import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';

import { useAuth } from './session';
import { Button, Input, RequestId } from '../../components/ui';
import { ApiError } from '../../lib/api-client';

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormData = z.infer<typeof loginSchema>;

/** `Retry-After` seconds as words: "45 seconds", "2 minutes". */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

interface LocationState {
  from?: { pathname: string };
  email?: string;
  registered?: boolean;
}

export function LoginScreen() {
  const { login, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState | null) ?? null;

  const [serverError, setServerError] = useState<string | null>(null);
  const [serverRequestId, setServerRequestId] = useState<string | undefined>(undefined);
  const [isRateLimited, setIsRateLimited] = useState(false);
  // From Retry-After (#24): the form unlocks by itself when the wait is over.
  const [lockedForSeconds, setLockedForSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (lockedForSeconds === null) return;
    const timer = setTimeout(() => {
      setIsRateLimited(false);
      setLockedForSeconds(null);
    }, lockedForSeconds * 1000);
    return () => clearTimeout(timer);
  }, [lockedForSeconds]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: state?.email || '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    setServerError(null);
    setServerRequestId(undefined);
    try {
      await login(data);
      const destination = state?.from?.pathname || '/projects';
      void navigate(destination, { replace: true });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setIsRateLimited(true);
          if (err.retryAfter) {
            setLockedForSeconds(err.retryAfter);
            setServerError(
              `Too many sign-in attempts. Try again in ${formatWait(err.retryAfter)}.`,
            );
          } else {
            setServerError('Too many authentication attempts. Please try again later.');
          }
          return;
        }
        if (err.status === 401) {
          setServerError('Invalid email or password.');
          return;
        }
        setServerError(err.message || 'An unexpected error occurred.');
        setServerRequestId(err.requestId);
      } else {
        setServerError('Network error. Please check your connection.');
      }
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4 bg-bg">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-8 shadow-sm">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold tracking-tight text-fg">Sign In to TaskFlow</h1>
          <p className="mt-1 text-sm text-fg-muted">Enter your credentials to continue</p>
        </div>

        {sessionExpired && (
          <div
            role="status"
            className="mb-4 rounded-md border border-warning/40 bg-warning-muted p-3 text-xs text-warning-fg"
          >
            Your session ended. Sign in again to pick up where you left off.
          </div>
        )}

        {state?.registered && (
          <div
            role="status"
            className="mb-4 rounded-md border border-success/30 bg-success-muted p-3 text-xs text-success-fg"
          >
            Account created successfully. Please sign in below.
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-danger/30 bg-danger-muted p-3 text-xs text-danger font-medium"
          >
            {serverError}
            {serverRequestId && (
              <div className="mt-1">
                <RequestId id={serverRequestId} />
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit(onSubmit)(e);
          }}
          className="space-y-4"
          noValidate
        >
          <Input
            label="Email Address"
            type="email"
            id="email"
            autoComplete="email"
            placeholder="you@example.com"
            disabled={isSubmitting || isRateLimited}
            error={errors.email?.message}
            {...register('email')}
          />

          <Input
            label="Password"
            type="password"
            id="password"
            autoComplete="current-password"
            placeholder="••••••••••••"
            disabled={isSubmitting || isRateLimited}
            error={errors.password?.message}
            {...register('password')}
          />

          <Button
            type="submit"
            className="w-full mt-2"
            loading={isSubmitting}
            disabled={isRateLimited}
          >
            Sign In
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-fg-muted">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="font-semibold text-accent hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
