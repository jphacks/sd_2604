import { useCallback, useEffect, useState } from 'react'
import type { MapApiClient } from '../component/MapApiClient'
import { clearRoomSession } from '../utils/storage'

type RoomLookupState = 'exists' | 'not_found' | 'error'

interface RoomLookupResult {
  roomId: string
  state: RoomLookupState
}

type RoomAccessStatus = 'idle' | 'checking' | 'exists' | 'not_found' | 'error'

interface UseRoomExistenceParams {
  apiClient: MapApiClient
  hasRoomParam: boolean
  roomId: string | null
}

export function useRoomExistence({ apiClient, hasRoomParam, roomId }: UseRoomExistenceParams) {
  const [lookup, setLookup] = useState<RoomLookupResult | null>(null)
  const [retryCount, setRetryCount] = useState(0)

  const matchedState = roomId && lookup?.roomId === roomId ? lookup.state : null

  const status: RoomAccessStatus = !hasRoomParam
    ? 'idle'
    : !roomId
      ? 'not_found'
      : matchedState ?? 'checking'

  useEffect(() => {
    if (!roomId || matchedState !== null) return
    let disposed = false

    const verifyRoom = async () => {
      try {
        const exists = await apiClient.checkRoomExists(roomId)
        if (disposed) return

        if (!exists) {
          clearRoomSession(roomId)
          setLookup({ roomId, state: 'not_found' })
          return
        }

        setLookup({ roomId, state: 'exists' })
      } catch {
        if (!disposed) {
          setLookup({ roomId, state: 'error' })
        }
      }
    }

    void verifyRoom()

    return () => {
      disposed = true
    }
  }, [apiClient, matchedState, retryCount, roomId])

  const markRoomAsExisting = useCallback((nextRoomId: string) => {
    setLookup({ roomId: nextRoomId, state: 'exists' })
  }, [])

  const markRoomAsNotFound = useCallback((targetRoomId: string) => {
    clearRoomSession(targetRoomId)
    setLookup({ roomId: targetRoomId, state: 'not_found' })
  }, [])

  const retryCheck = useCallback(() => {
    setLookup(null)
    setRetryCount((count) => count + 1)
  }, [])

  const resetLookup = useCallback(() => {
    setLookup(null)
  }, [])

  return {
    status,
    markRoomAsExisting,
    markRoomAsNotFound,
    retryCheck,
    resetLookup,
  }
}
