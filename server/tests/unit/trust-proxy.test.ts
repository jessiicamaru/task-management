import { readFileSync } from 'node:fs';

import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { parseEnv } from '../../src/config/env.js';

/*
 * #47: which address the API takes as the caller on Render. The chains below are the
 * X-Forwarded-For values the deployed API received (echoed by a temporary probe, #162), from this
 * machine and from GitHub runners on three operating systems. supertest connects over loopback,
 * which stands in for the in-container hop that Render's own socket address (::1) is.
 */
const CLIENT = '203.0.113.7';
const CHAINS = {
  direct: `${CLIENT}, 104.22.224.87, 10.29.229.15`,
  proxied: `${CLIENT}, 104.22.72.37, 104.22.72.37,74.220.48.207, 104.22.222.94, 10.30.78.128`,
  proxiedOtherEdge: `${CLIENT}, 104.22.72.37, 104.22.72.37,74.220.48.207, 172.68.242.94, 10.30.28.137`,
};

const BASE = {
  DATABASE_URL: 'postgres://u:p@localhost/db',
  JWT_SECRET: 'x'.repeat(40),
};

function trustProxyOf(value: string | undefined): number | string[] {
  const result = parseEnv({ ...BASE, ...(value === undefined ? {} : { TRUST_PROXY: value }) });
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.env.TRUST_PROXY;
}

const blueprint = parse(readFileSync(new URL('../../../render.yaml', import.meta.url), 'utf8')) as {
  services: { name: string; envVars: { key: string; value?: string }[] }[];
};
const renderValue = blueprint.services
  .find((s) => s.name === 'task-management-api')!
  .envVars.find((v) => v.key === 'TRUST_PROXY')?.value;

function appTrusting(setting: number | string[]) {
  const app = express();
  app.set('trust proxy', setting);
  app.get('/ip', (req, res) => res.json({ ip: req.ip }));
  return app;
}

async function ipSeenFor(app: express.Express, forwardedFor: string): Promise<string> {
  const res = await request(app).get('/ip').set('X-Forwarded-For', forwardedFor);
  return (res.body as { ip: string }).ip;
}

describe('TRUST_PROXY', () => {
  it('defaults to one hop', () => {
    expect(trustProxyOf(undefined)).toBe(1);
  });

  it('accepts a hop count or a list of addresses, blocks and named ranges', () => {
    expect(trustProxyOf('2')).toBe(2);
    expect(trustProxyOf(' loopback, 10.0.0.0/8 ,2606:4700::/32, 192.0.2.1')).toEqual([
      'loopback',
      '10.0.0.0/8',
      '2606:4700::/32',
      '192.0.2.1',
    ]);
  });

  it.each(['true', '*', 'localhost', '10.0.0.0/33', '2606:4700::/129', '1.2.3.4/8/1', '11', ','])(
    'refuses %j without echoing it',
    (value) => {
      const result = parseEnv({ ...BASE, TRUST_PROXY: value });
      expect(result.ok).toBe(false);
      // A fixed message: a value never reaches the deploy log.
      if (!result.ok) {
        expect(result.errors).toEqual([
          'TRUST_PROXY: must be a hop count up to 10, or addresses, CIDR blocks, loopback, linklocal, uniquelocal',
        ]);
      }
    },
  );
});

describe('the caller as Render delivers it (#47)', () => {
  it('render.yaml sets TRUST_PROXY to a valid list', () => {
    expect(renderValue).toBeDefined();
    expect(Array.isArray(trustProxyOf(renderValue))).toBe(true);
  });

  it('one hop, the old setting, takes Render’s load balancer for the caller', async () => {
    const app = appTrusting(1);
    expect(await ipSeenFor(app, CHAINS.direct)).toBe('10.29.229.15');
    expect(await ipSeenFor(app, CHAINS.proxied)).toBe('10.30.78.128');
  });

  it.each(Object.entries(CHAINS))('the render.yaml list finds the client, %s', async (_, chain) => {
    const app = appTrusting(trustProxyOf(renderValue));
    expect(await ipSeenFor(app, chain)).toBe(CLIENT);
  });

  it('a forged X-Forwarded-For does not move the caller', async () => {
    const app = appTrusting(trustProxyOf(renderValue));
    // Cloudflare appends to what the caller sent, so a forgery sits to the left of the client.
    expect(await ipSeenFor(app, `198.51.100.1, ${CHAINS.direct}`)).toBe(CLIENT);
    expect(await ipSeenFor(app, `10.0.0.1, 104.16.0.1, ${CHAINS.proxied}`)).toBe(CLIENT);
  });
});
