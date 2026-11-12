import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { ENV_KEYS, parseEnv } from '../../src/config/env.js';

/*
 * render.yaml (#46) is the production configuration, but nothing on a pull request applies it. These
 * tests keep it honest against the code: a variable the app does not read is a typo that would
 * silently fall back to a default in production, and a value the schema refuses would be found only
 * when the deploy fails to boot.
 */

interface EnvVar {
  key: string;
  value?: string;
  sync?: boolean;
  generateValue?: boolean;
  fromDatabase?: { name: string; property: string };
}
interface Blueprint {
  databases: { name: string; region: string; postgresMajorVersion: string }[];
  services: {
    name: string;
    region: string;
    autoDeploy: boolean;
    healthCheckPath: string;
    envVars: EnvVar[];
  }[];
}

const blueprint = parse(
  readFileSync(new URL('../../../render.yaml', import.meta.url), 'utf8'),
) as Blueprint;
const api = blueprint.services.find((s) => s.name === 'task-management-api')!;
// Read by Node itself, not by the app's schema.
const RUNTIME_VARIABLES = new Set(['NODE_OPTIONS']);

describe('render.yaml', () => {
  it('sets only variables the app reads', () => {
    const unknown = api.envVars
      .map((v) => v.key)
      .filter((key) => !RUNTIME_VARIABLES.has(key) && !(ENV_KEYS as string[]).includes(key));

    expect(unknown).toEqual([]);
  });

  it('describes a production environment the app accepts, once CORS_ORIGINS is set', () => {
    // What Render will provide for the entries that are not literal values.
    const provided: Record<string, string> = {
      DATABASE_URL: 'postgres://taskuser:generated@dpg-abc123-a/taskdb',
      JWT_SECRET: 'g'.repeat(64),
      CORS_ORIGINS: 'https://task-management-web.onrender.com',
    };
    const env = Object.fromEntries(
      api.envVars.map((v) => [v.key, v.value ?? provided[v.key] ?? '']),
    );

    expect(parseEnv(env)).toMatchObject({ ok: true });
  });

  it('refuses to boot until CORS_ORIGINS is set by hand', () => {
    const env = Object.fromEntries(
      api.envVars.map((v) => [
        v.key,
        v.value ??
          (v.fromDatabase
            ? 'postgres://u:p@dpg-abc123-a/taskdb'
            : v.generateValue
              ? 'g'.repeat(64)
              : ''),
      ]),
    );

    const result = parseEnv(env);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.errors).toContain('CORS_ORIGINS: required in production');
  });

  it('keeps secrets out of the file and the deploy with the pipeline', () => {
    const jwt = api.envVars.find((v) => v.key === 'JWT_SECRET');
    const db = api.envVars.find((v) => v.key === 'DATABASE_URL');

    expect(jwt).toEqual({ key: 'JWT_SECRET', generateValue: true });
    expect(db?.fromDatabase).toEqual({ name: 'task-management-db', property: 'connectionString' });
    expect(api.autoDeploy).toBe(false);
    expect(api.healthCheckPath).toBe('/healthz');
  });

  it('puts the database and the service in the same region, on the PostgreSQL CI uses', () => {
    const [db] = blueprint.databases;

    expect(db?.region).toBe(api.region);
    expect(db?.postgresMajorVersion).toBe('16');
    expect(
      readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8'),
    ).toContain('postgres:16-alpine');
  });
});
