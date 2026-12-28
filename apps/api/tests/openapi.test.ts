import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env.js';
import { app } from '../src/index.js';

const mockEnv: Env = {
  DB: {} as D1Database,
  JWT_SECRET: 'test-secret-key-with-at-least-32-characters-long',
  ALLOWED_ORIGINS: 'https://app.journalink.example,https://localhost,capacitor://localhost',
  COOKIE_SAME_SITE: 'Lax',
};

describe('OpenAPI & Swagger UI', () => {
  it('serves OpenAPI 3.1 spec with all endpoints and security schemes', async () => {
    const res = await app.request('/openapi.json', {}, mockEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');

    const spec = (await res.json()) as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, Record<string, unknown>>;
      components?: { securitySchemes?: Record<string, unknown> };
    };

    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.title).toBe('Journalink API');
    expect(spec.components?.securitySchemes).toHaveProperty('BearerAuth');
    expect(spec.components?.securitySchemes).toHaveProperty('RefreshCookie');

    const expectedPaths = [
      '/health',
      '/v1/auth/register',
      '/v1/auth/login',
      '/v1/auth/refresh',
      '/v1/auth/logout',
      '/v1/auth/me',
      '/v1/sync/push',
      '/v1/sync/pull',
      '/v1/sync/conflicts/resolve',
    ];
    for (const p of expectedPaths) {
      expect(spec.paths).toHaveProperty(p);
    }
  });

  it('serves hardened Swagger UI HTML at /docs with pinned version, SRI, validatorUrl null, and CSP', async () => {
    const res = await app.request('/docs', {}, mockEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');

    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain('https://cdn.jsdelivr.net');

    const html = await res.text();
    expect(html).toContain('swagger-ui-dist@5.18.2');
    expect(html).toContain('integrity="sha384-rcbEi6xgdPk0iWkAQzT2F3FeBJXdG+ydrawGlfHAFIZG7wU6aKbQaRewysYpmrlW"');
    expect(html).toContain('integrity="sha384-NXtFPpN61oWCuN4D42K6Zd5Rt2+uxeIT36R7kpXBuY9tLnZorzrJ4ykpqwJfgjpZ"');
    expect(html).toContain('validatorUrl: null');
    expect(html).toContain('/openapi.json');
  });

  it('sets strict default CSP on JSON API endpoints', async () => {
    const res = await app.request('/health', {}, mockEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
  });

  it('allows same-origin requests for Swagger Try it out without allowing foreign origins', async () => {
    const sameOriginRes = await app.request(
      'https://api.journalink.example/health',
      { headers: { Origin: 'https://api.journalink.example' } },
      mockEnv,
    );
    expect(sameOriginRes.status).toBe(200);
    // Same-origin does not need Access-Control-Allow-Origin echoed for cross-origin sharing
    expect(sameOriginRes.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const foreignRes = await app.request(
      'https://api.journalink.example/health',
      { headers: { Origin: 'https://evil.example' } },
      mockEnv,
    );
    expect(foreignRes.status).toBe(403);
  });
});
