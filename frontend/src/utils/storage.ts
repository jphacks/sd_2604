export interface RoomParticipant {
  id: string
  name: string
}

const KEYS = {
  DEVICE_ID: 'meetpoint.device-id',
  PARTICIPANT_NAME: 'meetpoint.participant-name',
  CREATOR_NAME: 'meetpoint-creator-name',
  LAST_ROOM_ID: 'meetpoint-last-room-id',
  roomParticipant: (roomId: string) => `meetpoint.room-participant.${roomId}`,
  roomOwner: (roomId: string) => `meetpoint.room-owner.${roomId}`,
} as const

// 端末の ID は 32 桁の 16 進数の乱数
const DEVICE_ID_PATTERN = /^[0-9a-f]{32}$/

function createRandomId(): string {
  // crypto.randomUUID() は https か localhost でしか使えないので、どこでも使える getRandomValues で作る
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// 端末ごとのidを取得or生成
export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'unknown-device'

  // 前はユーザーエージェントなどから作っていて、端末ごとに別の値になるとは限らなかった。その形の ID は作り直す
  const existing = window.localStorage.getItem(KEYS.DEVICE_ID)?.trim()
  if (existing && DEVICE_ID_PATTERN.test(existing)) return existing

  const next = createRandomId()
  window.localStorage.setItem(KEYS.DEVICE_ID, next)
  return next
}

// 参加者情報の読み書き
export function readRoomParticipant(roomId: string | null | undefined): RoomParticipant | null {
  if (!roomId || typeof window === 'undefined') return null

  try {
    const stored = window.localStorage.getItem(KEYS.roomParticipant(roomId))
    if (!stored) return null
    const parsed = JSON.parse(stored) as Partial<RoomParticipant>
    if (parsed.id?.trim() && parsed.name?.trim()) {
      return { id: parsed.id, name: parsed.name.trim() }
    }
  } catch {
    // ignore malformed data
  }
  return null
}

export function writeRoomParticipant(roomId: string, participant: RoomParticipant): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(KEYS.roomParticipant(roomId), JSON.stringify(participant))
}

// オーナーIDの読み書き
export function readRoomOwnerId(roomId: string | null | undefined): string | null {
  if (!roomId || typeof window === 'undefined') return null
  const stored = window.localStorage.getItem(KEYS.roomOwner(roomId))
  return stored?.trim() || null
}

export function writeRoomOwnerId(roomId: string, ownerId: string | null): void {
  if (typeof window === 'undefined') return
  if (!ownerId?.trim()) {
    window.localStorage.removeItem(KEYS.roomOwner(roomId))
    return
  }
  window.localStorage.setItem(KEYS.roomOwner(roomId), ownerId.trim())
}

// 退室時にルーム固有の永続化情報を削除
export function clearRoomSession(roomId: string | null | undefined): void {
  if (!roomId || typeof window === 'undefined') return
  window.localStorage.removeItem(KEYS.roomParticipant(roomId))
  window.localStorage.removeItem(KEYS.roomOwner(roomId))
  if (window.localStorage.getItem(KEYS.LAST_ROOM_ID) === roomId) {
    window.localStorage.removeItem(KEYS.LAST_ROOM_ID)
  }
}

// 使用者の記録
export function getStoredParticipantName(fallback: string = '自分', roomId?: string | null): string {
  if (typeof window === 'undefined') return fallback

  const roomUser = readRoomParticipant(roomId)
  if (roomUser) return roomUser.name

  const globalName = window.localStorage.getItem(KEYS.PARTICIPANT_NAME)
  return globalName?.trim() || fallback
}

export function saveLastParticipantName(name: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(KEYS.PARTICIPANT_NAME, name.trim())
}

// 参加者IDの解決
export function getOrCreateParticipantId(roomId?: string | null): string {
  if (typeof window === 'undefined') return 'unknown-user'

  const participant = readRoomParticipant(roomId)
  if (participant?.id) return participant.id

  const deviceId = getDeviceId()
  return roomId ? `${deviceId}-${roomId}` : `${deviceId}-global`
}
