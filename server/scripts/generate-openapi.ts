// Writes server/openapi.json from the zod schemas: `npm run openapi:generate`.
// tests/integration/openapi.test.ts fails when the committed file and the generated one differ.
import { writeFileSync } from 'node:fs';

// The document is pure, but building it imports modules that load the validated config, which
// needs these to be present. Placeholders only; nothing connects anywhere.
process.env.DATABASE_URL ??= 'postgres://openapi:openapi@localhost:5432/openapi';
process.env.JWT_SECRET ??= 'openapi-generation-placeholder-secret';

const { buildOpenApiDocument } = await import('../src/openapi/document.js');
const target = new URL('../openapi.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`);
// eslint-disable-next-line no-console -- a CLI script reporting what it wrote
console.log(`Wrote ${target.pathname}`);
