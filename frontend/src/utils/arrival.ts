import type { MemberStatus } from '../types/index'

/**
 * 目的地からこの距離以内なら到着とみなす（GPS の誤差を見込む）。
 * 判定はバックエンドの `/sync` が行う。値はバックエンドの ARRIVAL_RADIUS_METRES と揃える。
 */
export const ARRIVAL_RADIUS_METRES = 50

/**
 * 到着済みか。サーバーの判定だけを使う（ジャミング中の位置は到着にしない・到着後は少し離れるまで
 * 到着のまま・目的地を変えたら取り消す、をサーバーがまとめて扱う）。
 */
export function isArrived(member: Pick<MemberStatus, 'status'>): boolean {
  return member.status === 'arrived'
}

/**
 * 到着した人が集合時刻に間に合ったか。集合時刻がなければ間に合ったものとする。
 * 到着時刻が分からない（到着時刻を記録する前のデータ）ときは、今の時刻で代用する。
 */
export function getArrivedTiming(
  member: Pick<MemberStatus, 'arrivedAt'>,
  meetingTime: string | undefined,
  nowMs: number,
): 'on-time' | 'late' {
  const meetingAt = meetingTime ? Date.parse(meetingTime) : Number.NaN
  if (!Number.isFinite(meetingAt)) return 'on-time'

  const arrivedAt = member.arrivedAt ? Date.parse(member.arrivedAt) : Number.NaN
  return (Number.isFinite(arrivedAt) ? arrivedAt : nowMs) <= meetingAt ? 'on-time' : 'late'
}

/** 到着した人の、集合時刻に対する到着の早さ・遅さの文言 */
export function formatArrivedMeetingText(
  member: Pick<MemberStatus, 'arrivedAt'>,
  meetingTime: string | undefined,
): string {
  const meetingAt = meetingTime ? Date.parse(meetingTime) : Number.NaN
  const arrivedAt = member.arrivedAt ? Date.parse(member.arrivedAt) : Number.NaN
  if (!Number.isFinite(meetingAt) || !Number.isFinite(arrivedAt)) return '到着済み'

  const diffMins = Math.round((arrivedAt - meetingAt) / 60_000)
  if (diffMins > 0) return `${diffMins}分遅れて到着`
  if (diffMins === 0) return '集合時間ぴったりに到着'
  return `集合の${Math.abs(diffMins)}分前に到着`
}
