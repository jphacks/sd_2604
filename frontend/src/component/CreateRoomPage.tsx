import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useGrantedPosition } from '../hooks/useGrantedPosition'
import { usePlaceSearch } from '../hooks/usePlaceSearch'
import { usePointPlace } from '../hooks/usePointPlace'
import type { Destination } from '../types/index'
import type { PlaceCandidate } from '../utils/geocoding'
import { getDeviceId, writeRoomOwnerId, writeRoomParticipant } from '../utils/storage'
import styles from './EntryPage.module.css'
import type { MapApiClient } from './MapApiClient'
import DestinationMap from './DestinationMap'
import PlaceCandidateList from './PlaceCandidateList'

// 地点の名前も住所もわからなかったときの名前（DestinationSettings と同じ。#86）
const UNNAMED_POINT = '地図で選んだ地点'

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
  // 集合場所の欄。駅名・お店の名前・住所のどれでも検索でき、候補を選ぶとその名前（住所で選んだときは住所）になる
  const [placeName, setPlaceName] = useState('仙台駅')
  const [meetingTime, setMeetingTime] = useState(createInitialMeetingTime)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const near = useGrantedPosition()
  const { candidates, selected, isSearching, searchError, search, select, reset } = usePlaceSearch()
  // 地図で集合場所を選ぶとき。選んだ地点と、その地点の名前の候補
  const [isMapOpen, setIsMapOpen] = useState(false)
  const [pickedPoint, setPickedPoint] = useState<Destination | null>(null)
  const { place: pointPlace, isLookingUp, lookUpError, lookUp, clear: clearPointPlace } = usePointPlace()
  const [pointNameId, setPointNameId] = useState<string | null>(null)
  // 地図で選んだあと、集合場所の欄を自分で書いたか。書いていれば、地点の名前を調べても書き換えない
  const nameTypedByUser = useRef(false)
  // 集合場所の位置。検索の候補か、地図で選んだ地点
  const chosenPoint: Destination | null = selected ? { lat: selected.lat, lng: selected.lng } : pickedPoint

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('meetpoint-creator-name', creatorName)
    }
  }, [creatorName])

  const handlePlaceNameChange = (value: string) => {
    setPlaceName(value)
    // 場所名は検索語を兼ねるので、書き換えたら前の検索結果は使わない。地図で選んだ地点は、名前だけ変えて使える
    reset()
    nameTypedByUser.current = true
    setPointNameId(null)
  }

  const handlePickOnMap = async (point: Destination) => {
    setPickedPoint(point)
    reset()
    setErrorMessage(null)
    // 前の名前は別の場所のものなので消し、この地点の名前を調べて入れる
    nameTypedByUser.current = false
    setPointNameId(null)
    setPlaceName('')
    const place = await lookUp(point)
    if (!place || nameTypedByUser.current) return
    setPointNameId(place.suggested?.id ?? null)
    setPlaceName(place.suggested?.name ?? '')
  }

  const handleSelectPointName = (candidate: PlaceCandidate) => {
    nameTypedByUser.current = false
    setPointNameId(candidate.id)
    setPlaceName(candidate.name)
    setErrorMessage(null)
  }

  const handleSearchByPlaceName = async () => {
    setErrorMessage(null)
    if (!placeName.trim()) {
      setErrorMessage('集合場所を入力してください。')
      return
    }

    await search(placeName, near)
  }

  const handleSelectCandidate = (candidate: PlaceCandidate) => {
    setPickedPoint(null)
    clearPointPlace()
    setPointNameId(null)
    select(candidate)
    setPlaceName(candidate.name)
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

    if (!placeName.trim() && !pickedPoint) {
      setErrorMessage('集合場所を入力するか、地図で選んでください。')
      return
    }
    if (isLookingUp) return

    if (!selected && !pickedPoint) {
      // 誤った場所で部屋を作らないよう、候補を選ぶか地図で選ぶまで作成しない
      const results = candidates.length > 0 ? candidates : await search(placeName, near)
      if (results.length > 0) setErrorMessage('候補から集合場所を選んでから作成してください。')
      return
    }

    const point = selected ?? pickedPoint
    if (!point) return
    const address = selected ? selected.address : pointPlace?.address ?? ''
    const destinationName = placeName.trim() || address || UNNAMED_POINT

    setIsSubmitting(true)
    try {
      const ownerId = getDeviceId()
      const created = await apiClient.createRoom({
        title: '待ち合わせ',
        targetName: destinationName,
        targetLat: point.lat,
        targetLng: point.lng,
        meetingTime: meetingTime || createInitialMeetingTime(),
        destinationName,
        destinationAddress: address || null,
        ownerId,
        ownerName: trimmedCreatorName,
      })
      const nextRoomId = created.roomId ?? created.room?.id
      if (!nextRoomId) {
        setErrorMessage('部屋の作成に失敗しました。もう一度お試しください。')
        return
      }

      const roomParticipant = { id: ownerId, name: trimmedCreatorName }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('meetpoint-creator-name', trimmedCreatorName)
        window.localStorage.setItem('meetpoint.participant-name', trimmedCreatorName)
        window.localStorage.setItem('meetpoint-last-room-id', nextRoomId)
        writeRoomParticipant(nextRoomId, roomParticipant)
        writeRoomOwnerId(nextRoomId, ownerId)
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
            <span className={styles['entry-field__label']}>集合場所</span>
            <input
              className={styles['entry-field__input']}
              value={placeName}
              onChange={(event) => handlePlaceNameChange(event.target.value)}
              placeholder="駅名・お店の名前・住所"
            />
          </label>

          <div className={styles['entry-place-actions']}>
            <button
              className={styles['entry-search-btn']}
              type="button"
              onClick={() => void handleSearchByPlaceName()}
              disabled={isSearching || !placeName.trim()}
            >
              {isSearching ? '検索中...' : '場所を検索'}
            </button>
            <button
              className={[styles['entry-search-btn'], isMapOpen && styles['is-active']].filter(Boolean).join(' ')}
              type="button"
              aria-expanded={isMapOpen}
              onClick={() => setIsMapOpen((open) => !open)}
            >
              {isMapOpen ? '地図を閉じる' : '地図で選ぶ'}
            </button>
          </div>

          {isMapOpen && (
            <div className={styles['entry-map']}>
              <DestinationMap
                state={null}
                destination={chosenPoint}
                isPickingOnMap
                viewRevision={0}
                initialCenter={near}
                onPickDestination={(point) => void handlePickOnMap(point)}
              />
            </div>
          )}

          {candidates.length > 0 ? (
            <PlaceCandidateList
              candidates={candidates}
              selectedId={selected?.id ?? null}
              variant="large"
              hint={selected ? null : '候補から集合場所を選んでください。'}
              onSelect={handleSelectCandidate}
            />
          ) : pickedPoint && pointPlace && (
            <PlaceCandidateList
              candidates={pointPlace.candidates}
              selectedId={pointNameId}
              variant="large"
              label="この地点の名前の候補"
              hint={pointPlace.candidates.length > 0
                ? 'この地点の名前を選ぶか、集合場所の欄に入力してください。ピンの位置は変わりません。'
                : null}
              onSelect={handleSelectPointName}
            />
          )}
          {isLookingUp && <p className={styles['entry-status']} role="status">この地点の名前を調べています…</p>}
          {pickedPoint && pointPlace && pointPlace.candidates.length === 0 && (
            <p className={styles['entry-status']} role="status">この地点の名前がわかりませんでした。集合場所の欄に名前を入力してください。</p>
          )}

          <label className={styles['entry-field']}>
            <span className={styles['entry-field__label']}>集合日時</span>
            <input
              className={styles['entry-field__input']}
              type="datetime-local"
              value={meetingTime}
              onChange={(event) => setMeetingTime(event.target.value)}
            />
          </label>

          <p className={styles['entry-note']}>
            作成者の名前と集合時刻を入力し、集合場所は検索して候補から選ぶか、地図で選んでください。
          </p>

          {lookUpError && (
            <p className={styles['entry-error']} role="alert">{lookUpError}</p>
          )}
          {searchError && (
            <p className={styles['entry-error']} role="alert">{searchError}</p>
          )}
          {errorMessage && (
            <p className={styles['entry-error']} role="alert">{errorMessage}</p>
          )}

          <button
            className={`${styles['entry-submit-btn']} ${styles['entry-submit-btn--create']}`}
            type="submit"
            disabled={isSubmitting || isSearching || isLookingUp || !creatorName.trim() || (!placeName.trim() && !pickedPoint)}
          >
            {isSubmitting ? '作成中...' : '新しい部屋を作る'}
          </button>
        </form>
      </div>
    </div>
  )
}