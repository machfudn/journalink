import type { AuthUser, SyncPullResponse, SyncPushRequest, SyncPushResponse } from '@journalink/shared';
import {
  getAccessToken,
  getStoredRefreshToken,
  isNativeAndroid,
  setAccessToken,
  setStoredRefreshToken,
} from '../security/tokenStore.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || 'http://127.0.0.1:8787';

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

let refreshPromise: Promise<boolean> | null = null;

export async function tryRefreshSession(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const storedRefresh = await getStoredRefreshToken();
      const res = await fetch(`${API_BASE}/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': isNativeAndroid() ? 'android' : 'web',
        },
        body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
      });
      if (!res.ok) {
        setAccessToken(null);
        await setStoredRefreshToken(null);
        return false;
      }
      const data = (await res.json()) as AuthResponse;
      setAccessToken(data.accessToken);
      if (data.refreshToken) await setStoredRefreshToken(data.refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function apiFetch(path: string, init: RequestInit = {}, retryOn401 = true): Promise<Response> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...baseHeaders(),
      ...(init.headers as Record<string, string> | undefined),
    },
  });

  if (res.status === 401 && retryOn401 && (await tryRefreshSession())) {
    return apiFetch(path, init, false);
  }
  return res;
}

export async function registerApi(
  email: string,
  password: string,
  displayName: string,
  deviceId: string,
): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/v1/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: baseHeaders(),
    body: JSON.stringify({ email, password, displayName, deviceId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mendaftar');
  setAccessToken(data.accessToken);
  if (data.refreshToken) await setStoredRefreshToken(data.refreshToken);
  return data as AuthResponse;
}

export async function loginApi(email: string, password: string, deviceId: string): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/v1/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: baseHeaders(),
    body: JSON.stringify({ email, password, deviceId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Email atau password salah');
  setAccessToken(data.accessToken);
  if (data.refreshToken) await setStoredRefreshToken(data.refreshToken);
  return data as AuthResponse;
}

export async function logoutApi(): Promise<void> {
  const storedRefresh = await getStoredRefreshToken();
  await fetch(`${API_BASE}/v1/auth/logout`, {
    method: 'POST',
    credentials: 'include',
    headers: baseHeaders(),
    body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
  }).catch(() => {});
  setAccessToken(null);
  await setStoredRefreshToken(null);
}

export async function fetchMeApi(): Promise<AuthUser | null> {
  const res = await apiFetch('/v1/auth/me');
  if (!res.ok) return null;
  const data = (await res.json()) as { user: AuthUser };
  return data.user;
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
