import { useState } from 'react'
import '../App.css'
import { useMapRoom } from '../hooks/useMapRoom'
import DestinationMap from './DestinationMap'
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
    roomInfoMeetingTime: roomInfo?.meetingTime
  })

  // 目的地の設定パネルを出す場所（メンバーの状況の上）。地図に重ならないようにする
  const [destinationPanelHost, setDestinationPanelHost] = useState<HTMLDivElement | null>(null)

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
          panelHost={destinationPanelHost}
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
        <>
          <div ref={setDestinationPanelHost} />
          <MemberStatusPanel
            members={mapState?.members ?? []}
            destination={destination}
            meetingTime={meetingTime ?? undefined}
            onAddDelay={handleAddDelay}
            errorMessage={meetingTimeSaveError}
          />
        </>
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
    </RoomLayout>
  )
}