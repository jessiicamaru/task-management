import { RouterProvider } from 'react-router';

import { ErrorBoundary } from './ErrorBoundary';
import { FaultInjectorPanel } from './FaultInjectorPanel';
import { Providers } from './providers';
import { router } from './router';
import { OfflineBanner } from '../components/ui';

export function App() {
  return (
    <ErrorBoundary>
      <Providers>
        <OfflineBanner />
        <RouterProvider router={router} />
        {import.meta.env.DEV && <FaultInjectorPanel />}
      </Providers>
    </ErrorBoundary>
  );
}
