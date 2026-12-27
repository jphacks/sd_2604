import { Hono } from 'hono';
import { cors } from 'hono/cors';

interface CloudflareBindings {
  meetpoint_rooms?: KVNamespace;
  ALLOWED_ORIGINS?: string;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://sd2604-frontend.pages.dev',
  'https://motsuku.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

function getAllowedOrigins(env?: CloudflareBindings): Set<string> {
  const allowed = new Set(DEFAULT_ALLOWED_ORIGINS);
  if (env?.ALLOWED_ORIGINS) {
    for (const item of env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = item.trim();
      if (trimmed) allowed.add(trimmed);
    }
  }
  return allowed;
}

const app = new Hono<{ Bindings: CloudflareBindings }>();
app.use(
  '*',
  cors({
    origin: (origin, c) => {
      if (!origin) return '';
      return getAllowedOrigins(c.env).has(origin) ? origin : '';
    },
    allowHeaders: ['Content-Type', 'Authorization', 'X-Room-Token'],
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  }),
);

app.get('/', (c) => c.text('Backend API is running!'));

interface MemberStatus {
  id: string;
  name: string;
  delayMinutes: number;
  lat: number | null;
  lng: number | null;
  speed: number | null;
  etaMinutes?: number | null;
  paceIsEstimated?: boolean;
  bearingDegrees?: number | null;
  locationJammed?: boolean;
  isWithin500m: boolean;
  status: 'on_the_way' | 'arrived';
  updatedAt: string;
}

interface Room {
  id: string;
  ownerId: string | null;
  title: string;
  targetName: string;
  destinationName: string | null;
  destinationAddress: string | null;
  targetLat: number;
  targetLng: number;
  meetingTime: string | null;
  createdAt?: string;
  expiresAt?: string;
  members: Record<string, MemberStatus>;
  memberTokens?: Record<string, string>;
}

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_MEETING_TIME_OFFSET_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_ROOM_GRACE_MS = 60 * 60 * 1000;
const MIN_KV_TTL_SECONDS = 60;

const roomsStore: Record<string, Room> = {};

function generateAuthToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function readRequestToken(headers: Headers): string {
  const direct = headers.get('x-room-token')?.trim();
  if (direct) return direct;
  const auth = headers.get('authorization')?.trim() ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function verifyMemberToken(room: Room, userId: string | null | undefined, token: string): boolean {
  if (!room.memberTokens) return true;
  if (!userId) return false;
  const expected = room.memberTokens[userId];
  if (!expected) return false;
  return token.length > 0 && token === expected;
}

function toPublicRoom(room: Room) {
  const { memberTokens: _memberTokens, ...publicFields } = room;
  return {
    ...publicFields,
    ownerId: room.ownerId ?? null,
    members: Object.values(room.members),
  };
}

function isMeetingTimeWithinLimit(meetingMs: number, createdAt?: string, nowMs: number = Date.now()): boolean {
  const createdMs = createdAt ? Date.parse(createdAt) : Number.NaN;
  const baseMs = Number.isFinite(createdMs) ? createdMs : nowMs;
  return meetingMs <= baseMs + MAX_MEETING_TIME_OFFSET_MS;
}

function computeRoomExpiresAt(
  meetingTime: string | null | undefined,
  createdAt?: string,
  nowMs: number = Date.now(),
): string {
  const createdMs = createdAt ? Date.parse(createdAt) : Number.NaN;
  const baseMs = Number.isFinite(createdMs) ? createdMs : nowMs;
  const maxExpiresMs = baseMs + MAX_MEETING_TIME_OFFSET_MS + ROOM_TTL_MS;

  const meetingMs = meetingTime ? Date.parse(meetingTime) : Number.NaN;
  if (Number.isFinite(meetingMs)) {
    const rawExpiresMs = Math.max(meetingMs + ROOM_TTL_MS, nowMs + MIN_ROOM_GRACE_MS);
    return new Date(Math.min(rawExpiresMs, maxExpiresMs)).toISOString();
  }

  const rawExpiresMs = Math.max(baseMs + ROOM_TTL_MS, nowMs + MIN_ROOM_GRACE_MS);
  return new Date(Math.min(rawExpiresMs, maxExpiresMs)).toISOString();
}

function getEffectiveExpiresAtMs(room: Room): number | null {
  if (room.expiresAt) {
    const parsed = Date.parse(room.expiresAt);
    if (Number.isFinite(parsed)) return parsed;
  }

  if (room.meetingTime) {
    const meetingMs = Date.parse(room.meetingTime);
    if (Number.isFinite(meetingMs)) return meetingMs + ROOM_TTL_MS;
  }

  if (room.createdAt) {
    const createdMs = Date.parse(room.createdAt);
    if (Number.isFinite(createdMs)) return createdMs + ROOM_TTL_MS;
  }

  return null;
}

function isRoomExpired(room: Room, nowMs: number = Date.now()): boolean {
  const expiresAtMs = getEffectiveExpiresAtMs(room);
  return expiresAtMs !== null && expiresAtMs <= nowMs;
}

async function getRoomById(roomId: string, env?: CloudflareBindings): Promise<Room | undefined> {
  if (env?.meetpoint_rooms) {
    const stored = await env.meetpoint_rooms.get(`room:${roomId}`);
    if (!stored) {
      return undefined;
    }

    const room = JSON.parse(stored) as Room;
    if (isRoomExpired(room)) {
      delete roomsStore[roomId];
      await env.meetpoint_rooms.delete(`room:${roomId}`);
      return undefined;
    }

    return room;
  }

  const localRoom = roomsStore[roomId];
  if (localRoom && isRoomExpired(localRoom)) {
    delete roomsStore[roomId];
    return undefined;
  }

  return localRoom;
}

async function saveRoom(room: Room, env?: CloudflareBindings): Promise<void> {
  const nowMs = Date.now();
  let expiresAtMs = getEffectiveExpiresAtMs(room);
  if (expiresAtMs === null) {
    room.expiresAt = computeRoomExpiresAt(room.meetingTime, room.createdAt, nowMs);
    expiresAtMs = Date.parse(room.expiresAt);
  }

  if (expiresAtMs <= nowMs) {
    delete roomsStore[room.id];
    if (env?.meetpoint_rooms) {
      await env.meetpoint_rooms.delete(`room:${room.id}`);
    }
    return;
  }

  roomsStore[room.id] = room;

  if (env?.meetpoint_rooms) {
    const remainingSeconds = Math.ceil((expiresAtMs - nowMs) / 1000);
    const expirationTtl = Math.max(MIN_KV_TTL_SECONDS, remainingSeconds);
    await env.meetpoint_rooms.put(`room:${room.id}`, JSON.stringify(room), { expirationTtl });
  }
}

async function deleteRoom(roomId: string, env?: CloudflareBindings): Promise<void> {
  delete roomsStore[roomId];

  if (env?.meetpoint_rooms) {
    await env.meetpoint_rooms.delete(`room:${roomId}`);
  }
}

function getDistanceMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) *
    Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

app.post('/api/rooms', async (c) => {
  try {
    const body = await c.req.json<{
      title: string;
      targetName: string;
      targetLat: number;
      targetLng: number;
      meetingTime: string;
      destinationName?: string | null;
      destinationAddress?: string | null;
      ownerId?: string | null;
      ownerName?: string | null;
    }>();

    let roomId = '';
    do {
      roomId = crypto.randomUUID().split('-')[0];
    } while (await getRoomById(roomId, c.env));

    const ownerId = (body.ownerId && body.ownerId.trim()) || `owner_${crypto.randomUUID()}`;

    const nowIso = new Date().toISOString();
    const parsedMeetingMs = body.meetingTime ? Date.parse(body.meetingTime) : Number.NaN;
    if (body.meetingTime && (!Number.isFinite(parsedMeetingMs) || !isMeetingTimeWithinLimit(parsedMeetingMs, nowIso))) {
      return c.json({ success: false, error: 'Meeting time must be within 7 days' }, 400);
    }

    const ownerName = body.ownerName?.trim() || 'オーナー';
    const ownerToken = generateAuthToken();
    const ownerMember: MemberStatus = {
      id: ownerId,
      name: ownerName,
      delayMinutes: 0,
      lat: null,
      lng: null,
      speed: null,
      etaMinutes: null,
      paceIsEstimated: false,
      bearingDegrees: null,
      locationJammed: false,
      isWithin500m: false,
      status: 'on_the_way',
      updatedAt: nowIso,
    };

    const newRoom: Room = {
      id: roomId,
      ownerId,
      title: body.title || '待ち合わせ',
      targetName: body.targetName || '目的地',
      destinationName: body.destinationName?.trim() || body.targetName?.trim() || '目的地',
      destinationAddress: body.destinationAddress?.trim() || null,
      targetLat: body.targetLat,
      targetLng: body.targetLng,
      meetingTime: body.meetingTime,
      createdAt: nowIso,
      expiresAt: computeRoomExpiresAt(body.meetingTime, nowIso),
      members: { [ownerId]: ownerMember },
      memberTokens: { [ownerId]: ownerToken },
    };

    roomsStore[roomId] = newRoom;
    await saveRoom(newRoom, c.env);
    return c.json({ success: true, roomId, authToken: ownerToken, room: toPublicRoom(newRoom) });
  } catch {
    return c.json({ success: false, error: 'Invalid payload' }, 400);
  }
});

app.get('/api/rooms/:roomId', async (c) => {
  const roomId = c.req.param('roomId');
  const room = await getRoomById(roomId, c.env);

  if (!room) {
    return c.json({ success: false, message: 'Room not found' }, 404);
  }

  return c.json(toPublicRoom(room));
});

app.post('/api/rooms/:roomId/join', async (c) => {
  const roomId = c.req.param('roomId');
  const body = await c.req.json<{ userId?: string; userName?: string }>();

  const room = await getRoomById(roomId, c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);

  const userId = body.userId || 'user_' + crypto.randomUUID();
  const userName = body.userName || '参加者';
  const existingMember = room.members[userId];
  const requestToken = readRequestToken(c.req.raw.headers);

  if (existingMember && room.memberTokens?.[userId] && requestToken !== room.memberTokens[userId]) {
    return c.json({ success: false, error: 'Invalid member token' }, 403);
  }

  const memberToken = room.memberTokens?.[userId] ?? generateAuthToken();
  const newMember: MemberStatus = {
    id: userId,
    name: userName,
    delayMinutes: existingMember?.delayMinutes ?? 0,
    lat: existingMember?.lat ?? null,
    lng: existingMember?.lng ?? null,
    speed: existingMember?.speed ?? null,
    etaMinutes: existingMember?.etaMinutes ?? null,
    paceIsEstimated: existingMember?.paceIsEstimated ?? false,
    bearingDegrees: existingMember?.bearingDegrees ?? null,
    locationJammed: existingMember?.locationJammed ?? false,
    isWithin500m: existingMember?.isWithin500m ?? false,
    status: existingMember?.status ?? 'on_the_way',
    updatedAt: new Date().toISOString(),
  };

  room.members[userId] = newMember;
  room.memberTokens = { ...(room.memberTokens ?? {}), [userId]: memberToken };
  await saveRoom(room, c.env);

  return c.json({
    success: true,
    userId,
    userName,
    authToken: memberToken,
    room: toPublicRoom(room),
  });
});

app.post('/api/rooms/:roomId/leave', async (c) => {
  const roomId = c.req.param('roomId');
  let body: { userId?: unknown };
  try {
    body = await c.req.json<{ userId?: unknown }>();
  } catch {
    return c.json({ success: false, error: 'Invalid payload' }, 400);
  }

  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  if (!userId) {
    return c.json({ success: false, error: 'userId is required' }, 400);
  }

  const room = await getRoomById(roomId, c.env);
  if (!room) {
    return c.json({ success: false, message: 'Room not found' }, 404);
  }

  const token = readRequestToken(c.req.raw.headers);
  if (!verifyMemberToken(room, userId, token)) {
    return c.json({ success: false, error: 'Unauthorized member token' }, 403);
  }

  delete room.members[userId];
  if (room.memberTokens) {
    delete room.memberTokens[userId];
  }
  const remainingMembers = Object.values(room.members);

  if (remainingMembers.length === 0) {
    await deleteRoom(roomId, c.env);
    return c.json({
      success: true,
      roomDeleted: true,
      ownerId: null,
      members: [],
    });
  }

  if (!room.ownerId || room.ownerId === userId || !room.members[room.ownerId]) {
    room.ownerId = remainingMembers[0].id;
  }

  await saveRoom(room, c.env);

  return c.json({
    success: true,
    roomDeleted: false,
    ownerId: room.ownerId,
    members: remainingMembers,
    room: toPublicRoom(room),
  });
});

app.post('/api/rooms/:roomId/sync', async (c) => {
  const roomId = c.req.param('roomId');
  const body = await c.req.json<{
    userId: string;
    userName?: string;
    userLat: number;
    userLng: number;
    speed: number | null;
    etaMinutes?: number | null;
    paceIsEstimated?: boolean;
    bearingDegrees?: number | null;
    locationJammed?: boolean;
    targetLat?: number;
    targetLng?: number;
  }>();

  const room = await getRoomById(roomId, c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);
  if (!room.members[body.userId]) {
    return c.json({ success: false, message: 'Member not in room' }, 404);
  }

  const token = readRequestToken(c.req.raw.headers);
  if (!verifyMemberToken(room, body.userId, token)) {
    return c.json({ success: false, error: 'Unauthorized member token' }, 403);
  }

  const targetLat = body.targetLat ?? room.targetLat;
  const targetLng = body.targetLng ?? room.targetLng;
  const distance = getDistanceMetres(body.userLat, body.userLng, targetLat, targetLng);
  const isWithin500m = distance <= 500;
  const current = room.members[body.userId] ?? {
    id: body.userId,
    name: body.userName || '参加者',
    delayMinutes: 0,
    lat: null,
    lng: null,
    speed: null,
    etaMinutes: null,
    paceIsEstimated: false,
    bearingDegrees: null,
    locationJammed: false,
    isWithin500m: false,
    status: 'on_the_way',
    updatedAt: new Date().toISOString(),
  } as MemberStatus;

  room.members[body.userId] = {
    ...current,
    id: body.userId,
    name: body.userName || current.name || '参加者',
    lat: body.userLat,
    lng: body.userLng,
    speed: body.speed,
    etaMinutes: body.etaMinutes ?? current.etaMinutes ?? null,
    paceIsEstimated: body.paceIsEstimated ?? current.paceIsEstimated ?? false,
    bearingDegrees: body.bearingDegrees ?? current.bearingDegrees ?? null,
    locationJammed: body.locationJammed ?? current.locationJammed ?? false,
    isWithin500m,
    status: distance <= 10 ? 'arrived' : 'on_the_way',
    updatedAt: new Date().toISOString(),
  };
  await saveRoom(room, c.env);

  return c.json({
    success: true,
    distanceMetres: Math.round(distance),
    isWithin500m,
    members: Object.values(room.members),
    room: toPublicRoom(room),
  });
});

app.post('/api/rooms/:roomId/delay', async (c) => {
  const roomId = c.req.param('roomId');
  const { userId, addMinutes } = await c.req.json<{ userId: string; addMinutes: number }>();

  const room = await getRoomById(roomId, c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);

  const token = readRequestToken(c.req.raw.headers);
  if (!verifyMemberToken(room, userId, token)) {
    return c.json({ success: false, error: 'Unauthorized member token' }, 403);
  }

  if (room.members[userId]) {
    room.members[userId].delayMinutes += addMinutes;
    await saveRoom(room, c.env);
  }

  return c.json({
    success: true,
    members: Object.values(room.members),
  });
});

app.put('/api/rooms/:roomId/destination', async (c) => {
  const roomId = c.req.param('roomId');
  const room = await getRoomById(roomId, c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);

  const body = await c.req.json<{ lat: unknown; lng: unknown; name?: unknown; address?: unknown; userId?: string | null }>();
  const token = readRequestToken(c.req.raw.headers);

  if ((room.ownerId && body.userId !== room.ownerId) || !verifyMemberToken(room, body.userId, token)) {
    return c.json({ success: false, error: 'Only room owner can update destination' }, 403);
  }

  if (
    typeof body.lat !== 'number' ||
    typeof body.lng !== 'number' ||
    !Number.isFinite(body.lat) ||
    !Number.isFinite(body.lng) ||
    body.lat < -90 ||
    body.lat > 90 ||
    body.lng < -180 ||
    body.lng > 180
  ) {
    return c.json({ success: false, error: 'Invalid destination coordinates' }, 400);
  }

  room.targetLat = body.lat;
  room.targetLng = body.lng;
  room.destinationName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : room.targetName || '目的地';
  room.destinationAddress = typeof body.address === 'string' ? body.address.trim() || null : room.destinationAddress ?? null;
  await saveRoom(room, c.env);

  return c.json({
    success: true,
    destination: { lat: room.targetLat, lng: room.targetLng },
    destinationName: room.destinationName,
    destinationAddress: room.destinationAddress,
    room: toPublicRoom(room),
  });
});

app.put('/api/rooms/:roomId/meeting-time', async (c) => {
  const roomId = c.req.param('roomId');
  const room = await getRoomById(roomId, c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);

  const body = await c.req.json<{ meetingTime: unknown; userId?: string | null }>();
  const token = readRequestToken(c.req.raw.headers);

  if ((room.ownerId && body.userId !== room.ownerId) || !verifyMemberToken(room, body.userId, token)) {
    return c.json({ success: false, error: 'Only room owner can update meeting time' }, 403);
  }

  if (body.meetingTime === null) {
    room.meetingTime = null;
    room.expiresAt = computeRoomExpiresAt(null, room.createdAt);
    await saveRoom(room, c.env);
    return c.json({ success: true, meetingTime: null, room: toPublicRoom(room) });
  }

  if (typeof body.meetingTime !== 'string' || !Number.isFinite(Date.parse(body.meetingTime))) {
    return c.json({ success: false, error: 'Invalid meeting time' }, 400);
  }

  const meetingMs = Date.parse(body.meetingTime);
  if (!isMeetingTimeWithinLimit(meetingMs, room.createdAt)) {
    return c.json({ success: false, error: 'Meeting time must be within 7 days' }, 400);
  }

  room.meetingTime = new Date(meetingMs).toISOString();
  room.expiresAt = computeRoomExpiresAt(room.meetingTime, room.createdAt);
  await saveRoom(room, c.env);
  return c.json({ success: true, meetingTime: room.meetingTime, room: toPublicRoom(room) });
});

app.get('/api/rooms/:roomId/map-state', async (c) => {
  const roomId = c.req.param('roomId');
  const room = await getRoomById(roomId, c.env);

  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);

  return c.json({
    destination: { lat: room.targetLat, lng: room.targetLng },
    ownerId: room.ownerId ?? null,
    targetName: room.targetName,
    destinationName: room.destinationName ?? room.targetName ?? '目的地',
    destinationAddress: room.destinationAddress ?? null,
    meetingTime: room.meetingTime,
    expiresAt: room.expiresAt ?? null,
    members: Object.values(room.members),
  });
});

export default app;
