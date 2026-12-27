import { useCallback, useEffect, useState } from 'react'
import type { MapApiClient } from '../component/MapApiClient'
import type { Destination, DestinationInput, MapState } from '../types/index'
import { readRoomOwnerId, readRoomParticipant, writeRoomOwnerId } from '../utils/storage'

const MAP_POLL_INTERVAL_MS = 5000

interface UseMapRoomParams {
  apiClient: MapApiClient
  roomId?: string | null
  participantId?: string | null
  roomInfoMeetingTime?: string
}

export function useMapRoom({ apiClient, roomId, participantId, roomInfoMeetingTime }: UseMapRoomParams) {
  const [mapState, setMapState] = useState<MapState | null>(null)
  const [connectionError, setConnectionError] = useState(false)
  const [isSavingDestination, setIsSavingDestination] = useState(false)
  const [destinationSaveError, setDestinationSaveError] = useState<string | null>(null)
  const [isSavingMeetingTime, setIsSavingMeetingTime] = useState(false)
  const [meetingTimeSaveError, setMeetingTimeSaveError] = useState<string | null>(null)
  const [previewDestination, setPreviewDestination] = useState<Destination | null>(null)
  const [isPickingOnMap, setIsPickingOnMap] = useState(false)
  const [mapPickedPoint, setMapPickedPoint] = useState<Destination | null>(null)
  const [mapPickVersion, setMapPickVersion] = useState(0)
  const [viewRevision, setViewRevision] = useState(0)
  const [isLeavingRoom, setIsLeavingRoom] = useState(false)
  const [leaveRoomError, setLeaveRoomError] = useState<string | null>(null)

  const currentParticipantId = participantId ?? readRoomParticipant(roomId)?.id ?? null
  const persistedOwnerId = readRoomOwnerId(roomId)

  const isOwner = !!roomId && !!currentParticipantId && (
    mapState
      ? mapState.ownerId === currentParticipantId
      : persistedOwnerId === currentParticipantId
  )
  const destinationLocked = Boolean(roomId) && !isOwner
  const meetingTimeLocked = Boolean(roomId) && !isOwner

  useEffect(() => {
    if (roomId && mapState && mapState.ownerId !== undefined) {
      writeRoomOwnerId(roomId, mapState.ownerId ?? null)
    }
  }, [roomId, mapState])

  const refreshMapState = useCallback(async () => {
    try {
      const nextState = await apiClient.getMapState(roomId)
      setMapState(nextState)
      setConnectionError(false)
    } catch {
      setConnectionError(true)
    }
  }, [apiClient, roomId])

  useEffect(() => {
    if (isLeavingRoom) return
    let disposed = false
    let intervalId: number | null = null

    const runRefresh = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      try {
        const nextState = await apiClient.getMapState(roomId)
        if (!disposed) {
          setMapState(nextState)
          setConnectionError(false)
        }
      } catch {
        if (!disposed) setConnectionError(true)
      }
    }

    const startPolling = () => {
      if (intervalId !== null) return
      intervalId = window.setInterval(() => void runRefresh(), MAP_POLL_INTERVAL_MS)
    }

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId)
        intervalId = null
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopPolling()
      } else {
        void runRefresh()
        startPolling()
      }
    }

    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      void runRefresh()
      startPolling()
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    return () => {
      disposed = true
      stopPolling()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [apiClient, isLeavingRoom, roomId])

  const destination = previewDestination ?? mapState?.destination ?? null
  const meetingTime = roomInfoMeetingTime ?? mapState?.meetingTime ?? null

  const saveDestination = async (nextDestination: DestinationInput) => {
    if (!isOwner) {
      setDestinationSaveError('オーナーだけが目的地を変更できます。')
      return false
    }

    setIsSavingDestination(true)
    setDestinationSaveError(null)

    try {
      const updatedDestination = await apiClient.updateDestination(roomId, {
        ...nextDestination,
        userId: currentParticipantId ?? null,
      })
      setMapState((current) => ({
        destination: { lat: updatedDestination.lat, lng: updatedDestination.lng },
        destinationName: updatedDestination.name ?? current?.destinationName ?? null,
        destinationAddress: updatedDestination.address ?? current?.destinationAddress ?? null,
        meetingTime: current?.meetingTime ?? null,
        ownerId: current?.ownerId ?? null,
        members: current?.members ?? [],
      }))
      setViewRevision((revision) => revision + 1)
      return true
    } catch {
      setDestinationSaveError('保存できませんでした。接続を確認して、もう一度お試しください。')
      return false
    } finally {
      setIsSavingDestination(false)
    }
  }

  const saveMeetingTime = async (nextMeetingTime: string | null) => {
    if (!isOwner) {
      setMeetingTimeSaveError('オーナーだけが集合時刻を変更できます。')
      return false
    }

    setIsSavingMeetingTime(true)
    setMeetingTimeSaveError(null)

    try {
      const updatedMeetingTime = await apiClient.updateMeetingTime(roomId, nextMeetingTime, currentParticipantId ?? null)
      setMapState((current) => ({
        destination: current?.destination ?? null,
        destinationName: current?.destinationName ?? null,
        destinationAddress: current?.destinationAddress ?? null,
        meetingTime: updatedMeetingTime,
        ownerId: current?.ownerId ?? null,
        members: current?.members ?? [],
      }))
      await refreshMapState()
      return true
    } catch {
      setMeetingTimeSaveError('集合時刻を保存できませんでした。接続を確認してください。')
      return false
    } finally {
      setIsSavingMeetingTime(false)
    }
  }

  const pickDestinationOnMap = (point: Destination) => {
    setMapPickedPoint(point)
    setMapPickVersion((version) => version + 1)
    setPreviewDestination(point)
    setIsPickingOnMap(false)
  }

  const handleAddDelay = async (minutes: number, memberId: string) => {
    if (!roomId || !memberId) return
    try {
      await apiClient.applyDelay(roomId, memberId, minutes)
      await refreshMapState()
    } catch {
      setMeetingTimeSaveError('遅延時間の更新に失敗しました。')
    }
  }

  const clearLeaveRoomError = () => {
    setLeaveRoomError(null)
  }

  const leaveRoom = async (): Promise<boolean> => {
    if (!roomId) return false

    setIsLeavingRoom(true)
    setLeaveRoomError(null)

    try {
      if (currentParticipantId) {
        await apiClient.leaveRoom(roomId, currentParticipantId)
      }
      return true
    } catch {
      setLeaveRoomError('退室処理に失敗しました。通信環境を確認してもう一度お試しください。')
      return false
    } finally {
      setIsLeavingRoom(false)
    }
  }

  return {
    mapState,
    connectionError,
    isSavingDestination,
    destinationSaveError,
    isSavingMeetingTime,
    meetingTimeSaveError,
    isPickingOnMap,
    mapPickedPoint,
    mapPickVersion,
    viewRevision,
    isOwner,
    destinationLocked,
    meetingTimeLocked,
    destination,
    meetingTime,
    currentParticipantId,
    isLeavingRoom,
    leaveRoomError,
    setIsPickingOnMap,
    setPreviewDestination,
    saveDestination,
    saveMeetingTime,
    pickDestinationOnMap,
    handleAddDelay,
    clearLeaveRoomError,
    leaveRoom,
  }
}