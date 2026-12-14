import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { usePlaceSearch } from '../hooks/usePlaceSearch'
import type { Destination, DestinationInput } from '../types/index'
import type { PlaceCandidate } from '../utils/geocoding'
import styles from './DestinationSettings.module.css'
import PlaceCandidateList from './PlaceCandidateList'

interface DestinationSettingsProps {
  destination: Destination | null
  destinationName?: string | null
  destinationAddress?: string | null
  isSaving: boolean
  saveError: string | null
  isPickingOnMap: boolean
  mapPickedPoint: Destination | null
  mapPickVersion: number
  isLocked?: boolean
  onPickingChange: (isPicking: boolean) => void
  onPreviewChange: (destination: Destination | null) => void
  onSave: (destination: DestinationInput) => Promise<boolean>
  /** パネルを出す場所。地図に重ならないよう、地図の横（スマホでは地図の下）に置く */
  panelHost: HTMLElement | null
}

function parseCoordinates(latitude: string, longitude: string): Destination | null {
  if (!latitude.trim() || !longitude.trim()) return null

  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null

  return { lat, lng }
}

export default function DestinationSettings({
  destination,
  destinationName,
  destinationAddress,
  isSaving,
  saveError,
  isPickingOnMap,
  mapPickedPoint,
  mapPickVersion,
  isLocked = false,
  onPickingChange,
  onPreviewChange,
  onSave,
  panelHost,
}: DestinationSettingsProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [landmarkName, setLandmarkName] = useState('')
  const [addressText, setAddressText] = useState('')
  // 今の座標がどの場所名に対応しているか。地図や数値で座標を決めたときは null (場所名はただのラベル)
  const [nameForCoordinates, setNameForCoordinates] = useState<string | null>(null)
  // 場所名だけ変えて保存しようとした後か。もう一度保存を押すと位置はそのままで保存する
  const [keepCoordinatesOnSave, setKeepCoordinatesOnSave] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const { candidates, selected, isSearching, searchError, search, select, reset } = usePlaceSearch()
  const lastHandledPickVersion = useRef(0)
  const panelRef = useRef<HTMLFormElement>(null)
  const panelId = useId()

  // パネルはボタンから離れた場所に出るので、開いたら見える所まで送り、キーボードでもそのまま操作を続けられるようにする
  useEffect(() => {
    if (!isOpen) return
    panelRef.current?.focus({ preventScroll: true })
    panelRef.current?.scrollIntoView({ block: 'nearest' })
  }, [isOpen])

  useEffect(() => {
    if (!isOpen || mapPickVersion <= lastHandledPickVersion.current || !mapPickedPoint) return

    lastHandledPickVersion.current = mapPickVersion
    setLatitude(mapPickedPoint.lat.toFixed(6))
    setLongitude(mapPickedPoint.lng.toFixed(6))
    setNameForCoordinates(null)
    setKeepCoordinatesOnSave(false)
    select(null)
  }, [isOpen, mapPickVersion, mapPickedPoint, select])

  const candidate = parseCoordinates(latitude, longitude)

  const searchPlace = async (): Promise<void> => {
    setFormError(null)
    if (!landmarkName.trim()) {
      setFormError('場所名を入力してください。')
      return
    }
    await search(landmarkName, destination)
  }

  const selectCandidate = (place: PlaceCandidate) => {
    select(place)
    setLandmarkName(place.name)
    setAddressText(place.address)
    setLatitude(place.lat.toFixed(6))
    setLongitude(place.lng.toFixed(6))
    setNameForCoordinates(place.name)
    setKeepCoordinatesOnSave(false)
    setFormError(null)
    onPreviewChange({ lat: place.lat, lng: place.lng })
  }

  const openSettings = () => {
    setLatitude(destination?.lat.toString() ?? '')
    setLongitude(destination?.lng.toString() ?? '')
    setLandmarkName(destinationName ?? '')
    setAddressText(destinationAddress ?? '')
    setNameForCoordinates(destinationName?.trim() ?? '')
    setKeepCoordinatesOnSave(false)
    setFormError(null)
    reset()
    onPreviewChange(destination)
    setIsOpen(true)
  }

  const closeSettings = () => {
    setIsOpen(false)
    reset()
    onPickingChange(false)
    onPreviewChange(null)
  }

  const updateLandmarkName = (value: string) => {
    setLandmarkName(value)
    setKeepCoordinatesOnSave(false)
    // 場所名は検索語を兼ねるので、書き換えたら前の検索結果は使わない
    reset()
  }

  const updateLatitude = (value: string) => {
    setLatitude(value)
    setNameForCoordinates(null)
    select(null)
    onPreviewChange(parseCoordinates(value, longitude))
  }

  const updateLongitude = (value: string) => {
    setLongitude(value)
    setNameForCoordinates(null)
    select(null)
    onPreviewChange(parseCoordinates(latitude, value))
  }

  const saveDestination = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving || isSearching) return

    const trimmedName = landmarkName.trim()
    const isNameChanged = nameForCoordinates !== null && trimmedName !== nameForCoordinates
    if (!candidate || (isNameChanged && !keepCoordinatesOnSave)) {
      // 座標が未設定、または場所名だけ書き換えられた: 新しい場所名で検索して候補を選んでもらう
      if (!trimmedName) {
        setFormError('場所名を入力するか、地図上で場所を選んでください。')
        return
      }
      setFormError(null)
      if (candidates.length === 0) await search(trimmedName, destination)
      if (candidate) setKeepCoordinatesOnSave(true)
      return
    }

    const saved = await onSave({
      lat: candidate.lat,
      lng: candidate.lng,
      name: trimmedName || destinationName || null,
      address: addressText.trim() || destinationAddress || null,
    })
    if (!saved) return

    setIsOpen(false)
    reset()
    onPickingChange(false)
    onPreviewChange(null)
  }

  return (
    <div className={styles['destination-settings']}>
      <button
        className={[
          styles['destination-settings__map-btn'],
          isOpen && styles['is-open']
        ].filter(Boolean).join(' ')}
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        aria-label={isLocked ? 'オーナーのみ目的地を変更できます' : '目的地を再設定'}
        title={isLocked ? 'オーナーのみ目的地を変更できます' : '目的地を再設定'}
        disabled={isSaving || isLocked}
        onClick={isOpen ? closeSettings : openSettings}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" />
          <circle cx="12" cy="11" r="2.5" />
        </svg>
      </button>

      {isOpen && panelHost && createPortal(
        <form
          ref={panelRef}
          id={panelId}
          className={styles['destination-settings__panel']}
          tabIndex={-1}
          aria-labelledby={`${panelId}-title`}
          onSubmit={saveDestination}
        >
          <div className={styles['destination-settings__heading']}>
            <div>
              <p className={styles['destination-settings__eyebrow']}>DESTINATION</p>
              <h2 id={`${panelId}-title`}>目的地を再設定</h2>
            </div>
            <button className={styles['destination-settings__close']} type="button" aria-label="閉じる" onClick={closeSettings}>
              ×
            </button>
          </div>

          <label className={styles['destination-settings__field']}>
            場所名
            <div className={styles['destination-settings__search-row']}>
              <input
                type="text"
                value={landmarkName}
                onChange={(event) => updateLandmarkName(event.target.value)}
                placeholder="仙台駅"
                maxLength={60}
              />
              <button
                type="button"
                className={styles['destination-settings__geocode-btn']}
                onClick={() => void searchPlace()}
                disabled={isSearching || !landmarkName.trim()}
              >
                {isSearching ? '検索中...' : '検索'}
              </button>
            </div>
          </label>

          <PlaceCandidateList
            candidates={candidates}
            selectedId={selected?.id ?? null}
            hint={
              selected
                ? null
                : keepCoordinatesOnSave
                  ? '候補を選ぶと目的地がその場所に移動します。名前だけ変える場合は「位置はそのままで保存」を押してください。'
                  : '候補から目的地を選んでください。'
            }
            onSelect={selectCandidate}
          />

          <label className={styles['destination-settings__field']}>
            住所・詳細
            <input
              type="text"
              value={addressText}
              onChange={(event) => setAddressText(event.target.value)}
              placeholder="宮城県仙台市青葉区..."
              maxLength={120}
            />
          </label>

          <button
            className={[
              styles['destination-settings__pick'],
              isPickingOnMap && styles['is-active']
            ].filter(Boolean).join(' ')}
            type="button"
            onClick={() => onPickingChange(!isPickingOnMap)}
          >
            {isPickingOnMap ? '地図上の場所をタップしてください' : '地図上で場所を選ぶ'}
          </button>

          <div className={styles['destination-settings__coordinates']}>
            <label>
              緯度
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="-90"
                max="90"
                value={latitude}
                onChange={(event) => updateLatitude(event.target.value)}
                placeholder="38.2606"
              />
            </label>
            <label>
              経度
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="-180"
                max="180"
                value={longitude}
                onChange={(event) => updateLongitude(event.target.value)}
                placeholder="140.8824"
              />
            </label>
          </div>

          {formError && <p className={styles['destination-settings__error']} role="alert">{formError}</p>}
          {searchError && <p className={styles['destination-settings__error']} role="alert">{searchError}</p>}
          {saveError && <p className={styles['destination-settings__error']} role="alert">{saveError}</p>}

          <button
            className={styles['destination-settings__save']}
            type="submit"
            disabled={(!candidate && !landmarkName.trim()) || isSaving || isSearching}
          >
            {isSaving ? '保存中...' : keepCoordinatesOnSave ? '位置はそのままで保存' : '目的地を保存'}
          </button>
        </form>,
        panelHost,
      )}
    </div>
  )
}