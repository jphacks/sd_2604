import { setWorkerUrl } from 'maplibre-gl'
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useRef } from 'react'
import type { MapRef } from 'react-map-gl/maplibre'
import Map, { Layer, Marker, NavigationControl, Source } from 'react-map-gl/maplibre'
import type { Destination, MapState, MemberStatus } from '../types/index'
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
  const visibleMembers = (state?.members ?? []).filter(
    (member): member is MemberStatus & { lat: number; lng: number } =>
      member.lat !== null && member.lng !== null,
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
        // 目的地を選んでいる間は、地図をタップした所を目的地にする。ドラッグやピンチは地図が受け取るので、指でも地図を動かせる（#84）
        onClick={isPickingOnMap ? (event) => onPickDestination({ lat: event.lngLat.lat, lng: event.lngLat.lng }) : undefined}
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
        <div className={styles['destination-map__pick-layer']} role="status">
          <span>地図をドラッグして移動、タップして目的地を選択</span>
        </div>
      )}
    </div>
  )
}
