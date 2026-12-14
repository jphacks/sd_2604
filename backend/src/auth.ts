// ルームのパスワードと、参加者ごとの鍵（#56）

/** パスワードのハッシュ（PBKDF2-SHA256）。salt と hash は base64url */
export interface PasswordHash {
  salt: string;
  hash: string;
  iterations: number;
}

// 無料プランでは 1 リクエストの CPU 時間が 10ms までのことがあるので、数 ms で終わる回数にする。
// ルームのパスワードは集合が終われば消える短い間だけのもので、ハッシュはそのルームの Durable Object の中にしか置かない。
// 回数はハッシュと一緒に保存するので、あとから増やしても、前に作ったルームのパスワードはそのまま確かめられる
const PASSWORD_ITERATIONS = 5_000;
export const PASSWORD_MIN_LENGTH = 4;
export const PASSWORD_MAX_LENGTH = 64;

// パスワードを間違えられる回数。超えたら、しばらくそのルームへの参加を断る
const MAX_PASSWORD_FAILURES = 10;
const PASSWORD_FAILURE_WINDOW_MS = 10 * 60 * 1000;

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** 長さが同じなら、中身によらず同じ時間で比べる */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function derivePasswordBits(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<PasswordHash> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasswordBits(password, salt, PASSWORD_ITERATIONS);
  return { salt: toBase64Url(salt), hash: toBase64Url(hash), iterations: PASSWORD_ITERATIONS };
}

export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  const hash = await derivePasswordBits(password, fromBase64Url(stored.salt), stored.iterations);
  return timingSafeEqual(hash, fromBase64Url(stored.hash));
}

/** 参加者の鍵。参加したときに端末に渡し、そのあとの API で Authorization: Bearer に付けてもらう */
export function createMemberKey(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** ルームには鍵そのものではなく、鍵の SHA-256 を保存する */
export async function hashMemberKey(key: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(key))));
}

export function readBearerKey(authorization: string | undefined): string | null {
  const match = authorization?.match(/^Bearer\s+([\w-]{20,128})$/);
  return match ? match[1] : null;
}

/** 鍵の持ち主の参加者 ID。鍵がない・合わないときは null */
export async function findMemberIdByKey(
  memberKeys: Record<string, string> | undefined,
  key: string | null,
): Promise<string | null> {
  if (!key || !memberKeys) return null;
  const hash = fromBase64Url(await hashMemberKey(key));
  for (const [memberId, storedHash] of Object.entries(memberKeys)) {
    if (timingSafeEqual(hash, fromBase64Url(storedHash))) return memberId;
  }
  return null;
}

// パスワードを間違えた回数（ルームごと）。Durable Object がメモリから消えると数え直しになるが、
// 続けて試されている間はメモリに残るので、総当たりを遅くするには足りる
const passwordFailures = new Map<string, { count: number; resetAt: number }>();

export function isPasswordLocked(roomId: string, nowMs: number = Date.now()): boolean {
  const entry = passwordFailures.get(roomId);
  if (!entry || entry.resetAt <= nowMs) return false;
  return entry.count >= MAX_PASSWORD_FAILURES;
}

export function recordPasswordFailure(roomId: string, nowMs: number = Date.now()): void {
  const entry = passwordFailures.get(roomId);
  if (!entry || entry.resetAt <= nowMs) {
    passwordFailures.set(roomId, { count: 1, resetAt: nowMs + PASSWORD_FAILURE_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export function clearPasswordFailures(roomId: string): void {
  passwordFailures.delete(roomId);
}
