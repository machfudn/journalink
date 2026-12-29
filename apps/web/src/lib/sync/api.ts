import type { AuthUser, SyncPullResponse, SyncPushRequest, SyncPushResponse } from '@journalink/shared';
import {
  getAccessToken,
  getStoredRefreshToken,
  isNativeAndroid,
  setAccessToken,
  setStoredRefreshToken,
} from '../security/tokenStore.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || 'http://127.0.0.1:8787';
const AUTH_TIMEOUT_MS = 10_000;
const SYNC_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = AUTH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const externalSignal = init.signal;
  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
  }
}

interface AuthResponse {
  accessToken: string;
  refreshToken?: string;
  user: AuthUser;
}

function baseHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Client-Platform': isNativeAndroid() ? 'android' : 'web',
  };
  const token = getAccessToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

export type RefreshResult = 'ok' | 'unauthorized' | 'transient_error';

export interface RefreshOutcome {
  status: RefreshResult;
  user?: AuthUser;
}

export class SessionExpiredError extends Error {
  constructor(message = 'Sesi login berakhir. Silakan login ulang.') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

interface AuthEventHandlers {
  onSessionExpired?: (message: string) => void;
  onRemoteLogout?: () => void;
}

type AuthBroadcastMessage =
  | { type: 'REFRESHED'; at: number }
  | { type: 'LOGGED_OUT'; at: number }
  | { type: 'SESSION_EXPIRED'; message: string; at: number };

let authHandlers: AuthEventHandlers = {};
let authChannel: BroadcastChannel | null = null;
let refreshPromise: Promise<RefreshOutcome> | null = null;

function ensureAuthChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined' || isNativeAndroid()) return null;
  if (!authChannel) {
    authChannel = new BroadcastChannel('journalink_auth');
    authChannel.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'LOGGED_OUT') {
        setAccessToken(null);
        authHandlers.onRemoteLogout?.();
      } else if (msg.type === 'SESSION_EXPIRED') {
        setAccessToken(null);
        authHandlers.onSessionExpired?.(msg.message);
      }
    };
  }
  return authChannel;
}

function broadcastAuth(message: AuthBroadcastMessage): void {
  try {
    ensureAuthChannel()?.postMessage(message);
  } catch {
    // Ignore broadcast failures on restricted webviews
  }
}

export function setAuthEventHandlers(handlers: AuthEventHandlers): void {
  authHandlers = handlers;
  ensureAuthChannel();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    return navigator.locks.request('journalink_auth_refresh', fn);
  }
  return fn();
}

async function performRefreshRequest(attempt = 0): Promise<RefreshOutcome> {
  const storedRefresh = await getStoredRefreshToken();
  const res = await fetchWithTimeout(
    `${API_BASE}/v1/auth/refresh`,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Platform': isNativeAndroid() ? 'android' : 'web',
      },
      body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
    },
    AUTH_TIMEOUT_MS,
  );

  if (res.status === 409 && attempt < 1) {
    await sleep(350);
    return performRefreshRequest(attempt + 1);
  }

  if (res.status === 401 || res.status === 403) {
    setAccessToken(null);
    await setStoredRefreshToken(null);
    return { status: 'unauthorized' };
  }

  if (!res.ok) {
    return { status: 'transient_error' };
  }

  const data = (await res.json()) as AuthResponse;
  setAccessToken(data.accessToken);
  if (data.refreshToken) await setStoredRefreshToken(data.refreshToken);
  broadcastAuth({ type: 'REFRESHED', at: Date.now() });
  return { status: 'ok', user: data.user };
}

export async function tryRefreshSessionWithUser(
  options: { notifyOnFail?: boolean } = {},
): Promise<RefreshOutcome> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const result = await withRefreshLock(() => performRefreshRequest(0));
      if (result.status === 'unauthorized' && options.notifyOnFail) {
        const message = 'Sesi login berakhir. Catatan lokal tetap aman — login ulang untuk sinkronisasi.';
        broadcastAuth({ type: 'SESSION_EXPIRED', message, at: Date.now() });
        authHandlers.onSessionExpired?.(message);
      }
      return result;
    } catch {
      return { status: 'transient_error' };
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function tryRefreshSessionDetailed(
  options: { notifyOnFail?: boolean } = {},
): Promise<RefreshResult> {
  return (await tryRefreshSessionWithUser(options)).status;
}

export async function tryRefreshSession(
  options: { notifyOnFail?: boolean } = {},
): Promise<boolean> {
  return (await tryRefreshSessionDetailed(options)) === 'ok';
}

async function apiFetch(
  path: string,
  init: RequestInit = {},
  retryOn401 = true,
  timeoutMs = SYNC_TIMEOUT_MS,
): Promise<Response> {
  const res = await fetchWithTimeout(
    `${API_BASE}${path}`,
    {
      ...init,
      credentials: 'include',
      headers: {
        ...baseHeaders(),
        ...(init.headers as Record<string, string> | undefined),
      },
    },
    timeoutMs,
  );

  if (res.status === 401 && retryOn401) {
    const refreshResult = await tryRefreshSessionDetailed({ notifyOnFail: true });
    if (refreshResult === 'ok') {
      return apiFetch(path, init, false, timeoutMs);
    }
    if (refreshResult === 'unauthorized') {
      throw new SessionExpiredError();
    }
  }
  return res;
}

export async function registerApi(
  email: string,
  password: string,
  displayName: string,
  deviceId: string,
): Promise<AuthResponse> {
  const res = await fetchWithTimeout(
    `${API_BASE}/v1/auth/register`,
    {
      method: 'POST',
      credentials: 'include',
      headers: baseHeaders(),
      body: JSON.stringify({ email, password, displayName, deviceId }),
    },
    AUTH_TIMEOUT_MS,
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mendaftar');
  setAccessToken(data.accessToken);
  if (data.refreshToken) await setStoredRefreshToken(data.refreshToken);
  return data as AuthResponse;
}

export async function loginApi(email: string, password: string, deviceId: string): Promise<AuthResponse> {
  const res = await fetchWithTimeout(
    `${API_BASE}/v1/auth/login`,
    {
      method: 'POST',
      credentials: 'include',
      headers: baseHeaders(),
      body: JSON.stringify({ email, password, deviceId }),
    },
    AUTH_TIMEOUT_MS,
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Email atau password salah');
  setAccessToken(data.accessToken);
  if (data.refreshToken) await setStoredRefreshToken(data.refreshToken);
  return data as AuthResponse;
}

export async function logoutApi(): Promise<void> {
  const storedRefresh = await getStoredRefreshToken();
  await fetchWithTimeout(
    `${API_BASE}/v1/auth/logout`,
    {
      method: 'POST',
      credentials: 'include',
      headers: baseHeaders(),
      body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
    },
    AUTH_TIMEOUT_MS,
  ).catch(() => {});
  setAccessToken(null);
  await setStoredRefreshToken(null);
  broadcastAuth({ type: 'LOGGED_OUT', at: Date.now() });
}

export async function fetchMeApi(): Promise<AuthUser | null> {
  try {
    const res = await apiFetch('/v1/auth/me');
    if (!res.ok) return null;
    const data = (await res.json()) as { user: AuthUser };
    return data.user;
  } catch (err) {
    if (err instanceof SessionExpiredError) return null;
    throw err;
  }
}

export async function pushSyncApi(payload: SyncPushRequest): Promise<SyncPushResponse> {
  const res = await apiFetch('/v1/sync/push', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Gagal push sinkronisasi');
  }
  return (await res.json()) as SyncPushResponse;
}

export async function pullSyncApi(cursor: number, limit = 200): Promise<SyncPullResponse> {
  const res = await apiFetch(`/v1/sync/pull?cursor=${encodeURIComponent(cursor)}&limit=${limit}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Gagal pull sinkronisasi');
  }
  return (await res.json()) as SyncPullResponse;
}

export async function resolveConflictApi(snapshotId: string): Promise<void> {
  const res = await apiFetch('/v1/sync/conflicts/resolve', {
    method: 'POST',
    body: JSON.stringify({ snapshotId }),
  });
  if (!res.ok) {
    throw new Error('Gagal menandai konflik selesai');
  }
}
