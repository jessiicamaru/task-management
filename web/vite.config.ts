import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import checker from 'vite-plugin-checker';

import { formatEnvErrors, parseEnv } from './src/lib/env.ts';

export default defineConfig(({ mode }) => {
  // Fail `npm run dev` / `npm run build` in the terminal, naming the variable, rather than shipping
  // a bundle that breaks in the browser. src/lib/env.ts checks again at runtime.
  if (mode !== 'test') {
    const result = parseEnv(loadEnv(mode, process.cwd(), 'VITE_'));
    if (!result.ok) throw new Error(formatEnvErrors(result.errors));
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Type errors in the dev overlay, not only in `npm run build`.
      // The app only (not the tests, which read ../server/openapi.json): the overlay must work in
      // a container that mounts web/ alone. `npm run typecheck` still covers the tests.
      mode === 'development' &&
        checker({ typescript: { buildMode: true, tsconfigPath: 'tsconfig.app.json' } }),
    ],
    resolve: {
      // Mirrors `paths` in tsconfig.app.json.
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: 5173,
      strictPort: true,
      // Bind-mounted file events are often not delivered in containers on Windows/WSL/macOS, so
      // hot reload silently stops. CHOKIDAR_USEPOLLING=true (compose .env) switches to polling;
      // off by default because it costs CPU.
      // (Only set when polling: `watch: null` would turn file watching off entirely.)
      ...(process.env.CHOKIDAR_USEPOLLING === 'true'
        ? { watch: { usePolling: true, interval: 300 } }
        : {}),
    },
    test: {
      environment: 'jsdom',
      globals: true,
      // Component tests live in src/. e2e/*.spec.ts are Playwright specs (npm run test:e2e), and
      // Vitest's default pattern would otherwise pick them up and fail on Playwright's test().
      include: ['src/**/*.test.{ts,tsx}'],
      // Every file renders in parallel in jsdom; a screen test that opens several menus can take a
      // few seconds on a loaded machine. Above the 5 s Testing Library wait (src/test/setup.ts),
      // so a missing element reports as "unable to find", not as a bare timeout.
      testTimeout: 15_000,
      // `npm run test:coverage` (#63, mirroring the server's #36): higher where the client keeps its
      // invisible-until-broken logic — the API client and refresh (lib/), the session (auth/) —
      // lower elsewhere. Screens are also covered end to end by Playwright (e2e/), which unit
      // coverage does not see. When the gate blocks a legitimate change, lower the number in the
      // same PR and say why.
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: [
          'src/**/*.test.{ts,tsx}',
          'src/test/**',
          'src/vite-env.d.ts',
          // The entry point: mounts <App /> into #root.
          'src/main.tsx',
          // The /dev/ui gallery: every design-system state laid out for a visual check, no logic.
          'src/app/routes/DevUi.tsx',
          // The fault injector's panel, rendered only under import.meta.env.DEV (App.tsx).
          'src/app/FaultInjectorPanel.tsx',
        ],
        reporter: ['text', 'text-summary', 'lcov', 'html', 'json-summary'],
        reportsDirectory: 'coverage',
        thresholds: {
          lines: 70,
          branches: 60,
          'src/lib/**': { lines: 85, branches: 70 },
          // Branches below lib/: what is left uncovered is the storage try/catch and the missing
          // BroadcastChannel fallbacks, not worth a fake failing localStorage to reach.
          'src/features/auth/**': { lines: 85, branches: 65 },
        },
      },
      setupFiles: ['./src/test/setup.ts'],
      env: { VITE_API_URL: 'http://localhost:3000' },
    },
  };
});
