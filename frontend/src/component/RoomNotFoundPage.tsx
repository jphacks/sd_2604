import styles from './RoomNotFoundPage.module.css'

interface RoomNotFoundPageProps {
  mode: 'checking' | 'not_found' | 'error'
  roomId?: string | null
  onBackToCreate: () => void
  onRetry?: () => void
}

export default function RoomNotFoundPage({
  mode,
  roomId,
  onBackToCreate,
  onRetry,
}: RoomNotFoundPageProps) {
  if (mode === 'checking') {
    return (
      <div className={styles.page} aria-busy="true" aria-live="polite">
        <div className={styles.card}>
          <div className={styles.brand}>MEETPOINT</div>
          <h1 className={styles.title}>ルームを確認しています...</h1>
          <p className={styles.description}>
            指定されたルームの情報を取得しています。しばらくお待ちください。
          </p>
        </div>
      </div>
    )
  }

  if (mode === 'error') {
    return (
      <div className={styles.page}>
        <div className={styles.card} role="alert">
          <div className={styles.brand}>MEETPOINT</div>
          <h1 className={styles.title}>ルーム情報の確認に失敗しました</h1>
          <p className={styles.description}>
            通信環境を確認して、もう一度お試しください。
          </p>
          <div className={styles.actions}>
            {onRetry && (
              <button type="button" className={styles.primaryButton} onClick={onRetry}>
                もう一度試す
              </button>
            )}
            <button type="button" className={styles.secondaryButton} onClick={onBackToCreate}>
              新しい部屋を作る
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <div className={styles.card} role="alert">
        <div className={styles.brand}>MEETPOINT</div>
        <h1 className={styles.title}>ルームが見つかりません</h1>
        <p className={styles.description}>
          指定されたルームは存在しないか、すでに終了しています。共有されたURLをご確認いただくか、新しく部屋を作成してください。
        </p>
        {roomId && (
          <p className={styles.roomIdBox}>
            指定された部屋ID: <span className={styles.roomIdValue}>{roomId}</span>
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className={styles.primaryButton} onClick={onBackToCreate}>
            新しい部屋を作る
          </button>
        </div>
      </div>
    </div>
  )
}
