import { useEffect } from 'react'
import styles from './DeleteRoomDialog.module.css'

interface DeleteRoomDialogProps {
  isOpen: boolean
  isDeleting: boolean
  memberCount: number
  errorMessage: string | null
  onCancel: () => void
  onConfirm: () => void
}

export default function DeleteRoomDialog({
  isOpen,
  isDeleting,
  memberCount,
  errorMessage,
  onCancel,
  onConfirm,
}: DeleteRoomDialogProps) {
  useEffect(() => {
    if (!isOpen || isDeleting) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isDeleting, isOpen, onCancel])

  if (!isOpen) return null

  const otherMembersCount = Math.max(0, memberCount - 1)

  return (
    <div
      className={styles.overlay}
      onClick={() => {
        if (!isDeleting) onCancel()
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-room-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="delete-room-dialog-title" className={styles.title}>
          このルームを今すぐ削除しますか？
        </h2>
        <p className={styles.description}>
          すべての参加者の位置情報とルームデータがサーバーから即座に消去されます。この操作は取り消せません。
        </p>

        {otherMembersCount > 0 && (
          <p className={styles.warningNote}>
            現在参加中の他のメンバー（{otherMembersCount}人）もこのルームを利用できなくなります。
          </p>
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
            disabled={isDeleting}
          >
            キャンセル
          </button>
          <button
            type="button"
            className={styles.confirmButton}
            onClick={onConfirm}
            disabled={isDeleting}
          >
            {isDeleting ? '削除中...' : 'ルームを削除する'}
          </button>
        </div>
      </div>
    </div>
  )
}
