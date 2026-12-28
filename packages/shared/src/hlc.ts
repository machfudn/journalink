/**
 * Hybrid Logical Clock (HLC)
 * Format: <13-digit-wallMs>-<4-digit-counter-hex>-<deviceId>
 * Total-ordered lexicographically so ties are impossible across devices.
 */

export interface HlcState {
  wallMs: number;
  counter: number;
  deviceId: string;
}

export interface ParsedHlc {
  wallMs: number;
  counter: number;
  deviceId: string;
}

const MAX_COUNTER = 0xffff;
const ZERO_HLC = '0000000000000-0000-000000';

export function sanitizeDeviceId(deviceId: string): string {
  const cleaned = deviceId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  return cleaned.length > 0 ? cleaned : 'dev000';
}

export function createHlc(deviceId: string, initialWallMs = 0): HlcState {
  return {
    wallMs: Math.max(0, Math.floor(initialWallMs)),
    counter: 0,
    deviceId: sanitizeDeviceId(deviceId),
  };
}

export function formatHlc(wallMs: number, counter: number, deviceId: string): string {
  const ts = Math.max(0, Math.floor(wallMs)).toString().padStart(13, '0');
  const cnt = Math.max(0, Math.min(MAX_COUNTER, counter)).toString(16).padStart(4, '0');
  return `${ts}-${cnt}-${sanitizeDeviceId(deviceId)}`;
}

export function parseHlc(hlc: string): ParsedHlc {
  if (!hlc) {
    return { wallMs: 0, counter: 0, deviceId: '' };
  }
  const parts = hlc.split('-');
  if (parts.length < 3) {
    return { wallMs: 0, counter: 0, deviceId: hlc };
  }
  const wallMs = Number.parseInt(parts[0] ?? '0', 10);
  const counter = Number.parseInt(parts[1] ?? '0', 16);
  const deviceId = parts.slice(2).join('-');
  return {
    wallMs: Number.isFinite(wallMs) ? wallMs : 0,
    counter: Number.isFinite(counter) ? counter : 0,
    deviceId,
  };
}

export function compareHlc(a: string, b: string): number {
  const pa = parseHlc(a || ZERO_HLC);
  const pb = parseHlc(b || ZERO_HLC);
  if (pa.wallMs !== pb.wallMs) return pa.wallMs < pb.wallMs ? -1 : 1;
  if (pa.counter !== pb.counter) return pa.counter < pb.counter ? -1 : 1;
  if (pa.deviceId !== pb.deviceId) return pa.deviceId < pb.deviceId ? -1 : 1;
  return 0;
}

export function maxHlc(a: string, b: string): string {
  return compareHlc(a, b) >= 0 ? a : b;
}

export function nextHlc(state: HlcState, nowMs = Date.now()): string {
  const physical = Math.floor(nowMs);
  if (physical > state.wallMs) {
    state.wallMs = physical;
    state.counter = 0;
  } else {
    state.counter = Math.min(MAX_COUNTER, state.counter + 1);
  }
  return formatHlc(state.wallMs, state.counter, state.deviceId);
}

export function receiveHlc(state: HlcState, remoteHlc: string, nowMs = Date.now()): void {
  const remote = parseHlc(remoteHlc);
  const physical = Math.floor(nowMs);

  if (physical > state.wallMs && physical > remote.wallMs) {
    state.wallMs = physical;
    state.counter = 0;
  } else if (remote.wallMs > state.wallMs) {
    state.wallMs = remote.wallMs;
    state.counter = remote.counter + 1;
  } else if (state.wallMs > remote.wallMs) {
    state.counter += 1;
  } else {
    state.counter = Math.max(state.counter, remote.counter) + 1;
  }
}

export function getZeroHlc(): string {
  return ZERO_HLC;
}
