import { useState } from 'react'
import '../App.css'
import { useMapRoom } from '../hooks/useMapRoom'
import DestinationMap from './DestinationMap'
import DeleteRoomDialog from './DeleteRoomDialog'
import DestinationSettings from './DestinationSettings'
import LeaveRoomDialog from './LeaveRoomDialog'
import type { MapApiClient } from './MapApiClient'
import MeetingTimeSettings from './MeetingTimeSettings'
import MemberLocationSharing from './MemberLocationSharing'
import MemberStatusPanel from './MemberStatusPanel'
import RoomLayout from './RoomLayout'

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
}

export default function MapFeature({ apiClient, participant, roomInfo, roomId, onLeaveRoom }: MapFeatureProps) {
  const [isLeaveDialogOpen, setIsLeaveDialogOpen] = useState(false)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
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
    isDeletingRoom,
    deleteRoomError,
    setIsPickingOnMap,
    setPreviewDestination,
    saveDestination,
    saveMeetingTime,
    pickDestinationOnMap,
    handleAddDelay,
    clearLeaveRoomError,
    leaveRoom,
    clearDeleteRoomError,
    deleteRoom,
  } = useMapRoom({
    apiClient,
    roomId,
    participantId: participant?.id,
    roomInfoMeetingTime: roomInfo?.meetingTime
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

  const handleOpenDeleteDialog = () => {
    clearDeleteRoomError()
    setIsDeleteDialogOpen(true)
  }

  const handleCancelDeleteDialog = () => {
    if (isDeletingRoom) return
    clearDeleteRoomError()
    setIsDeleteDialogOpen(false)
  }

  const handleConfirmDelete = async () => {
    const deleted = await deleteRoom()
    if (deleted) {
      setIsDeleteDialogOpen(false)
      onLeaveRoom?.()
    }
  }

  return (
    <RoomLayout
      roomId={roomId}
      meetingTime={meetingTime ?? undefined}
      connectionLabel={connectionError ? 'Disconnected' : mapState ? 'Active' : 'Connecting'}
      connectionError={connectionError}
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
        isDeletingRoom={isDeletingRoom}
        isOwner={isOwner}
        onRequestLeave={roomId && onLeaveRoom ? handleOpenLeaveDialog : undefined}
        onRequestDeleteRoom={roomId && onLeaveRoom && isOwner ? handleOpenDeleteDialog : undefined}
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
      <DeleteRoomDialog
        isOpen={isDeleteDialogOpen}
        isDeleting={isDeletingRoom}
        memberCount={mapState?.members.length ?? 1}
        errorMessage={deleteRoomError}
        onCancel={handleCancelDeleteDialog}
        onConfirm={() => void handleConfirmDelete()}
      />
    </RoomLayout>
  )
}