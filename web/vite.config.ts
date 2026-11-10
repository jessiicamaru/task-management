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
      setupFiles: ['./src/test/setup.ts'],
      env: { VITE_API_URL: 'http://localhost:3000' },
    },
  };
});
