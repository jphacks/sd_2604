import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import styles from './LeaveRoomDialog.module.css'

interface LeaveRoomDialogProps {
  isOpen: boolean
  isLeaving: boolean
  isOwner: boolean
  memberCount: number
  errorMessage: string | null
  onCancel: () => void
  onConfirm: () => void
}

export default function LeaveRoomDialog({
  isOpen,
  isLeaving,
  isOwner,
  memberCount,
  errorMessage,
  onCancel,
  onConfirm,
}: LeaveRoomDialogProps) {
  useEffect(() => {
    if (!isOpen || isLeaving) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isLeaving, isOpen, onCancel])

  if (!isOpen) return null

  const subNote = memberCount <= 1
    ? '最後の参加者のため、退室するとこのルームは削除されます。'
    : isOwner
      ? 'オーナーが退室するため、権限は残っているメンバーへ引き継がれます。'
      : null

  // 部屋の画面の下の欄の中に置くと、ヘッダーや地図のボタンの下にもぐるので、body の直下に出す
  return createPortal(
    <div
      className={styles.overlay}
      onClick={() => {
        if (!isLeaving) onCancel()
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-room-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="leave-room-dialog-title" className={styles.title}>
          ルームから退室しますか？
        </h2>
        <p className={styles.description}>
          位置情報の共有を停止し、トップ画面へ戻ります。
        </p>

        {subNote && (
          <p className={styles.subNote}>{subNote}</p>
        )}

        {errorMessage && (
          <p className={styles.error} role="alert">
            {errorMessage}
          </p>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={onCancel}
            disabled={isLeaving}
          >
            キャンセル
          </button>
          <button
            type="button"
            className={styles.confirmButton}
            onClick={onConfirm}
            disabled={isLeaving}
          >
            {isLeaving ? '退室中...' : '退室する'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
