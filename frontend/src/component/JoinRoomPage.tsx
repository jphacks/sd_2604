import { useEffect, useId, useState, type FormEvent } from 'react'
import { getDeviceId, getStoredParticipantName, readRoomOwnerId, writeRoomMemberKey, writeRoomOwnerId, writeRoomParticipant, writeRoomPassword } from '../utils/storage'
import styles from './EntryPage.module.css'
import { JoinRoomError, type JoinRoomErrorCode, type MapApiClient } from './MapApiClient'

interface JoinRoomPageProps {
  roomId: string
  apiClient: MapApiClient
  /** 参加し直してもらうときに出す案内 */
  notice?: string | null
  /** 前にこの部屋で使っていた ID。参加し直すときは、端末の ID ではなくこの ID を頼み、同じ参加者として戻る */
  previousUserId?: string | null
  onJoinSuccess: (participant: { id: string; name: string }) => void
}

const JOIN_ERROR_MESSAGES: Record<JoinRoomErrorCode, string> = {
  password_required: 'この部屋にはパスワードがあります。部屋を作った人に聞いて、入力してください。',
  invalid_password: 'パスワードが違います。',
  too_many_attempts: 'パスワードを何度も間違えたため、しばらく参加できません。10分ほどたってから、もう一度お試しください。',
  unknown: '部屋に参加できませんでした。URLを確認してもう一度お試しください。',
}

export default function JoinRoomPage({ roomId, apiClient, notice, previousUserId, onJoinSuccess }: JoinRoomPageProps) {
  const [joinName, setJoinName] = useState(() => getStoredParticipantName('', roomId))
  const [password, setPassword] = useState('')
  const [requiresPassword, setRequiresPassword] = useState(false)
  const [isJoining, setIsJoining] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const passwordInputId = useId()

  useEffect(() => {
    let cancelled = false
    // パスワードがいる部屋なら、はじめから入力欄を出す。調べられなかったときは、参加するときに聞かれてから出す
    apiClient
      .getRoomSummary(roomId)
      .then((summary) => {
        if (!cancelled && summary.requiresPassword) setRequiresPassword(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [apiClient, roomId])

  const handleJoinRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage(null)

    const trimmedName = joinName.trim()
    if (!trimmedName) {
      setErrorMessage('名前を入力してください。')
      return
    }

    const trimmedPassword = password.trim()
    if (requiresPassword && !trimmedPassword) {
      setErrorMessage('パスワードを入力してください。')
      return
    }

    setIsJoining(true)
    try {
      const participantId = previousUserId ?? getDeviceId()
      const joined = await apiClient.joinRoom(roomId, {
        userId: participantId,
        userName: trimmedName,
        password: trimmedPassword || undefined,
      })
      // ほかの人が使っている ID だったときは、サーバーが新しい ID を決めて返す
      const resolvedId = joined.userId ?? participantId
      const resolvedName = joined.userName ?? trimmedName
      const roomParticipant = { id: resolvedId, name: resolvedName }
      const persistedOwnerId = joined.room?.ownerId ?? readRoomOwnerId(roomId)

      if (typeof window !== 'undefined') {
        window.localStorage.setItem('meetpoint.participant-name', resolvedName)
        window.localStorage.setItem('meetpoint-last-room-id', roomId)
        writeRoomParticipant(roomId, roomParticipant)
        writeRoomMemberKey(roomId, joined.memberKey)
        // 招待の文面に入れられるよう、通ったパスワードを覚えておく
        if (trimmedPassword) writeRoomPassword(roomId, trimmedPassword)
        if (persistedOwnerId) {
          writeRoomOwnerId(roomId, persistedOwnerId)
        }
      }
      
      onJoinSuccess(roomParticipant)
    } catch (error) {
      if (error instanceof JoinRoomError) {
        if (error.code === 'password_required') setRequiresPassword(true)
        setErrorMessage(JOIN_ERROR_MESSAGES[error.code])
      } else {
        setErrorMessage(JOIN_ERROR_MESSAGES.unknown)
      }
    } finally {
      setIsJoining(false)
    }
  }

  return (
    <div className={styles['entry-page']}>
      <div className={styles['entry-card']}>
        <div className={styles['entry-brand']}>MEETPOINT</div>

        <h1 className={`${styles['entry-title']} ${styles['entry-title--join']}`}>部屋に参加する</h1>
        {notice && (
          <p className={styles['entry-notice']} role="status">{notice}</p>
        )}
        <p className={styles['entry-lead']}>
          参加するには、表示名を入力してください。<br />部屋ID: <strong>{roomId}</strong>
        </p>

        <form className={styles['entry-form']} onSubmit={handleJoinRoom}>
          <label className={styles['entry-field']}>
            <span className={styles['entry-field__label']}>あなたの名前</span>
            <input
              className={styles['entry-field__input']}
              value={joinName}
              onChange={(event) => setJoinName(event.target.value)}
              placeholder="例: 佐藤さん"
            />
          </label>

          {requiresPassword && (
            <div className={styles['entry-field']}>
              <label className={styles['entry-field__label']} htmlFor={passwordInputId}>パスワード</label>
              <input
                id={passwordInputId}
                className={styles['entry-field__input']}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="作った人に聞いてください"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
              />
            </div>
          )}

          {errorMessage && (
            <p className={styles['entry-error']} role="alert">{errorMessage}</p>
          )}

          <button
            className={styles['entry-submit-btn']}
            type="submit"
            disabled={isJoining || !joinName.trim()}
          >
            {isJoining ? '参加中...' : '部屋に参加'}
          </button>
        </form>
      </div>
    </div>
  )
}
