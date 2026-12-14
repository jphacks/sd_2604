import { setWorkerUrl } from 'maplibre-gl'
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useRef, type MouseEvent as ReactMouseEvent } from 'react'
import type { MapRef } from 'react-map-gl/maplibre'
import Map, { Layer, Marker, NavigationControl, Source } from 'react-map-gl/maplibre'
import type { Destination, MapState, MemberStatus } from '../types/index'
import { isArrived } from '../utils/arrival'
import { formatBearing, formatDistance, getStraightLineDistanceMetres } from '../utils/mapMath'
import styles from './DestinationMap.module.css'

setWorkerUrl(mapLibreWorkerUrl)

interface DestinationMapProps {
  state: MapState | null
  destination: Destination | null
  isPickingOnMap: boolean
  viewRevision: number
  onPickDestination: (destination: Destination) => void
}

export default function DestinationMap({
  state,
  destination,
  isPickingOnMap,
  viewRevision,
  onPickDestination,
}: DestinationMapProps) {
  const mapRef = useRef<MapRef>(null)
  const pointerRef = useRef<{
    lastX: number
    lastY: number
    moved: boolean
  } | null>(null)
  // 着いた人は、GPS の誤差で道の真ん中などに出てしまうので、測った位置ではなく目的地のピンの下にまとめて出す（#38）。
  // 到着はルームに保存した目的地で判定しているので、目的地を選び直している途中のプレビューではなく、保存した目的地に出す。
  const arrivalPoint = state?.destination ?? null
  const arrivedMembers = arrivalPoint ? (state?.members ?? []).filter(isArrived) : []
  const visibleMembers = (state?.members ?? []).filter(
    (member): member is MemberStatus & { lat: number; lng: number } =>
      member.lat !== null && member.lng !== null && !(arrivalPoint && isArrived(member)),
  )

  const radiusCoordinates = destination ? Array.from({ length: 65 }, (_, index) => {
    const angle = (index / 64) * Math.PI * 2
    const latitudeOffset = (500 / 111_320) * Math.sin(angle)
    const longitudeOffset =
      (500 / (111_320 * Math.cos((destination.lat * Math.PI) / 180))) * Math.cos(angle)

    return [destination.lng + longitudeOffset, destination.lat + latitudeOffset]
  }) : []
  const radiusArea = destination ? {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: [radiusCoordinates],
    },
  } : null

  const handlePickMouseDown = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    pointerRef.current = {
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
    }
  }

  const handlePickMouseMove = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const pointer = pointerRef.current
    if (!pointer || event.buttons !== 1) return

    const deltaX = event.clientX - pointer.lastX
    const deltaY = event.clientY - pointer.lastY
    if (Math.hypot(deltaX, deltaY) > 2) {
      pointer.moved = true
    }
    if (pointer.moved) mapRef.current?.getMap().panBy([deltaX, deltaY], { duration: 0 })

    pointer.lastX = event.clientX
    pointer.lastY = event.clientY
  }

  const handlePickClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const pointer = pointerRef.current
    pointerRef.current = null
    if (pointer?.moved) return

    const bounds = event.currentTarget.getBoundingClientRect()
    const point = mapRef.current?.getMap().unproject([
      event.clientX - bounds.left,
      event.clientY - bounds.top,
    ])
    if (point) onPickDestination({ lat: point.lat, lng: point.lng })
  }

  return (
    <div className={styles['destination-map']}>
      <Map
        ref={mapRef}
        key={`${state?.destination?.lat ?? 'none'},${state?.destination?.lng ?? 'none'}:${viewRevision}`}
        initialViewState={{
          longitude: destination?.lng ?? 140.8824,
          latitude: destination?.lat ?? 38.2606,
          zoom: 14,
        }}
        mapStyle="https://tiles.openfreemap.org/styles/liberty"
        cursor={isPickingOnMap ? 'crosshair' : undefined}
      >
      {radiusArea && (
        <Source id="privacy-radius" type="geojson" data={radiusArea}>
          <Layer
            id="privacy-radius-fill"
            type="fill"
            paint={{
              'fill-color': '#237765',
              'fill-opacity': 0.1,
            }}
          />
          <Layer
            id="privacy-radius-outline"
            type="line"
            paint={{
              'line-color': '#237765',
              'line-opacity': 0.72,
              'line-width': 2,
              'line-dasharray': [2, 2],
            }}
          />
        </Source>
      )}
      {destination && (
        <Marker longitude={destination.lng} latitude={destination.lat} anchor="bottom">
          <div className={[
            styles['map-marker'],
            isPickingOnMap && styles['map-marker--transparent'],
          ].filter(Boolean).join(' ')} aria-label="目的地">
            <span className={styles['map-marker__label']}>目的地</span>
            <span className={styles['map-marker__pin']} />
          </div>
        </Marker>
      )}
      {arrivalPoint && arrivedMembers.length > 0 && (
        <Marker longitude={arrivalPoint.lng} latitude={arrivalPoint.lat} anchor="top" offset={[0, 6]}>
          <div className={[
            styles['arrived-group'],
            isPickingOnMap && styles['map-marker--transparent'],
          ].filter(Boolean).join(' ')}>
            <span className={styles['arrived-group__title']}>到着済み</span>
            <span className={styles['arrived-group__members']}>
              {arrivedMembers.map((member) => (
                <span key={member.id} className={styles['arrived-group__member']}>
                  <span className={styles['arrived-group__avatar']} aria-hidden="true">
                    {member.name.slice(0, 1)}
                  </span>
                  {member.name}
                </span>
              ))}
            </span>
          </div>
        </Marker>
      )}
      {visibleMembers.map((member) => (
        <Marker key={member.id} longitude={member.lng} latitude={member.lat} anchor="bottom">
          <div
            className={[
              styles['map-marker'],
              member.locationJammed && styles['map-marker--jammed'],
              isPickingOnMap && styles['map-marker--transparent'],
            ].filter(Boolean).join(' ')}
            aria-label={member.locationJammed
              ? `${member.name}のおおよその位置${formatBearing(member.bearingDegrees) ? `、${formatBearing(member.bearingDegrees)}方向` : ''}${member.etaMinutes === null || member.etaMinutes === undefined ? '' : `、到着目安${member.etaMinutes}分`}`
              : `${member.name}の現在地${destination ? `、目的地まで${formatDistance(getStraightLineDistanceMetres(member, destination))}` : ''}${member.etaMinutes === null || member.etaMinutes === undefined ? '' : `、到着目安${member.etaMinutes}分`}`}
            title={member.name}
          >
            <span className={styles['map-marker__member-label']}>
              <strong>{member.name}</strong>
              {member.locationJammed ? (
                <span>
                  {formatBearing(member.bearingDegrees) ?? '方角不明'}方面
                  {member.etaMinutes === null || member.etaMinutes === undefined
                    ? ' · 計測中'
                    : ` · ${member.paceIsEstimated ? '徒歩目安' : '約'}${member.etaMinutes}分`}
                </span>
              ) : (
                <span>
                  {destination ? formatDistance(getStraightLineDistanceMetres(member, destination)) : '位置共有中'}
                  {member.etaMinutes === null || member.etaMinutes === undefined
                    ? ''
                    : ` · ${member.paceIsEstimated ? '徒歩目安' : '約'}${member.etaMinutes}分`}
                </span>
              )}
            </span>
            <span className={styles['map-marker__avatar']} aria-hidden="true">
              {member.name.slice(0, 1)}
            </span>
          </div>
        </Marker>
      ))}
      <NavigationControl position="bottom-right" />
      </Map>
      {!destination && !isPickingOnMap && (
        <div className={styles['map-empty']} role="status">
          <span className={styles['map-empty__mark']} aria-hidden="true">+</span>
          <p className={styles['map-empty__eyebrow']}>MAP NOT READY</p>
          <h2>目的地を待っています</h2>
          <p>目的地を設定すると、ここに集合場所の地図が表示されます。</p>
        </div>
      )}

      {isPickingOnMap && (
        <button
          className={styles['destination-map__pick-layer']}
          type="button"
          aria-label="地図上をクリックして目的地を選択"
          onMouseDown={handlePickMouseDown}
          onMouseMove={handlePickMouseMove}
          onClick={handlePickClick}
        >
          <span>地図をドラッグして移動、タップして目的地を選択</span>
        </button>
      )}
    </div>
  )
}
