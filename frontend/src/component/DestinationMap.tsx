import { setWorkerUrl } from 'maplibre-gl'
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { MapRef } from 'react-map-gl/maplibre'
import Map, { Layer, Marker, NavigationControl, Source, useControl } from 'react-map-gl/maplibre'
import { useSelfPosition } from '../hooks/useSelfPosition'
import type { Destination, MapState, MemberStatus } from '../types/index'
import { formatBearing, formatDistance, getStraightLineDistanceMetres } from '../utils/mapMath'
import styles from './DestinationMap.module.css'
import MapJumpButtons from './MapJumpButtons'
import jumpStyles from './MapJumpButtons.module.css'

setWorkerUrl(mapLibreWorkerUrl)

// 地図を現在地・目的地へ動かすときの、少なくともこれだけは寄せる縮尺（#87）
const JUMP_MIN_ZOOM = 15

/**
 * 中身を地図の右下のボタンの並びに置く。ズームのボタン（NavigationControl）より後に置くと、その上に並ぶ
 */
function BottomRightControl({ children }: { children: ReactNode }) {
  const [container] = useState(() => {
    const element = document.createElement('div')
    element.className = 'maplibregl-ctrl'
    return element
  })
  useControl(() => ({ onAdd: () => container, onRemove: () => container.remove() }), { position: 'bottom-right' })
  return createPortal(children, container)
}

export interface DestinationMapProps {
  state: MapState | null
  destination: Destination | null
  isPickingOnMap: boolean
  viewRevision: number
  onPickDestination: (destination: Destination) => void
  /** 地図を作れなかったとき（WebGL2 が使えないなど）に呼ぶ。#66 */
  onMapError?: () => void
}

export default function DestinationMap({
  state,
  destination,
  isPickingOnMap,
  viewRevision,
  onPickDestination,
  onMapError,
}: DestinationMapProps) {
  const mapRef = useRef<MapRef>(null)
  const { position: selfPosition, isLocating, errorMessage: locateError, locate } = useSelfPosition()

  const jumpTo = (point: Destination) => {
    const map = mapRef.current
    if (!map) return
    map.flyTo({ center: [point.lng, point.lat], zoom: Math.max(map.getZoom(), JUMP_MIN_ZOOM) })
  }

  const jumpToSelf = async () => {
    const point = await locate()
    if (point) jumpTo(point)
  }
  const pointerRef = useRef<{
    lastX: number
    lastY: number
    moved: boolean
  } | null>(null)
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
        onError={(event) => {
          // 地図そのものを作れなかったとき（WebGL2 が使えないなど）は target が null で届く。
          // それ以外（タイルの読み込みの失敗など）は今までどおりログに出すだけにする
          if (event.target) {
            console.error(event.error)
            return
          }
          console.warn('地図を表示できないため、簡易の地図に切り替えます', event.error)
          onMapError?.()
        }}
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
      {selfPosition && (
        <Marker longitude={selfPosition.lng} latitude={selfPosition.lat} anchor="center">
          <span className={jumpStyles.selfDot} role="img" aria-label="あなたの現在地（自分にだけ見えます）" title="あなたの現在地" />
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
      <BottomRightControl>
        <MapJumpButtons
          hasDestination={destination !== null}
          isLocating={isLocating}
          onJumpToSelf={() => void jumpToSelf()}
          onJumpToDestination={() => destination && jumpTo(destination)}
        />
      </BottomRightControl>
      </Map>
      {locateError && <p className={jumpStyles.message} role="alert">{locateError}</p>}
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
