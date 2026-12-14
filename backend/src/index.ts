import { DurableObject } from 'cloudflare:workers';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  clearPasswordFailures,
  createMemberKey,
  findMemberIdByKey,
  hashMemberKey,
  hashPassword,
  isPasswordLocked,
  readBearerKey,
  recordPasswordFailure,
  verifyPassword,
  type PasswordHash,
} from './auth';

interface CloudflareBindings {
  /** ルームごとの Durable Object（wrangler.jsonc の durable_objects） */
  ROOMS: DurableObjectNamespace<RoomObject>;
  /** Durable Objects に移す前にルームを保存していた KV。残っているルームを引き継ぐためだけに読む */
  meetpoint_rooms?: KVNamespace;
  /** ルームの Durable Object の中で処理しているときだけ入る、そのルームのストレージ */
  ROOM_STORAGE?: DurableObjectStorage;
}

/** 鍵で確かめた、リクエストを送った参加者の ID（参加者だけが使える API で入る） */
type AppVariables = { memberId: string };

const app = new Hono<{ Bindings: CloudflareBindings; Variables: AppVariables }>();
app.use('*', cors());

// ルームごとの API は、そのルームの Durable Object に回して 1 件ずつ順番に処理する（#35）。
// ルーム全体を 1 つの KV のキーに読み書きしていたときは、同時に届いた位置の送信が互いの更新を上書きしていた。
app.use('/api/rooms/*', async (c, next) => {
  const roomId = c.req.path.split('/')[3];
  if (c.env.ROOM_STORAGE || !roomId) return next();
  if (!/^[\w-]+$/.test(roomId)) return c.json({ success: false, message: 'Room not found' }, 404);
  // 体（body）は読み切ってから渡す。流したまま渡すと、Durable Object が体を読まずに返したとき（ないルームへの PUT など）に、
  // 返したあとで残りを読もうとして「Can't read from request stream after response has been sent」になる
  const body = c.req.method === 'GET' || c.req.method === 'HEAD' ? null : await c.req.raw.arrayBuffer();
  return getRoomStub(c.env, roomId).fetch(new Request(c.req.raw, { body }));
});

// 参加者だけが使える API（地図の取得・位置の送信・オーナーの操作など）は、参加したときに渡した鍵で、
// 誰が送ったかを確かめる。体（body）に書かれた userId は信じない（#56）
const MEMBER_ACTIONS = new Set(['map-state', 'sync', 'delay', 'leave', 'destination', 'meeting-time']);
app.use('/api/rooms/:roomId/:action', async (c, next) => {
  if (!c.env.ROOM_STORAGE || !MEMBER_ACTIONS.has(c.req.param('action'))) return next();
  const room = await getRoomById(c.req.param('roomId'), c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);
  const memberId = await findMemberIdByKey(room.memberKeys, readBearerKey(c.req.header('Authorization')));
  if (!memberId || !room.members[memberId]) {
    return c.json({ success: false, error: 'unauthorized', message: 'Join the room first' }, 401);
  }
  c.set('memberId', memberId);
  return next();
});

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
  /** ルームのパスワード。ないときはパスワードなし（#56） */
  password?: PasswordHash | null;
  /** 参加者ごとの鍵の SHA-256（キーは参加者の ID）。API の応答には出さない（#56） */
  memberKeys?: Record<string, string>;
}

/** API の応答に出すルーム。パスワードや参加者の鍵は出さない */
function toPublicRoom(room: Room) {
  const { password: _password, memberKeys: _memberKeys, ...rest } = room;
  return { ...rest, requiresPassword: Boolean(room.password), members: Object.values(room.members) };
}

/** 参加者の ID として使える文字列か（端末が作った ID をそのまま使うときに確かめる） */
function isValidMemberId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value);
}

function createMemberId(): string {
  return `user_${crypto.randomUUID()}`;
}

/** パスワードの欄の値。空白だけ・指定なしは null（パスワードなし）、長さが合わないときは undefined */
function readPasswordInput(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  if (!value.trim()) return null;
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) return undefined;
  return value;
}

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_ROOM_GRACE_MS = 60 * 60 * 1000;

/** ルームの Durable Object のストレージで、ルームを保存するキー */
const ROOM_STORAGE_KEY = 'room';

function computeRoomExpiresAt(
  meetingTime: string | null | undefined,
  createdAt?: string,
  nowMs: number = Date.now(),
): string {
  const meetingMs = meetingTime ? Date.parse(meetingTime) : Number.NaN;
  if (Number.isFinite(meetingMs)) {
    return new Date(Math.max(meetingMs + ROOM_TTL_MS, nowMs + MIN_ROOM_GRACE_MS)).toISOString();
  }

  const createdMs = createdAt ? Date.parse(createdAt) : Number.NaN;
  const baseMs = Number.isFinite(createdMs) ? createdMs : nowMs;
  return new Date(Math.max(baseMs + ROOM_TTL_MS, nowMs + MIN_ROOM_GRACE_MS)).toISOString();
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

function getRoomStub(env: CloudflareBindings, roomId: string) {
  return env.ROOMS.get(env.ROOMS.idFromName(roomId));
}

async function getRoomById(roomId: string, env: CloudflareBindings): Promise<Room | undefined> {
  if (!env.ROOM_STORAGE) {
    // Worker で処理しているとき（ルームを作るときの ID の重複確認）は、そのルームの Durable Object に聞く
    return getRoomStub(env, roomId).getRoom(roomId);
  }

  const room = await env.ROOM_STORAGE.get<Room>(ROOM_STORAGE_KEY);
  if (room && isRoomExpired(room)) {
    await env.ROOM_STORAGE.deleteAll();
    return undefined;
  }

  return room;
}

async function saveRoom(room: Room, env: CloudflareBindings): Promise<void> {
  const nowMs = Date.now();
  let expiresAtMs = getEffectiveExpiresAtMs(room);
  if (expiresAtMs === null) {
    room.expiresAt = computeRoomExpiresAt(room.meetingTime, room.createdAt, nowMs);
    expiresAtMs = Date.parse(room.expiresAt);
  }

  if (!env.ROOM_STORAGE) {
    // Worker で処理しているとき（ルームを作るとき）は、そのルームの Durable Object に保存してもらう
    await getRoomStub(env, room.id).putRoom(room);
    return;
  }

  if (expiresAtMs <= nowMs) {
    await deleteRoom(env);
    return;
  }

  await env.ROOM_STORAGE.put(ROOM_STORAGE_KEY, room);
  // 期限が来たら alarm() でルームを消す。期限が変わったときだけ付け直す
  if ((await env.ROOM_STORAGE.getAlarm()) !== expiresAtMs) {
    await env.ROOM_STORAGE.setAlarm(expiresAtMs);
  }
}

async function deleteRoom(env: CloudflareBindings): Promise<void> {
  // compatibility_date が 2026-02-24 以降なので、deleteAll() で alarm も消える
  await env.ROOM_STORAGE?.deleteAll();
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
      password?: string | null;
    }>();

    const password = readPasswordInput(body.password);
    if (password === undefined) {
      return c.json({ success: false, error: 'invalid_password_format', message: `Password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters` }, 400);
    }

    let roomId = '';
    do {
      roomId = crypto.randomUUID().split('-')[0];
    } while (await getRoomById(roomId, c.env));

    const ownerId = isValidMemberId(body.ownerId) ? body.ownerId : `owner_${crypto.randomUUID()}`;
    const memberKey = createMemberKey();

    const nowIso = new Date().toISOString();
    const ownerName = body.ownerName?.trim() || 'オーナー';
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
      password: password ? await hashPassword(password) : null,
      memberKeys: { [ownerId]: await hashMemberKey(memberKey) },
    };

    await saveRoom(newRoom, c.env);
    return c.json({ success: true, roomId, userId: ownerId, memberKey, room: toPublicRoom(newRoom) });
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

  // 参加する前に見られるのは、ルームがあるかと、パスワードがいるかだけ。目的地や参加者の位置は、参加してから（#56）
  return c.json({ success: true, id: room.id, requiresPassword: Boolean(room.password) });
});

app.post('/api/rooms/:roomId/join', async (c) => {
  const roomId = c.req.param('roomId');
  let body: { userId?: unknown; userName?: unknown; password?: unknown };
  try {
    body = await c.req.json<{ userId?: unknown; userName?: unknown; password?: unknown }>();
  } catch {
    return c.json({ success: false, error: 'Invalid payload' }, 400);
  }

  const room = await getRoomById(roomId, c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);

  // もう参加している端末（鍵を持っている）は、パスワードなしで参加し直せる（名前の変更など）
  const presentedKey = readBearerKey(c.req.header('Authorization'));
  const rejoinedId = await findMemberIdByKey(room.memberKeys, presentedKey);
  let userId: string;
  let memberKey: string;
  if (rejoinedId && room.members[rejoinedId] && presentedKey) {
    userId = rejoinedId;
    memberKey = presentedKey;
  } else {
    if (room.password) {
      if (isPasswordLocked(roomId)) {
        return c.json({ success: false, error: 'too_many_attempts', message: 'Too many wrong passwords. Try again later' }, 429);
      }
      if (typeof body.password !== 'string' || !body.password) {
        return c.json({ success: false, error: 'password_required', message: 'This room requires a password' }, 401);
      }
      if (!(await verifyPassword(body.password, room.password))) {
        recordPasswordFailure(roomId);
        return c.json({ success: false, error: 'invalid_password', message: 'Wrong password' }, 401);
      }
      clearPasswordFailures(roomId);
    }

    // 端末が送ってきた ID は、ほかの参加者（鍵を持っている人）が使っていなければ使う。使われていたら新しい ID にする。
    // 鍵がない参加者は、鍵を配る前に作ったルームの人なので、その人として参加し直せるようにしておく
    const requestedId = isValidMemberId(body.userId) ? body.userId : null;
    const isTaken = Boolean(requestedId && room.members[requestedId] && room.memberKeys?.[requestedId]);
    userId = requestedId && !isTaken ? requestedId : createMemberId();
    memberKey = createMemberKey();
    room.memberKeys = { ...room.memberKeys, [userId]: await hashMemberKey(memberKey) };
  }

  const userName = (typeof body.userName === 'string' && body.userName.trim()) || room.members[userId]?.name || '参加者';
  const existingMember = room.members[userId];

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
  await saveRoom(room, c.env);

  return c.json({
    success: true,
    userId,
    userName,
    memberKey,
    room: toPublicRoom(room),
  });
});

app.post('/api/rooms/:roomId/leave', async (c) => {
  const roomId = c.req.param('roomId');
  // 退室するのは、鍵の持ち主（体に書かれた userId は使わない）
  const userId = c.get('memberId');

  const room = await getRoomById(roomId, c.env);
  if (!room) {
    return c.json({ success: false, message: 'Room not found' }, 404);
  }

  delete room.members[userId];
  if (room.memberKeys) delete room.memberKeys[userId];
  const remainingMembers = Object.values(room.members);

  if (remainingMembers.length === 0) {
    await deleteRoom(c.env);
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
  // 鍵の持ち主の位置として扱う（体に書かれた userId は使わない）
  body.userId = c.get('memberId');

  const room = await getRoomById(roomId, c.env);
  if (!room) return c.json({ success: false, message: 'Room not found' }, 404);
  if (!room.members[body.userId]) {
    return c.json({ success: false, message: 'Member not in room' }, 404);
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

  const body = await c.req.json<{ lat: unknown; lng: unknown; name?: unknown; address?: unknown }>();

  if (room.ownerId && c.get('memberId') !== room.ownerId) {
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

  const body = await c.req.json<{ meetingTime: unknown }>();

  if (room.ownerId && c.get('memberId') !== room.ownerId) {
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

  room.meetingTime = new Date(body.meetingTime).toISOString();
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

/**
 * ルーム 1 つ分の状態を持つ Durable Object。ルーム ID ごとに 1 つ（`idFromName(roomId)`）。
 * ルームへの API は Worker からここに回ってきて、1 件ずつ順番に処理する。
 */
export class RoomObject extends DurableObject<CloudflareBindings> {
  /** このインスタンスで、KV からの引き継ぎをもう確かめたか */
  private checkedKv = false;

  private get roomEnv(): CloudflareBindings {
    return { ...this.env, ROOM_STORAGE: this.ctx.storage };
  }

  async fetch(request: Request): Promise<Response> {
    // 処理が終わるまで、次のリクエストを入れない。ルームを読んでから書くまでの間に、ほかの更新が割り込まないように
    return this.ctx.blockConcurrencyWhile(async () => {
      await this.takeOverRoomFromKv(new URL(request.url).pathname.split('/')[3]);
      return app.fetch(request, this.roomEnv);
    });
  }

  /** ルームを作るときの ID の重複確認 */
  async getRoom(roomId: string): Promise<Room | undefined> {
    return getRoomById(roomId, this.roomEnv);
  }

  /** 作ったルームを保存する */
  async putRoom(room: Room): Promise<void> {
    await saveRoom(room, this.roomEnv);
  }

  /** 期限が来たら、ルームを消す */
  async alarm(): Promise<void> {
    const room = await this.ctx.storage.get<Room>(ROOM_STORAGE_KEY);
    if (room && !isRoomExpired(room)) {
      // 期限が延びていたら、消さずに延びた期限で付け直す
      await saveRoom(room, this.roomEnv);
      return;
    }
    await deleteRoom(this.roomEnv);
  }

  /**
   * Durable Objects に移す前に KV に保存したルームを、最初に開かれたときに引き継ぐ。
   * KV のルームは期限（集合時刻の 24 時間後など）が来ると KV から自動で消える。移行前に作ったルームの期限が
   * すべて過ぎたら、この処理と wrangler.jsonc の kv_namespaces は消してよい。
   */
  private async takeOverRoomFromKv(roomId: string | undefined): Promise<void> {
    if (this.checkedKv || !roomId || !this.env.meetpoint_rooms) return;
    try {
      if (!(await this.ctx.storage.get(ROOM_STORAGE_KEY))) {
        const stored = await this.env.meetpoint_rooms.get(`room:${roomId}`);
        if (stored) {
          await saveRoom(JSON.parse(stored) as Room, this.roomEnv);
          await this.env.meetpoint_rooms.delete(`room:${roomId}`);
        }
      }
      this.checkedKv = true;
    } catch (error) {
      // 引き継げなくても、このリクエストは続ける（次のリクエストでもう一度試す）
      console.error('Failed to take over the room from KV', error);
    }
  }
}

export default app;
