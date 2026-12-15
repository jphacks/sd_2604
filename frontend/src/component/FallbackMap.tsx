import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSelfPosition } from '../hooks/useSelfPosition'
import type { Destination, MemberStatus } from '../types/index'
import { formatBearing, formatDistance, getStraightLineDistanceMetres } from '../utils/mapMath'
import type { DestinationMapProps } from './DestinationMap'
import mapStyles from './DestinationMap.module.css'
import styles from './FallbackMap.module.css'
import MapJumpButtons from './MapJumpButtons'
import jumpStyles from './MapJumpButtons.module.css'

// 国土地理院の淡色地図（地名が日本語で、マーカーが目立つ）。画像のタイルなので WebGL がなくても出せる。出典の表示が必要
// https://maps.gsi.go.jp/development/ichiran.html
const TILE_URL = 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noreferrer">地理院タイル</a>'
const ATTRIBUTION_PREFIX = '<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>'
const DEFAULT_CENTER: L.LatLngTuple = [38.2606, 140.8824]
// DestinationMap（maplibre の zoom 14、512px のタイル）と同じくらいの範囲
const DEFAULT_ZOOM = 15
const PRIVACY_RADIUS_METRES = 500
// 地図を現在地・目的地へ動かすときの、少なくともこれだけは寄せる縮尺（DestinationMap の 15 と同じくらい。#87）
const JUMP_MIN_ZOOM = 16

type FallbackMapProps = Omit<DestinationMapProps, 'onMapError'>
type LocatedMember = MemberStatus & { lat: number; lng: number }

function createElement(tag: keyof HTMLElementTagNameMap, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** 中身の下端の真ん中を、地図上の点に合わせたマーカーのアイコン */
function createIcon(content: HTMLElement): L.DivIcon {
  const anchor = createElement('div', styles.anchor)
  anchor.append(content)
  return L.divIcon({ html: anchor, className: styles.icon, iconSize: [0, 0], iconAnchor: [0, 0] })
}

function createDestinationIcon(): L.DivIcon {
  const marker = createElement('div', mapStyles['map-marker'])
  marker.setAttribute('aria-label', '目的地')
  marker.append(createElement('span', mapStyles['map-marker__label'], '目的地'), createElement('span', mapStyles['map-marker__pin']))
  return createIcon(marker)
}

/** 参加者のマーカー。出す内容は DestinationMap のマーカーと揃える */
function createMemberIcon(member: LocatedMember, destination: Destination | null): L.DivIcon {
  const eta = member.etaMinutes === null || member.etaMinutes === undefined
    ? null
    : `${member.paceIsEstimated ? '徒歩目安' : '約'}${member.etaMinutes}分`
  const detail = member.locationJammed
    ? `${formatBearing(member.bearingDegrees) ?? '方角不明'}方面 · ${eta ?? '計測中'}`
    : [destination ? formatDistance(getStraightLineDistanceMetres(member, destination)) : '位置共有中', eta].filter(Boolean).join(' · ')

  const marker = createElement('div', [mapStyles['map-marker'], member.locationJammed && mapStyles['map-marker--jammed']].filter(Boolean).join(' '))
  marker.title = member.name
  const label = createElement('span', mapStyles['map-marker__member-label'])
  label.append(createElement('strong', undefined, member.name), createElement('span', undefined, detail))
  const avatar = createElement('span', mapStyles['map-marker__avatar'], member.name.slice(0, 1))
  avatar.setAttribute('aria-hidden', 'true')
  marker.append(label, avatar)
  return createIcon(marker)
}

/**
 * WebGL2 が使えない端末のための、簡易の地図（Leaflet と地理院タイル）。#66
 * 目的地・半径 500m の円・参加者の位置を出し、目的地を地図で選ぶこともできる。
 */
export default function FallbackMap({ state, destination, isPickingOnMap, viewRevision, onPickDestination }: FallbackMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const latestRef = useRef({ destination, isPickingOnMap, onPickDestination })
  const { position: selfPosition, isLocating, errorMessage: locateError, locate } = useSelfPosition()
  // 現在地・目的地へ動かすボタンの置き場所。地図の右下、ズームのボタンの上
  const [jumpContainer] = useState(() => createElement('div', 'leaflet-control'))

  useEffect(() => {
    latestRef.current = { destination, isPickingOnMap, onPickDestination }
  })

  // 地図を作る（最初の 1 回だけ）
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const initial = latestRef.current.destination
    const map = L.map(container, {
      center: initial ? [initial.lat, initial.lng] : DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
    })
    // ズームのボタンは DestinationMap と同じく右下に置く
    L.control.zoom({ position: 'bottomright', zoomInTitle: '拡大', zoomOutTitle: '縮小' }).addTo(map)
    // 右下では後から足したものが上に並ぶので、ズームのボタンの上に出る
    const JumpControl = L.Control.extend({
      onAdd: () => {
        // ボタンを押したときに、地図のクリック（目的地の選択）やドラッグにならないようにする
        L.DomEvent.disableClickPropagation(jumpContainer)
        return jumpContainer
      },
    })
    new JumpControl({ position: 'bottomright' }).addTo(map)
    map.attributionControl.setPrefix(ATTRIBUTION_PREFIX)
    L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, minZoom: 5, maxZoom: 18 }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    map.on('click', (event) => {
      const { isPickingOnMap: picking, onPickDestination: pick } = latestRef.current
      if (picking) pick({ lat: event.latlng.lat, lng: event.latlng.lng })
    })
    mapRef.current = map

    // 画面の向きを変えたときなど、入れ物の大きさが変わったら描き直す
    const resizeObserver = new ResizeObserver(() => map.invalidateSize())
    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [jumpContainer])

  const jumpTo = (point: Destination) => {
    const map = mapRef.current
    if (!map) return
    map.flyTo([point.lat, point.lng], Math.max(map.getZoom(), JUMP_MIN_ZOOM))
  }

  const jumpToSelf = async () => {
    const point = await locate()
    if (point) jumpTo(point)
  }

  // 保存した目的地が変わったときと、「目的地に戻る」が押されたときは、目的地を真ん中にする（DestinationMap と同じ）
  const savedLat = state?.destination?.lat
  const savedLng = state?.destination?.lng
  useEffect(() => {
    const center = latestRef.current.destination
    mapRef.current?.setView(center ? [center.lat, center.lng] : DEFAULT_CENTER, DEFAULT_ZOOM, { animate: false })
  }, [savedLat, savedLng, viewRevision])

  // 目的地・円・参加者を描き直す
  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    layer.clearLayers()

    if (destination) {
      L.circle([destination.lat, destination.lng], {
        radius: PRIVACY_RADIUS_METRES,
        color: '#237765',
        opacity: 0.72,
        weight: 2,
        dashArray: '4 4',
        fillColor: '#237765',
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(layer)
      // DestinationMap と同じく、参加者のマーカーより下に置く
      L.marker([destination.lat, destination.lng], { icon: createDestinationIcon(), interactive: false, keyboard: false, zIndexOffset: -1000 }).addTo(layer)
    }

    if (selfPosition) {
      const dot = createElement('span', jumpStyles.selfDot)
      dot.setAttribute('role', 'img')
      dot.setAttribute('aria-label', 'あなたの現在地（自分にだけ見えます）')
      L.marker([selfPosition.lat, selfPosition.lng], {
        icon: L.divIcon({ html: dot, className: styles.icon, iconSize: [16, 16], iconAnchor: [8, 8] }),
        interactive: false,
        keyboard: false,
      }).addTo(layer)
    }

    for (const member of state?.members ?? []) {
      if (member.lat === null || member.lng === null) continue
      const located: LocatedMember = { ...member, lat: member.lat, lng: member.lng }
      L.marker([located.lat, located.lng], { icon: createMemberIcon(located, destination), interactive: false, keyboard: false }).addTo(layer)
    }
  }, [state, destination, selfPosition])

  return (
    <div className={[mapStyles['destination-map'], isPickingOnMap && styles.picking].filter(Boolean).join(' ')}>
      <div ref={containerRef} className={styles.map} />
      {createPortal(
        <MapJumpButtons
          hasDestination={destination !== null}
          isLocating={isLocating}
          onJumpToSelf={() => void jumpToSelf()}
          onJumpToDestination={() => destination && jumpTo(destination)}
        />,
        jumpContainer,
      )}
      {locateError && <p className={jumpStyles.message} role="alert">{locateError}</p>}
      {isPickingOnMap && <p className={styles.hint}>地図をドラッグして移動、タップして目的地を選択</p>}
      {!destination && !isPickingOnMap && (
        <div className={mapStyles['map-empty']} role="status">
          <span className={mapStyles['map-empty__mark']} aria-hidden="true">+</span>
          <p className={mapStyles['map-empty__eyebrow']}>MAP NOT READY</p>
          <h2>目的地を待っています</h2>
          <p>目的地を設定すると、ここに集合場所の地図が表示されます。</p>
        </div>
      )}
    </div>
  )
}
