import { useCallback, useEffect, useState } from 'react'
import { UnauthorizedError, type MapApiClient } from '../component/MapApiClient'
import type { Destination, DestinationInput, MapState } from '../types/index'
import { readRoomOwnerId, readRoomParticipant, writeRoomOwnerId } from '../utils/storage'

interface UseMapRoomParams {
  apiClient: MapApiClient
  roomId?: string | null
  participantId?: string | null
  roomInfoMeetingTime?: string
  /** この端末の鍵が使えなくなったとき（退室した・鍵を配る前のルームなど）。参加し直してもらう */
  onSessionExpired?: () => void
}

export function useMapRoom({ apiClient, roomId, participantId, roomInfoMeetingTime, onSessionExpired }: UseMapRoomParams) {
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
  const [isSessionExpired, setIsSessionExpired] = useState(false)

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

  useEffect(() => {
    if (isSessionExpired) onSessionExpired?.()
  }, [isSessionExpired, onSessionExpired])

  /** 鍵が使えないエラーなら、参加し直してもらう */
  const expireSessionIfUnauthorized = (error: unknown): boolean => {
    if (!(error instanceof UnauthorizedError)) return false
    setIsSessionExpired(true)
    return true
  }

  const refreshMapState = useCallback(async () => {
    try {
      const nextState = await apiClient.getMapState(roomId)
      setMapState(nextState)
      setConnectionError(false)
    } catch (error) {
      if (error instanceof UnauthorizedError) setIsSessionExpired(true)
      else setConnectionError(true)
    }
  }, [apiClient, roomId])

  useEffect(() => {
    if (isLeavingRoom || isSessionExpired) return
    let disposed = false

    const runRefresh = async () => {
      try {
        const nextState = await apiClient.getMapState(roomId)
        if (!disposed) {
          setMapState(nextState)
          setConnectionError(false)
        }
      } catch (error) {
        if (disposed) return
        if (error instanceof UnauthorizedError) setIsSessionExpired(true)
        else setConnectionError(true)
      }
    }

    void runRefresh()
    const intervalId = window.setInterval(() => void runRefresh(), 2000)

    return () => {
      disposed = true
      window.clearInterval(intervalId)
    }
  }, [apiClient, isLeavingRoom, isSessionExpired, roomId])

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
    } catch (error) {
      if (expireSessionIfUnauthorized(error)) return false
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
    } catch (error) {
      if (expireSessionIfUnauthorized(error)) return false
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
    } catch (error) {
      if (expireSessionIfUnauthorized(error)) return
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