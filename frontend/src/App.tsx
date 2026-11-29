import { useState } from 'react'
import './App.css'
import CreateRoomPage from './component/CreateRoomPage'
import JoinRoomPage from './component/JoinRoomPage'
import { MapApiClient } from './component/MapApiClient'
import MapFeature from './component/MapFeature'
import RoomNotFoundPage from './component/RoomNotFoundPage'
import { useRoomExistence } from './hooks/useRoomExistence'
import { clearRoomSession, readRoomParticipant } from './utils/storage'

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? 'https://backend.yonu33.workers.dev').replace(/\/+$/, '')

interface UrlRoomParam {
  hasParam: boolean
  roomId: string | null
}

function getUrlRoomParam(): UrlRoomParam {
  if (typeof window === 'undefined') return { hasParam: false, roomId: null }
  const params = new URLSearchParams(window.location.search)
  if (!params.has('room')) return { hasParam: false, roomId: null }
  const raw = params.get('room')?.trim() ?? ''
  return { hasParam: true, roomId: raw || null }
}

function setRoomIdInUrl(roomId: string) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('room', roomId)
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}

function clearRoomIdFromUrl() {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.delete('room')
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}

interface AppProps {
  roomInfo?: {
    title?: string
    meetingPlace?: string
    meetingTime?: string
  }
  participant?: {
    id: string
    name: string
  }
}

export default function App({ roomInfo, participant }: AppProps) {
  const [apiClient] = useState(() => new MapApiClient(apiBaseUrl))
  const [urlRoom, setUrlRoom] = useState<UrlRoomParam>(getUrlRoomParam)
  const roomId = urlRoom.roomId
  
  const [joinedParticipant, setJoinedParticipant] = useState<{ id: string; name: string } | undefined>(() => {
    if (!roomId) return undefined
    return readRoomParticipant(roomId) ?? undefined
  })

  const {
    status: roomStatus,
    markRoomAsExisting,
    markRoomAsNotFound,
    retryCheck,
    resetLookup,
  } = useRoomExistence({
    apiClient,
    hasRoomParam: urlRoom.hasParam,
    roomId,
  })

  const handleRoomCreated = (newRoomId: string, newParticipant: { id: string; name: string }) => {
    markRoomAsExisting(newRoomId)
    setJoinedParticipant(newParticipant)
    setUrlRoom({ hasParam: true, roomId: newRoomId })
    setRoomIdInUrl(newRoomId)
  }

  const handleJoinSuccess = (newParticipant: { id: string; name: string }) => {
    setJoinedParticipant(newParticipant)
  }

  const handleBackToCreate = () => {
    if (roomId) {
      clearRoomSession(roomId)
    }
    clearRoomIdFromUrl()
    resetLookup()
    setJoinedParticipant(undefined)
    setUrlRoom({ hasParam: false, roomId: null })
  }

  const handleRoomNotFound = () => {
    if (roomId) {
      markRoomAsNotFound(roomId)
    }
    setJoinedParticipant(undefined)
  }

  if (roomStatus === 'checking' || roomStatus === 'not_found' || roomStatus === 'error') {
    return (
      <RoomNotFoundPage
        mode={roomStatus}
        roomId={roomId}
        onBackToCreate={handleBackToCreate}
        onRetry={retryCheck}
      />
    )
  }

  const roomParticipant = readRoomParticipant(roomId)
  const hasJoinedRoom = Boolean(roomId && (joinedParticipant || participant || roomParticipant))

  // 参加済み
  if (roomId && hasJoinedRoom) {
    return (
      <MapFeature 
        apiClient={apiClient} 
        roomInfo={roomInfo} 
        participant={joinedParticipant ?? participant ?? roomParticipant ?? undefined} 
        roomId={roomId} 
        onLeaveRoom={handleBackToCreate}
        onRoomNotFound={handleRoomNotFound}
      />
    )
  }

  // 未参加
  if (roomId) {
    return (
      <JoinRoomPage 
        roomId={roomId} 
        apiClient={apiClient} 
        onJoinSuccess={handleJoinSuccess} 
        onRoomNotFound={handleRoomNotFound}
      />
    )
  }

  // 部屋作成
  return (
    <CreateRoomPage 
      apiClient={apiClient} 
      onRoomCreated={handleRoomCreated} 
    />
  )
}