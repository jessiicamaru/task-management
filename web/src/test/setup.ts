import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';
import { vi } from 'vitest';

// findBy*/waitFor give up after 1 s by default. With every test file rendering in parallel, a
// route that lazy-loads and fetches can take longer on a busy machine or CI runner, and the test
// fails for no reason in the code. A real hang still fails, just later.
configure({ asyncUtilTimeout: 5000 });

if (!import.meta.env.VITE_API_URL) {
  Object.defineProperty(import.meta.env, 'VITE_API_URL', {
    value: 'http://localhost:3000',
    configurable: true,
  });
}

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});
