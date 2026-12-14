import { formatPlaceLabel, getPlaceLabel } from './placeLabel'

interface InviteTextInput {
  roomUrl: string
  placeName?: string | null
  placeAddress?: string | null
  meetingTime?: string | null
  /** 入れるときだけ渡す */
  password?: string | null
}

const MEETING_TIME_FORMAT = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

/** 招待の文面。LINE や Discord にそのまま送れる形にする。URL は最後の行に置く */
export function buildInviteText({ roomUrl, placeName, placeAddress, meetingTime, password }: InviteTextInput): string {
  const lines = ['Motsuku で待ち合わせ']
  const place = getPlaceLabel(placeName, placeAddress)
  if (place) lines.push(`集合場所：${formatPlaceLabel(place)}`)
  const time = meetingTime ? new Date(meetingTime) : null
  if (time && Number.isFinite(time.getTime())) lines.push(`集合時刻：${MEETING_TIME_FORMAT.format(time)}`)
  if (password) lines.push(`パスワード：${password}`)
  lines.push(roomUrl)
  return lines.join('\n')
}

/** 部屋の URL。いまの URL から、部屋 ID のほか（ハッシュなど）は落とす */
export function buildRoomUrl(roomId: string): string {
  const url = new URL(window.location.pathname, window.location.origin)
  url.searchParams.set('room', roomId)
  return url.toString()
}

/** LINE で送り先を選ぶ画面を開く URL（https://developers.line.biz/ja/docs/messaging-api/using-line-url-scheme/） */
export function buildLineShareUrl(text: string): string {
  return `https://line.me/R/share?text=${encodeURIComponent(text)}`
}
