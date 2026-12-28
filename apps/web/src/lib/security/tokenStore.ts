import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

const REFRESH_KEY = 'journalink_refresh_token';

// Short-lived JWT always stays in memory only (minimizes XSS exposure on Web)
let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform();
}

export async function getStoredRefreshToken(): Promise<string | null> {
  if (!isNativeAndroid()) return null; // Web uses HttpOnly cookie
  const { value } = await Preferences.get({ key: REFRESH_KEY });
  return value ?? null;
}

export async function setStoredRefreshToken(token: string | null): Promise<void> {
  if (!isNativeAndroid()) return;
  if (token) {
    await Preferences.set({ key: REFRESH_KEY, value: token });
  } else {
    await Preferences.remove({ key: REFRESH_KEY });
  }
}
