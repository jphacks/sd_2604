import { useEffect, useId, useState, type FormEvent } from 'react'
import { useGrantedPosition } from '../hooks/useGrantedPosition'
import { usePlaceSearch } from '../hooks/usePlaceSearch'
import type { PlaceCandidate } from '../utils/geocoding'
import { getDeviceId, writeRoomMemberKey, writeRoomOwnerId, writeRoomParticipant, writeRoomPassword } from '../utils/storage'
import styles from './EntryPage.module.css'
import type { MapApiClient } from './MapApiClient'
import PlaceCandidateList from './PlaceCandidateList'

// サーバーと同じ決まり（backend/src/auth.ts）
const PASSWORD_MIN_LENGTH = 4
const PASSWORD_MAX_LENGTH = 64

interface CreateRoomPageProps {
  apiClient: MapApiClient
  onRoomCreated: (roomId: string, participant: { id: string; name: string }) => void
}

function createInitialMeetingTime(): string {
  const date = new Date()
  date.setHours(date.getHours() + 1)
  date.setMinutes(0, 0, 0)
  return date.toISOString().slice(0, 16)
}

export default function CreateRoomPage({ apiClient, onRoomCreated }: CreateRoomPageProps) {
  const [creatorName, setCreatorName] = useState(() => {
    if (typeof window === 'undefined') return ''
    return window.localStorage.getItem('meetpoint-creator-name') ?? ''
  })
  const [placeName, setPlaceName] = useState('仙台駅')
  const [addressText, setAddressText] = useState('')
  const [meetingTime, setMeetingTime] = useState(createInitialMeetingTime)
  const [password, setPassword] = useState('')
  const passwordInputId = useId()
  const passwordHintId = useId()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const near = useGrantedPosition()
  const { candidates, selected, isSearching, searchError, search, select, reset } = usePlaceSearch()

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('meetpoint-creator-name', creatorName)
    }
  }, [creatorName])

  const handlePlaceNameChange = (value: string) => {
    setPlaceName(value)
    // 場所名は検索語を兼ねるので、書き換えたら前の検索結果は使わない
    reset()
  }

  const handleSearchByPlaceName = async () => {
    setErrorMessage(null)
    if (!placeName.trim()) {
      setErrorMessage('場所名を入力してください。')
      return
    }

    await search(placeName, near)
  }

  const handleSelectCandidate = (candidate: PlaceCandidate) => {
    select(candidate)
    setPlaceName(candidate.name)
    setAddressText(candidate.address)
    setErrorMessage(null)
  }

  const handleCreateRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage(null)

    const trimmedCreatorName = creatorName.trim()
    if (!trimmedCreatorName) {
      setErrorMessage('作成者の名前を入力してください。')
      return
    }

    if (!placeName.trim()) {
      setErrorMessage('場所名を入力してください。')
      return
    }

    const trimmedPassword = password.trim()
    if (trimmedPassword && trimmedPassword.length < PASSWORD_MIN_LENGTH) {
      setErrorMessage(`パスワードは${PASSWORD_MIN_LENGTH}文字以上にしてください。`)
      return
    }

    if (!selected) {
      // 誤った場所で部屋を作らないよう、候補を選ぶまで作成しない
      const results = candidates.length > 0 ? candidates : await search(placeName, near)
      if (results.length > 0) setErrorMessage('候補から集合場所を選んでから作成してください。')
      return
    }

    setIsSubmitting(true)
    try {
      const ownerId = getDeviceId()
      const created = await apiClient.createRoom({
        title: '待ち合わせ',
        targetName: placeName.trim(),
        targetLat: selected.lat,
        targetLng: selected.lng,
        meetingTime: meetingTime || createInitialMeetingTime(),
        destinationName: placeName.trim(),
        destinationAddress: addressText.trim() || selected.address || null,
        ownerId,
        ownerName: trimmedCreatorName,
        password: trimmedPassword || undefined,
      })
      const nextRoomId = created.roomId ?? created.room?.id
      if (!nextRoomId) {
        setErrorMessage('部屋の作成に失敗しました。もう一度お試しください。')
        return
      }

      // サーバーが決めた ID と、ルームの API に付ける鍵を覚えておく
      const participantId = created.userId ?? ownerId
      const roomParticipant = { id: participantId, name: trimmedCreatorName }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('meetpoint-creator-name', trimmedCreatorName)
        window.localStorage.setItem('meetpoint.participant-name', trimmedCreatorName)
        window.localStorage.setItem('meetpoint-last-room-id', nextRoomId)
        writeRoomParticipant(nextRoomId, roomParticipant)
        writeRoomOwnerId(nextRoomId, participantId)
        writeRoomMemberKey(nextRoomId, created.memberKey)
        writeRoomPassword(nextRoomId, trimmedPassword || null)
      }
      
      onRoomCreated(nextRoomId, roomParticipant)
    } catch {
      setErrorMessage('部屋の作成に失敗しました。もう一度お試しください。')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className={styles['entry-page']}>
      <div className={styles['entry-card']}>
        <div className={styles['entry-brand']}>MEETPOINT</div>
        <h1 className={`${styles['entry-title']} ${styles['entry-title--create']}`}>新しい部屋を作る</h1>

        <form className={styles['entry-form']} onSubmit={handleCreateRoom}>
          <label className={styles['entry-field']}>
            <span className={styles['entry-field__label']}>作成者の名前</span>
            <input
              className={styles['entry-field__input']}
              value={creatorName}
              onChange={(event) => setCreatorName(event.target.value)}
              placeholder="例: 田中さん"
            />
          </label>

          <label className={styles['entry-field']}>
            <span className={styles['entry-field__label']}>場所名</span>
            <input
              className={styles['entry-field__input']}
              value={placeName}
              onChange={(event) => handlePlaceNameChange(event.target.value)}
              placeholder="会津若松駅"
            />
          </label>

          <button
            className={styles['entry-search-btn']}
            type="button"
            onClick={() => void handleSearchByPlaceName()}
            disabled={isSearching || !placeName.trim()}
          >
            {isSearching ? '検索中...' : '場所を検索'}
          </button>

          <PlaceCandidateList
            candidates={candidates}
            selectedId={selected?.id ?? null}
            variant="large"
            hint={selected ? null : '候補から集合場所を選んでください。'}
            onSelect={handleSelectCandidate}
          />

          <label className={styles['entry-field']}>
            <span className={styles['entry-field__label']}>住所・詳細</span>
            <input
              className={styles['entry-field__input']}
              value={addressText}
              onChange={(event) => setAddressText(event.target.value)}
              placeholder="福島県会津若松市駅前町1-2-3"
            />
          </label>

          <label className={styles['entry-field']}>
            <span className={styles['entry-field__label']}>集合日時</span>
            <input
              className={styles['entry-field__input']}
              type="datetime-local"
              value={meetingTime}
              onChange={(event) => setMeetingTime(event.target.value)}
            />
          </label>

          <div className={styles['entry-field']}>
            <label className={styles['entry-field__label']} htmlFor={passwordInputId}>パスワード（任意）</label>
            <input
              id={passwordInputId}
              className={styles['entry-field__input']}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={`${PASSWORD_MIN_LENGTH}文字以上`}
              maxLength={PASSWORD_MAX_LENGTH}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-describedby={passwordHintId}
            />
            <p id={passwordHintId} className={styles['entry-field__hint']}>
              決めると、参加する人にこのパスワードを入力してもらいます。ほかで使っているパスワードは使わないでください。
            </p>
          </div>

          <p className={styles['entry-note']}>
            作成者の名前と集合時刻を入力し、集合場所は検索して候補から選んでください。
          </p>

          {searchError && (
            <p className={styles['entry-error']} role="alert">{searchError}</p>
          )}
          {errorMessage && (
            <p className={styles['entry-error']} role="alert">{errorMessage}</p>
          )}

          <button
            className={`${styles['entry-submit-btn']} ${styles['entry-submit-btn--create']}`}
            type="submit"
            disabled={isSubmitting || isSearching || !creatorName.trim() || !placeName.trim()}
          >
            {isSubmitting ? '作成中...' : '新しい部屋を作る'}
          </button>
        </form>
      </div>
    </div>
  )
}