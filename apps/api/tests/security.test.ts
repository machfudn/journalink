import { describe, expect, it } from 'vitest';
import { app } from '../src/index.js';
import { hashPassword, verifyPassword } from '../src/lib/crypto.js';
import { signAccessToken, verifyAccessToken } from '../src/lib/jwt.js';
import { parseAllowedOrigins } from '../src/middleware/security.js';
import type { Env } from '../src/env.js';

const mockEnv: Env = {
  DB: {} as D1Database,
  JWT_SECRET: 'test-secret-key-with-at-least-32-characters-long',
  ALLOWED_ORIGINS: 'https://app.journalink.example,https://localhost,capacitor://localhost,*',
  COOKIE_SAME_SITE: 'Lax',
};

describe('strict CORS allowlist', () => {
  it('ignores wildcard entries in ALLOWED_ORIGINS', () => {
    const allowed = parseAllowedOrigins('https://app.journalink.example,*,https://localhost/');
    expect(allowed.has('*')).toBe(false);
    expect(allowed.has('https://app.journalink.example')).toBe(true);
    expect(allowed.has('https://localhost')).toBe(true);
  });

  it('allows official web frontend origin and sets exact CORS headers', async () => {
    const res = await app.request(
      '/health',
      { headers: { Origin: 'https://app.journalink.example' } },
      mockEnv,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://app.journalink.example');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('Vary')).toBe('Origin');
  });

  it('allows Capacitor Android origin https://localhost', async () => {
    const res = await app.request(
      '/health',
      { method: 'OPTIONS', headers: { Origin: 'https://localhost' } },
      mockEnv,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');
  });

  it('rejects foreign and spoofed origins with 403 and no CORS header', async () => {
    const origins = [
      'https://evil.example',
      'https://app.journalink.example.evil.com',
      'http://localhost:3000',
    ];
    for (const origin of origins) {
      const res = await app.request('/health', { headers: { Origin: origin } }, mockEnv);
      expect(res.status).toBe(403);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
  });

  it('rejects preflight OPTIONS without an allowlisted Origin', async () => {
    const res = await app.request('/health', { method: 'OPTIONS' }, mockEnv);
    expect(res.status).toBe(403);
  });
});

describe('auth crypto helpers', () => {
  it('hashes and verifies password with PBKDF2-SHA256', async () => {
    const hash = await hashPassword('RahasiaKuat123!');
    expect(hash.startsWith('pbkdf2_sha256$100000$')).toBe(true);
    expect(await verifyPassword('RahasiaKuat123!', hash)).toBe(true);
    expect(await verifyPassword('SalahPassword', hash)).toBe(false);
  });

  it('signs and verifies HS256 JWT access token', async () => {
    const now = 1_700_000_000_000;
    const token = await signAccessToken('user-1', 'a@example.com', mockEnv.JWT_SECRET, now);
    const ok = await verifyAccessToken(token, mockEnv.JWT_SECRET, now + 1000);
    expect(ok?.sub).toBe('user-1');
    const expired = await verifyAccessToken(token, mockEnv.JWT_SECRET, now + 16 * 60 * 1000);
    expect(expired).toBeNull();
    const tampered = await verifyAccessToken(token + 'x', mockEnv.JWT_SECRET, now + 1000);
    expect(tampered).toBeNull();
  });
});
