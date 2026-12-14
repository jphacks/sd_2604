import { useState, type ReactNode } from 'react'
import { formatPlaceLabel, getPlaceLabel } from '../utils/placeLabel'
import './RoomLayout.css'

function formatMeetingDate(value?: string): string {
  if (!value) return '--/--'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '--/--'
  return new Intl.DateTimeFormat('ja-JP', {
    month: 'numeric',
    day: 'numeric',
  }).format(date)
}

interface RoomLayoutProps {
  roomId?: string | null
  meetingTime?: string
  /** 集合場所。名前があれば名前を主にして住所を添え、名前がなければ住所だけを出す */
  destinationName?: string | null
  destinationAddress?: string | null
  connectionLabel: string
  connectionError?: boolean
  meetingTimeControl?: ReactNode
  map: ReactNode
  memberStatus?: ReactNode
  mapControls?: ReactNode
  children?: ReactNode
}

export default function RoomLayout({
  roomId,
  meetingTime,
  destinationName,
  destinationAddress,
  connectionLabel,
  connectionError = false,
  meetingTimeControl,
  map,
  memberStatus,
  mapControls,
  children,
}: RoomLayoutProps) {
  const [copied, setCopied] = useState(false)
  const destinationLabel = getPlaceLabel(destinationName, destinationAddress)

  const handleCopyRoomUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      const textArea = document.createElement('textarea')
      textArea.value = window.location.href
      document.body.appendChild(textArea)
      textArea.select()
      document.execCommand('copy')
      document.body.removeChild(textArea)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <main className="room-layout">
      <header className="room-header">
        <div className="room-header__inner">
          <div className="room-header__top">
            <div className="room-header__top-left">
              <div className="app-logo">
                <img className="app-logo__mark" src="/logo-mark.svg" alt="" />
                <span className="app-logo__text">Motsuku</span>
              </div>
            </div>

            <div className="room-header__top-right">
              <button
                type="button"
                className={`room-id-block${copied ? ' is-copied' : ''}`}
                onClick={() => void handleCopyRoomUrl()}
                title="タップして部屋のURLをコピー"
                aria-label={roomId ? `部屋ID: ${roomId}。タップしてURLをコピー` : 'URLをコピー'}
              >
                <span className="room-id-block__label">
                  {copied ? 'COPIED URL!' : 'ROOM ID'}
                </span>
                <span className="room-id-block__value">{roomId ?? '---'}</span>
              </button>
              {/* ドットを左、日付を右に配置することで、右端を時間（hh:mm）と揃えます */}
              <div
                className={`connection-status-dot${connectionError ? ' is-error' : ''}`}
                title={`API: ${connectionLabel}`}
                aria-label={`API状態: ${connectionLabel}`}
              />
              <div className="room-date" aria-label="集合日">
                {formatMeetingDate(meetingTime)}
              </div>
            </div>
          </div>

          {destinationLabel && (
            <p className="room-destination" title={formatPlaceLabel(destinationLabel)}>
              <svg className="room-destination__icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" fill="currentColor" />
                <circle cx="12" cy="11" r="2.5" fill="#fffefa" />
              </svg>
              <span className="room-destination__a11y-label">集合場所：</span>
              <span className="room-destination__main">{destinationLabel.main}</span>
              {destinationLabel.sub && <span className="room-destination__sub">{destinationLabel.sub}</span>}
            </p>
          )}

          <div className="room-header__bottom">
            {meetingTimeControl}
          </div>
        </div>
      </header>

      <div className="room-workspace">
        <section className="room-map" aria-label="集合場所の地図">
          <div className="room-map__canvas">{map}</div>
          {mapControls && <div className="room-map__controls">{mapControls}</div>}
          <div className="map-legend">
            <span className="map-legend__destination" />
            <span>目的地</span>
            <span className="map-legend__member" />
            <span>参加者（圏外は概算）</span>
          </div>
        </section>
        {memberStatus && <div className="room-member-status">{memberStatus}</div>}
      </div>

      {children && (
        <section className="room-feature-slot" aria-label="ルーム機能">
          {children}
        </section>
      )}
    </main>
  )
}
