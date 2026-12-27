import { useEffect, useRef, useState } from 'react'
import type { Destination } from '../types/index'
import { getStraightLineDistanceMetres } from '../utils/mapMath'
import { getStoredParticipantName, getOrCreateParticipantId, writeRoomParticipant, saveLastParticipantName } from '../utils/storage'
import type { MapApiClient } from './MapApiClient'
import { MemberLocationService } from './MemberLocationService'
import styles from './MemberLocationSharing.module.css'

const SYNC_INTERVAL_MS = 8000
const SYNC_MOVE_THRESHOLD_METRES = 15
const MIN_MOVE_SYNC_INTERVAL_MS = 3000

interface LastSyncState {
  timestamp: number
  lat: number
  lng: number
  jamOutsideRadius: boolean
}

interface MemberLocationSharingProps {
  apiClient: MapApiClient
  destination: Destination | null
  roomId?: string | null
  userId?: string
  userName?: string
  isLeaving?: boolean
  onRequestLeave?: () => void
}

export default function MemberLocationSharing({
  apiClient,
  destination,
  roomId,
  userId,
  userName = '自分',
  isLeaving = false,
  onRequestLeave,
}: MemberLocationSharingProps) {
  const [participantId] = useState(userId ?? getOrCreateParticipantId(roomId))
  const displayName = (userName || '自分').trim() || getStoredParticipantName('自分', roomId)
  const [isSharing, setIsSharing] = useState(true)
  const [jamOutsideRadius, setJamOutsideRadius] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const jamOutsideRadiusRef = useRef(jamOutsideRadius)
  const destinationLat = destination?.lat
  const destinationLng = destination?.lng

  useEffect(() => {
    jamOutsideRadiusRef.current = jamOutsideRadius
  }, [jamOutsideRadius])

  useEffect(() => {
    if (isLeaving) return
    if (displayName) {
      saveLastParticipantName(displayName)
      if (roomId) {
        writeRoomParticipant(roomId, { id: participantId, name: displayName })
      }
    }
  }, [displayName, isLeaving, participantId, roomId])

  useEffect(() => {
    if (!isSharing || isLeaving || destinationLat === undefined || destinationLng === undefined) return

    const target = { lat: destinationLat, lng: destinationLng }
    const locationService = new MemberLocationService()
    let disposed = false
    let watchId: number | null = null
    let isUsingLowAccuracy = false
    let lastSync: LastSyncState | null = null
    let isSyncInFlight = false

    const shouldSyncPosition = (lat: number, lng: number, now: number, jamEnabled: boolean): boolean => {
      if (!lastSync) return true
      if (lastSync.jamOutsideRadius !== jamEnabled) return true
      const elapsed = now - lastSync.timestamp
      if (elapsed >= SYNC_INTERVAL_MS) return true
      if (elapsed >= MIN_MOVE_SYNC_INTERVAL_MS) {
        const movedMetres = getStraightLineDistanceMetres(
          { lat: lastSync.lat, lng: lastSync.lng },
          { lat, lng },
        )
        return movedMetres >= SYNC_MOVE_THRESHOLD_METRES
      }
      return false
    }

    const startWatching = (enableHighAccuracy: boolean) => {
      if (disposed) return

      isUsingLowAccuracy = !enableHighAccuracy
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          if (disposed) return

          const now = Date.now()
          const jamEnabled = jamOutsideRadiusRef.current
          if (
            isSyncInFlight ||
            !shouldSyncPosition(position.coords.latitude, position.coords.longitude, now, jamEnabled)
          ) {
            return
          }

          const sample = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
            speed: position.coords.speed,
            timestamp: position.timestamp,
          }

          const update = locationService.createUpdate(
            participantId,
            displayName,
            sample,
            target,
            jamEnabled,
          )

          lastSync = {
            timestamp: now,
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            jamOutsideRadius: jamEnabled,
          }
          isSyncInFlight = true

          void apiClient
            .syncLocation(roomId, update.payload)
            .then(() => {
              if (!disposed) setErrorMessage(null)
            })
            .catch(() => {
              if (!disposed) setErrorMessage('位置を送信できません。通信を確認しています。')
            })
            .finally(() => {
              isSyncInFlight = false
            })
        },
        (error) => {
          if (disposed) return

          if (error.code === error.PERMISSION_DENIED) {
            setErrorMessage('位置情報が許可されていません。ブラウザの設定で許可してください。')
            setIsSharing(false)
            return
          }

          if (!isUsingLowAccuracy) {
            if (watchId !== null) navigator.geolocation.clearWatch(watchId)
            startWatching(false)
            return
          }

          setErrorMessage(
            error.code === error.TIMEOUT
              ? '現在地の取得に時間がかかっています。屋外へ移動するか、端末の位置情報サービスを確認してください。'
              : '端末が現在地を特定できません。位置情報サービスとWi-Fi・モバイル通信を確認してください。',
          )
        },
        {
          enableHighAccuracy,
          maximumAge: enableHighAccuracy ? 5000 : 15000,
          timeout: enableHighAccuracy ? 15000 : 30000,
        },
      )
    }

    startWatching(true)

    return () => {
      disposed = true
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
    }
  }, [apiClient, destinationLat, destinationLng, displayName, isLeaving, isSharing, participantId, roomId])

  const handleToggleSharing = (nextSharing: boolean) => {
    if (nextSharing) {
      if (!destination) {
        setErrorMessage('先に目的地を設定してください。')
        return
      }
      if (!window.isSecureContext) {
        setErrorMessage('位置情報を使うにはHTTPS接続が必要です。')
        return
      }
      if (!navigator.geolocation) {
        setErrorMessage('このブラウザーでは位置情報を利用できません。')
        return
      }
    }

    setErrorMessage(null)
    setIsSharing(nextSharing)
  }

  return (
    <div className={styles['location-sharing']} aria-live="polite">
      <div className={styles.controlsRow}>
        <div className={styles.toggleStack}>
          <label className={styles['location-sharing__switch-row']}>
            <input
              type="checkbox"
              className={styles['location-sharing__switch-input']}
              checked={isSharing}
              onChange={(event) => handleToggleSharing(event.target.checked)}
            />
            <span className={styles['location-sharing__switch-slider']} aria-hidden="true" />
            <span className={styles['location-sharing__switch-label']}>共有中</span>
          </label>

          <label className={styles['location-sharing__jam-row']}>
            <input
              type="checkbox"
              checked={jamOutsideRadius}
              onChange={(event) => setJamOutsideRadius(event.target.checked)}
            />
            <span>ジャミング</span>
          </label>
        </div>

        {roomId && onRequestLeave && (
          <button
            type="button"
            className={styles.leaveButton}
            onClick={onRequestLeave}
            disabled={isLeaving}
          >
            退室する
          </button>
        )}
      </div>

      {errorMessage && (
        <p className={styles['location-sharing__error']} role="status">
          {errorMessage}
        </p>
      )}
    </div>
  )
}