import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { buildInviteText, buildLineShareUrl, buildRoomUrl } from '../utils/inviteText'
import styles from './InviteDialog.module.css'
import type { MapApiClient } from './MapApiClient'

interface InviteDialogProps {
  apiClient: MapApiClient
  roomId: string
  placeName?: string | null
  placeAddress?: string | null
  meetingTime?: string | null
  /** この端末で入力したパスワード。覚えていなければ null */
  password: string | null
  onClose: () => void
}

type CopyState = 'idle' | 'copied' | 'failed'

/** 招待の文面を見せて、LINE やコピー・ほかのアプリで送ってもらう */
export default function InviteDialog({ apiClient, roomId, placeName, placeAddress, meetingTime, password, onClose }: InviteDialogProps) {
  const [includePassword, setIncludePassword] = useState(true)
  const [copyState, setCopyState] = useState<CopyState>('idle')
  // パスワードを覚えていない端末で、部屋にパスワードがあるか（文面に入らないことを伝えるため）
  const [requiresPassword, setRequiresPassword] = useState(false)
  const textRef = useRef<HTMLDivElement>(null)
  const canShare = typeof navigator.share === 'function'

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    if (password) return
    let cancelled = false
    apiClient
      .getRoomSummary(roomId)
      .then((summary) => {
        if (!cancelled && summary.requiresPassword) setRequiresPassword(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [apiClient, password, roomId])

  const text = buildInviteText({
    roomUrl: buildRoomUrl(roomId),
    placeName,
    placeAddress,
    meetingTime,
    password: password && includePassword ? password : null,
  })

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopyState('copied')
      return
    } catch {
      // http や古いブラウザでは clipboard が使えないので、表示している文面を選んでコピーする
    }
    const textElement = textRef.current
    const selection = window.getSelection()
    if (textElement && selection) {
      const range = document.createRange()
      range.selectNodeContents(textElement)
      selection.removeAllRanges()
      selection.addRange(range)
    }
    setCopyState(textElement && document.execCommand('copy') ? 'copied' : 'failed')
  }

  const shareWithOtherApps = async () => {
    try {
      await navigator.share({ text })
    } catch {
      // 共有シートを閉じたときも、ここに来る
    }
  }

  // 部屋の画面の下の欄（重なり順が低い）の中に置かれるので、body 直下に出して、ヘッダーや地図より上に重ねる
  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="invite-dialog-title" className={styles.title}>
          メンバーを招待する
        </h2>
        <p className={styles.description}>この文面を、LINE や Discord などで送ってください。</p>

        <div ref={textRef} className={styles.text} aria-label="招待の文面">
          {text}
        </div>

        {password ? (
          <label className={styles.option}>
            <input
              type="checkbox"
              checked={includePassword}
              onChange={(event) => {
                setIncludePassword(event.target.checked)
                setCopyState('idle')
              }}
            />
            パスワードも入れる
          </label>
        ) : (
          requiresPassword && (
            <p className={styles.note}>
              この端末にはパスワードが保存されていないので、文面に入っていません。パスワードは別に伝えてください。
            </p>
          )
        )}

        <div className={styles.actions}>
          <a className={styles.primaryButton} href={buildLineShareUrl(text)} target="_blank" rel="noopener noreferrer">
            LINE で送る
          </a>
          <button type="button" className={styles.secondaryButton} onClick={() => void copyText()}>
            {copyState === 'copied' ? 'コピーしました' : 'コピーする'}
          </button>
          {canShare && (
            <button type="button" className={styles.secondaryButton} onClick={() => void shareWithOtherApps()}>
              ほかのアプリで送る
            </button>
          )}
          <button type="button" className={styles.closeButton} onClick={onClose}>
            閉じる
          </button>
        </div>

        {copyState === 'failed' && (
          <p className={styles.error} role="alert">
            コピーできませんでした。上の文面を長押しして、コピーしてください。
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}
