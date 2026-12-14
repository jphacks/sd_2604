import { useState } from 'react'
import '../App.css'
import { useMapRoom } from '../hooks/useMapRoom'
import DestinationMap from './DestinationMap'
import DestinationSettings from './DestinationSettings'
import InviteDialog from './InviteDialog'
import LeaveRoomDialog from './LeaveRoomDialog'
import type { MapApiClient } from './MapApiClient'
import MeetingTimeSettings from './MeetingTimeSettings'
import MemberLocationSharing from './MemberLocationSharing'
import MemberStatusPanel from './MemberStatusPanel'
import RoomLayout from './RoomLayout'
import { readRoomPassword } from '../utils/storage'

interface MapFeatureProps {
  apiClient: MapApiClient
  roomInfo?: {
    title?: string
    meetingPlace?: string
    meetingTime?: string
  }
  participant?: {
    id: string
    name: string
  }
  roomId?: string | null
  onLeaveRoom?: () => void
  /** この端末の鍵が使えなくなったとき。参加し直してもらう */
  onSessionExpired?: () => void
}

export default function MapFeature({ apiClient, participant, roomInfo, roomId, onLeaveRoom, onSessionExpired }: MapFeatureProps) {
  const [isLeaveDialogOpen, setIsLeaveDialogOpen] = useState(false)
  const [isInviteOpen, setIsInviteOpen] = useState(false)
  const {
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
  } = useMapRoom({
    apiClient,
    roomId,
    participantId: participant?.id,
    roomInfoMeetingTime: roomInfo?.meetingTime,
    onSessionExpired,
  })

  const handleOpenLeaveDialog = () => {
    clearLeaveRoomError()
    setIsLeaveDialogOpen(true)
  }

  const handleCancelLeaveDialog = () => {
    if (isLeavingRoom) return
    clearLeaveRoomError()
    setIsLeaveDialogOpen(false)
  }

  const handleConfirmLeave = async () => {
    const left = await leaveRoom()
    if (left) {
      setIsLeaveDialogOpen(false)
      onLeaveRoom?.()
    }
  }

  return (
    <RoomLayout
      roomId={roomId}
      meetingTime={meetingTime ?? undefined}
      connectionLabel={connectionError ? 'Disconnected' : mapState ? 'Active' : 'Connecting'}
      connectionError={connectionError}
      onInvite={roomId ? () => setIsInviteOpen(true) : undefined}
      meetingTimeControl={
        <MeetingTimeSettings
          meetingTime={meetingTime}
          isSaving={isSavingMeetingTime}
          errorMessage={meetingTimeSaveError}
          isLocked={meetingTimeLocked}
          onSave={saveMeetingTime}
        />
      }
      mapControls={
        <DestinationSettings
          destination={destination}
          destinationName={mapState?.destinationName ?? roomInfo?.meetingPlace ?? null}
          destinationAddress={mapState?.destinationAddress ?? null}
          isSaving={isSavingDestination}
          saveError={destinationSaveError}
          isPickingOnMap={isPickingOnMap}
          mapPickedPoint={mapPickedPoint}
          mapPickVersion={mapPickVersion}
          isLocked={destinationLocked}
          onPickingChange={setIsPickingOnMap}
          onPreviewChange={setPreviewDestination}
          onSave={saveDestination}
        />
      }
      map={
        <DestinationMap
          state={mapState}
          destination={destination}
          isPickingOnMap={isPickingOnMap}
          viewRevision={viewRevision}
          onPickDestination={pickDestinationOnMap}
        />
      }
      memberStatus={
        <MemberStatusPanel
          members={mapState?.members ?? []}
          destination={destination}
          meetingTime={meetingTime ?? undefined}
          onAddDelay={handleAddDelay}
          errorMessage={meetingTimeSaveError}
        />
      }
    >
      <MemberLocationSharing
        apiClient={apiClient}
        destination={destination}
        roomId={roomId}
        userId={participant?.id}
        userName={participant?.name}
        isLeaving={isLeavingRoom}
        onRequestLeave={roomId && onLeaveRoom ? handleOpenLeaveDialog : undefined}
      />
      <LeaveRoomDialog
        isOpen={isLeaveDialogOpen}
        isLeaving={isLeavingRoom}
        isOwner={isOwner}
        memberCount={mapState?.members.length ?? 1}
        errorMessage={leaveRoomError}
        onCancel={handleCancelLeaveDialog}
        onConfirm={() => void handleConfirmLeave()}
      />
      {roomId && isInviteOpen && (
        <InviteDialog
          apiClient={apiClient}
          roomId={roomId}
          placeName={mapState?.destinationName ?? roomInfo?.meetingPlace ?? null}
          placeAddress={mapState?.destinationAddress ?? null}
          meetingTime={meetingTime}
          password={readRoomPassword(roomId)}
          onClose={() => setIsInviteOpen(false)}
        />
      )}
    </RoomLayout>
  )
}