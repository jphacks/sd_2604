import type { Destination, DestinationInput, LocationSyncPayload, MapState } from '../types/index'
import { readRoomMemberKey } from '../utils/storage'

export interface CreateRoomRequest {
  title: string
  targetName: string
  targetLat: number
  targetLng: number
  meetingTime: string
  destinationName?: string | null
  destinationAddress?: string | null
  ownerId?: string
  ownerName?: string
  /** ルームのパスワード（任意）。決めると、参加するときにパスワードが必要になる（#56） */
  password?: string
}

export interface JoinRoomRequest {
  userId: string
  userName: string
  password?: string
}

export interface JoinRoomResponse {
  success: boolean
  userId?: string
  userName?: string
  /** 参加者の鍵。ルームの API を使うときに付ける（#56） */
  memberKey?: string
  room?: { id: string; ownerId?: string | null }
}

/** 参加する前に見られる、ルームの情報 */
export interface RoomSummary {
  requiresPassword: boolean
}

/** 鍵がない・使えなくなった（退室した・鍵を配る前のルームなど）。参加し直してもらう */
export class UnauthorizedError extends Error {
  constructor() {
    super('Unauthorized')
    this.name = 'UnauthorizedError'
  }
}

export type JoinRoomErrorCode = 'password_required' | 'invalid_password' | 'too_many_attempts' | 'unknown'

/** 参加できなかった理由 */
export class JoinRoomError extends Error {
  readonly code: JoinRoomErrorCode

  constructor(code: JoinRoomErrorCode) {
    super(`Join room failed: ${code}`)
    this.name = 'JoinRoomError'
    this.code = code
  }
}

export interface CreateRoomResponse {
  success: boolean
  roomId?: string
  /** オーナー（作った人）の参加者 ID と鍵 */
  userId?: string
  memberKey?: string
  room?: {
    id: string
    title: string
    targetName: string
    targetLat: number
    targetLng: number
    meetingTime: string
    members: Record<string, unknown>
  }
  error?: string
}

export class MapApiClient {
  private readonly baseUrl: string
  private readonly request: typeof fetch
  private readonly getMemberKey: (roomId: string) => string | null

  constructor(baseUrl: string, request: typeof fetch = fetch, getMemberKey: (roomId: string) => string | null = readRoomMemberKey) {
    this.baseUrl = baseUrl
    this.request = request.bind(globalThis)
    this.getMemberKey = getMemberKey
  }

  /** ルームの API に付けるヘッダー。参加したときに受け取った鍵があれば付ける */
  private headers(roomId?: string | null): Record<string, string> {
    const key = roomId ? this.getMemberKey(roomId) : null
    return { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }
  }

  async createRoom(payload: CreateRoomRequest): Promise<CreateRoomResponse> {
    const response = await this.request(`${this.baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    if (!response.ok) {
      throw new Error(`Room creation failed: ${response.status}`)
    }

    return (await response.json()) as CreateRoomResponse
  }

  /** 参加する前に、パスワードがいるかを調べる */
  async getRoomSummary(roomId: string): Promise<RoomSummary> {
    const response = await this.request(`${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}`)
    if (!response.ok) throw new Error(`Room summary request failed: ${response.status}`)
    const value = (await response.json()) as { requiresPassword?: unknown }
    return { requiresPassword: value.requiresPassword === true }
  }

  async joinRoom(roomId: string, payload: JoinRoomRequest): Promise<JoinRoomResponse> {
    // もう参加している端末は、鍵を付けて送ると、パスワードなしで参加し直せる
    const response = await this.request(`${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}/join`, {
      method: 'POST',
      headers: this.headers(roomId),
      body: JSON.stringify(payload),
    })

    if (response.status === 401 || response.status === 429) {
      const value = (await response.json().catch(() => null)) as { error?: unknown } | null
      const code = value?.error
      throw new JoinRoomError(
        code === 'password_required' || code === 'invalid_password' || code === 'too_many_attempts' ? code : 'unknown',
      )
    }

    if (!response.ok) {
      throw new Error(`Join room failed: ${response.status}`)
    }

    return (await response.json()) as JoinRoomResponse
  }

  async leaveRoom(roomId: string, userId: string): Promise<void> {
    const response = await this.request(`${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}/leave`, {
      method: 'POST',
      headers: this.headers(roomId),
      body: JSON.stringify({ userId }),
    })

    // 401 は、鍵が使えない（もう参加者でない）ので、退室できたのと同じ
    if (!response.ok && response.status !== 404 && response.status !== 401) {
      throw new Error(`Leave room failed: ${response.status}`)
    }
  }

  async getMapState(roomId?: string | null): Promise<MapState> {
    const endpoint = roomId ? `${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}/map-state` : `${this.baseUrl}/api/map-state`
    const response = await this.request(endpoint, { headers: this.headers(roomId) })
    if (response.status === 401) throw new UnauthorizedError()
    if (!response.ok) throw new Error(`Map state request failed: ${response.status}`)

    const value = (await response.json()) as Partial<MapState> & { targetName?: string | null; destinationName?: string | null }
    if (!Array.isArray(value.members)) throw new Error('Invalid map state response')

    return {
      destination: this.validateDestination(value.destination),
      destinationName: typeof value.destinationName === 'string' && value.destinationName.trim()
        ? value.destinationName.trim()
        : typeof value.targetName === 'string' && value.targetName.trim()
          ? value.targetName.trim()
          : null,
      destinationAddress: typeof value.destinationAddress === 'string' && value.destinationAddress.trim()
        ? value.destinationAddress.trim()
        : null,
      meetingTime: typeof value.meetingTime === 'string' && Number.isFinite(Date.parse(value.meetingTime))
        ? value.meetingTime
        : null,
      ownerId: typeof value.ownerId === 'string' && value.ownerId.trim() ? value.ownerId.trim() : null,
      members: value.members,
    }
  }

  async updateDestination(roomId: string | null | undefined, destination: DestinationInput): Promise<DestinationInput> {
    const endpoint = roomId
      ? `${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}/destination`
      : `${this.baseUrl}/api/destination`
    const response = await this.request(endpoint, {
      method: 'PUT',
      headers: this.headers(roomId),
      body: JSON.stringify(destination),
    })
    if (response.status === 401) throw new UnauthorizedError()
    if (!response.ok) throw new Error(`Destination update failed: ${response.status}`)

    const value = (await response.json()) as { destination?: unknown; destinationName?: unknown; destinationAddress?: unknown }
    const updatedDestination = this.validateDestination(value.destination)
    if (!updatedDestination) throw new Error('Invalid destination response')

    return {
      ...updatedDestination,
      name: typeof value.destinationName === 'string' ? value.destinationName : null,
      address: typeof value.destinationAddress === 'string' ? value.destinationAddress : null,
    }
  }

  async updateMeetingTime(roomId: string | null | undefined, meetingTime: string | null, userId?: string | null): Promise<string | null> {
    const endpoint = roomId
      ? `${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}/meeting-time`
      : `${this.baseUrl}/api/meeting-time`
    const response = await this.request(endpoint, {
      method: 'PUT',
      headers: this.headers(roomId),
      body: JSON.stringify({ meetingTime, userId: userId ?? null }),
    })
    if (response.status === 401) throw new UnauthorizedError()
    if (!response.ok) throw new Error(`Meeting time update failed: ${response.status}`)

    const value = (await response.json()) as { meetingTime?: unknown }
    if (value.meetingTime === null) return null
    if (typeof value.meetingTime !== 'string' || !Number.isFinite(Date.parse(value.meetingTime))) {
      throw new Error('Invalid meeting time response')
    }
    return value.meetingTime
  }

  async syncLocation(roomId: string | null | undefined, payload: LocationSyncPayload): Promise<void> {
    const endpoint = roomId
      ? `${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}/sync`
      : `${this.baseUrl}/api/location/sync`
    const response = await this.request(endpoint, {
      method: 'POST',
      headers: this.headers(roomId),
      body: JSON.stringify(payload),
    })
    if (response.status === 401) throw new UnauthorizedError()
    if (!response.ok) throw new Error(`Location sync failed: ${response.status}`)
  }

  async applyDelay(roomId: string | null | undefined, userId: string, addMinutes: number): Promise<void> {
    if (!roomId) return

    const response = await this.request(`${this.baseUrl}/api/rooms/${encodeURIComponent(roomId)}/delay`, {
      method: 'POST',
      headers: this.headers(roomId),
      body: JSON.stringify({ userId, addMinutes }),
    })

    if (response.status === 401) throw new UnauthorizedError()
    if (!response.ok) throw new Error(`Delay update failed: ${response.status}`)
  }

  private validateDestination(value: unknown): Destination | null {
    if (value === null || value === undefined) return null
    if (typeof value !== 'object') throw new Error('Invalid destination coordinates')

    const coordinates = value as Partial<Destination>
    if (
      typeof coordinates.lat !== 'number' ||
      typeof coordinates.lng !== 'number' ||
      !Number.isFinite(coordinates.lat) ||
      !Number.isFinite(coordinates.lng) ||
      coordinates.lat < -90 ||
      coordinates.lat > 90 ||
      coordinates.lng < -180 ||
      coordinates.lng > 180
    ) {
      throw new Error('Invalid destination coordinates')
    }

    return { lat: coordinates.lat, lng: coordinates.lng }
  }
}
