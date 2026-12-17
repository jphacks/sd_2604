// 端末から受け取る値の確かめ（#95）。
// 確かめずに部屋へ保存すると、数でない緯度などが全員の画面に配られ、地図ごと画面が止まる。

/** 遅れの調整で、1 回に足せる分の上限（前後とも） */
export const MAX_DELAY_ADJUST_MINUTES = 24 * 60;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isInRange(value: unknown, min: number, max: number): value is number {
  return isFiniteNumber(value) && value >= min && value <= max;
}

/** 省略してよい値。null か undefined なら通す */
function isOptional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || value === null || check(value);
}

/**
 * 位置の同期（/sync）の体のうち、受け付けられない最初の項目の名前を返す。すべて受け付けられれば null。
 * 緯度・経度は必ず要る。速さ・到着予定・方角・目的地は、数か null（省略）だけを受け付ける。
 */
export function findInvalidSyncField(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return 'body';
  const value = body as Record<string, unknown>;

  if (!isInRange(value.userLat, -90, 90)) return 'userLat';
  if (!isInRange(value.userLng, -180, 180)) return 'userLng';
  if (!isOptional(value.speed, (speed) => isInRange(speed, 0, Number.MAX_VALUE))) return 'speed';
  if (!isOptional(value.etaMinutes, (eta) => isInRange(eta, 0, Number.MAX_VALUE))) return 'etaMinutes';
  if (!isOptional(value.bearingDegrees, (bearing) => isInRange(bearing, 0, 360))) return 'bearingDegrees';
  if (!isOptional(value.targetLat, (lat) => isInRange(lat, -90, 90))) return 'targetLat';
  if (!isOptional(value.targetLng, (lng) => isInRange(lng, -180, 180))) return 'targetLng';
  if (value.userName !== undefined && typeof value.userName !== 'string') return 'userName';
  if (value.paceIsEstimated !== undefined && typeof value.paceIsEstimated !== 'boolean') return 'paceIsEstimated';
  if (value.locationJammed !== undefined && typeof value.locationJammed !== 'boolean') return 'locationJammed';
  return null;
}

/** 遅れの調整（/delay）で足す分として受け付けられるか。整数で、1 日以内 */
export function isValidDelayAdjustment(addMinutes: unknown): addMinutes is number {
  return Number.isInteger(addMinutes) && Math.abs(addMinutes as number) <= MAX_DELAY_ADJUST_MINUTES;
}
