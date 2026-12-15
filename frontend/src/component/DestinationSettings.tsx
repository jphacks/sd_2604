import { useEffect, useRef, useState, type FormEvent } from 'react'
import { usePlaceSearch } from '../hooks/usePlaceSearch'
import { usePointPlace } from '../hooks/usePointPlace'
import type { Destination, DestinationInput } from '../types/index'
import type { PlaceCandidate, PointPlace } from '../utils/geocoding'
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
}

function parseCoordinates(latitude: string, longitude: string): Destination | null {
  if (!latitude.trim() || !longitude.trim()) return null

  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null

  return { lat, lng }
}

// 地点の名前も住所もわからなかったときの名前。空で送ると、サーバーは部屋を作ったときの場所名にしてしまう
const UNNAMED_POINT = '地図で選んだ地点'
// 緯度・経度を打っている途中では調べず、手が止まってから調べる
const TYPED_COORDINATES_DELAY_MS = 600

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
}: DestinationSettingsProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  // 場所の欄。名前・住所のどちらでも検索でき、候補を選ぶとその名前（住所で選んだときは住所）になる
  const [landmarkName, setLandmarkName] = useState('')
  // 目的地の住所。欄はなく、候補を選ぶとその住所になり、地図や数値で位置を決めると空になる（住所がわからないため）
  const [addressText, setAddressText] = useState('')
  // 今の座標がどの場所名に対応しているか。地図や数値で座標を決めたときは null (場所名はただのラベル)
  const [nameForCoordinates, setNameForCoordinates] = useState<string | null>(null)
  // 場所名だけ変えて保存しようとした後か。もう一度保存を押すと位置はそのままで保存する
  const [keepCoordinatesOnSave, setKeepCoordinatesOnSave] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const { candidates, selected, isSearching, searchError, search, select, reset } = usePlaceSearch()
  // 地図や数値で決めた地点の名前の候補と、選んだ候補の id
  const { place: pointPlace, isLookingUp, lookUpError, lookUp, clear: clearPointPlace } = usePointPlace()
  const [pointNameId, setPointNameId] = useState<string | null>(null)
  // 場所の欄を、この地点のために自分で書いたか。書いていれば、地点の名前を調べても書き換えない
  const nameTypedByUser = useRef(false)
  const typedCoordinatesTimer = useRef<number | null>(null)
  const lastHandledPickVersion = useRef(0)

  const applyPointName = (name: PlaceCandidate | null, place: PointPlace) => {
    setPointNameId(name?.id ?? null)
    setLandmarkName(name?.name ?? '')
    setAddressText(place.address)
  }

  /** 前の地点の名前と住所を消す。残すと、別の場所がその名前で保存される（#85） */
  const clearPreviousName = () => {
    setPointNameId(null)
    setAddressText('')
    if (!nameTypedByUser.current) setLandmarkName('')
  }

  /** 地図や数値で決めた地点の名前を調べ、いちばんそれらしい名前を場所の欄に入れる */
  const lookUpPointName = async (point: Destination) => {
    const place = await lookUp(point)
    if (!place) return
    if (nameTypedByUser.current) {
      setAddressText(place.address)
      return
    }
    applyPointName(place.suggested, place)
  }

  const cancelTypedCoordinatesLookUp = () => {
    if (typedCoordinatesTimer.current === null) return
    window.clearTimeout(typedCoordinatesTimer.current)
    typedCoordinatesTimer.current = null
  }

  useEffect(() => cancelTypedCoordinatesLookUp, [])

  useEffect(() => {
    if (!isOpen || mapPickVersion <= lastHandledPickVersion.current || !mapPickedPoint) return

    lastHandledPickVersion.current = mapPickVersion
    cancelTypedCoordinatesLookUp()
    setLatitude(mapPickedPoint.lat.toFixed(6))
    setLongitude(mapPickedPoint.lng.toFixed(6))
    setNameForCoordinates(null)
    setKeepCoordinatesOnSave(false)
    setFormError(null)
    reset()
    // 地図で選び直したら、新しい場所として名前も決め直す
    nameTypedByUser.current = false
    clearPreviousName()
    void lookUpPointName(mapPickedPoint)
    // lookUpPointName は描くたびに作り直すが、中で使うのは変わらないもの（state の setter と lookUp）だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mapPickVersion, mapPickedPoint, reset])

  const candidate = parseCoordinates(latitude, longitude)

  const searchPlace = async (): Promise<void> => {
    setFormError(null)
    if (!landmarkName.trim()) {
      setFormError('場所の名前か住所を入力してください。')
      return
    }
    await search(landmarkName, destination)
  }

  const selectCandidate = (place: PlaceCandidate) => {
    cancelTypedCoordinatesLookUp()
    clearPointPlace()
    setPointNameId(null)
    nameTypedByUser.current = false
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
    cancelTypedCoordinatesLookUp()
    clearPointPlace()
    setPointNameId(null)
    nameTypedByUser.current = false
    onPreviewChange(destination)
    setIsOpen(true)
  }

  const closeSettings = () => {
    setIsOpen(false)
    reset()
    cancelTypedCoordinatesLookUp()
    clearPointPlace()
    onPickingChange(false)
    onPreviewChange(null)
  }

  const updateLandmarkName = (value: string) => {
    setLandmarkName(value)
    // 地点の名前を調べている途中なら、調べ終わっても書き換えない
    nameTypedByUser.current = true
    setPointNameId(null)
    setKeepCoordinatesOnSave(false)
    // 場所名は検索語を兼ねるので、書き換えたら前の検索結果は使わない
    reset()
  }

  const updateCoordinates = (nextLatitude: string, nextLongitude: string) => {
    setLatitude(nextLatitude)
    setLongitude(nextLongitude)
    setNameForCoordinates(null)
    setKeepCoordinatesOnSave(false)
    select(null)
    reset()
    const point = parseCoordinates(nextLatitude, nextLongitude)
    onPreviewChange(point)

    cancelTypedCoordinatesLookUp()
    clearPointPlace()
    clearPreviousName()
    if (!point) return
    typedCoordinatesTimer.current = window.setTimeout(() => {
      typedCoordinatesTimer.current = null
      void lookUpPointName(point)
    }, TYPED_COORDINATES_DELAY_MS)
  }

  const updateLatitude = (value: string) => updateCoordinates(value, longitude)

  const updateLongitude = (value: string) => updateCoordinates(latitude, value)

  const selectPointName = (name: PlaceCandidate) => {
    if (!pointPlace) return
    nameTypedByUser.current = false
    applyPointName(name, pointPlace)
    setFormError(null)
  }

  const saveDestination = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving || isSearching || isLookingUp) return

    const trimmedName = landmarkName.trim()
    const isNameChanged = nameForCoordinates !== null && trimmedName !== nameForCoordinates
    if (!candidate || (isNameChanged && !keepCoordinatesOnSave)) {
      // 座標が未設定、または場所名だけ書き換えられた: 新しい場所名で検索して候補を選んでもらう
      if (!trimmedName) {
        setFormError('場所の名前か住所を入力するか、地図上で場所を選んでください。')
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
      // 名前が空なのは、地図や数値で決めて名前を消したときだけ。住所か、決まった名前にする
      name: trimmedName || addressText.trim() || UNNAMED_POINT,
      // 空のまま送ると、サーバーは住所を消す（null だと前の住所が残る）
      address: addressText.trim(),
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

      {isOpen && (
        <form className={styles['destination-settings__panel']} onSubmit={saveDestination}>
          <div className={styles['destination-settings__heading']}>
            <div>
              <p className={styles['destination-settings__eyebrow']}>DESTINATION</p>
              <h2>目的地を再設定</h2>
            </div>
            <button className={styles['destination-settings__close']} type="button" aria-label="閉じる" onClick={closeSettings}>
              ×
            </button>
          </div>

          <label className={styles['destination-settings__field']}>
            場所
            <div className={styles['destination-settings__search-row']}>
              <input
                type="text"
                value={landmarkName}
                onChange={(event) => updateLandmarkName(event.target.value)}
                placeholder="駅名・お店の名前・住所"
                maxLength={120}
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

          {candidates.length > 0 ? (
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
          ) : pointPlace && (
            <PlaceCandidateList
              candidates={pointPlace.candidates}
              selectedId={pointNameId}
              label="この地点の名前の候補"
              hint={pointPlace.candidates.length > 0
                ? 'この地点の名前を選ぶか、場所の欄に入力してください。ピンの位置は変わりません。'
                : null}
              onSelect={selectPointName}
            />
          )}
          {isLookingUp && <p className={styles['destination-settings__status']} role="status">この地点の名前を調べています…</p>}
          {pointPlace && pointPlace.candidates.length === 0 && (
            <p className={styles['destination-settings__status']} role="status">この地点の名前がわかりませんでした。場所の欄に名前を入力してください。</p>
          )}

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
          {lookUpError && <p className={styles['destination-settings__error']} role="alert">{lookUpError}</p>}
          {searchError && <p className={styles['destination-settings__error']} role="alert">{searchError}</p>}
          {saveError && <p className={styles['destination-settings__error']} role="alert">{saveError}</p>}

          <button
            className={styles['destination-settings__save']}
            type="submit"
            disabled={(!candidate && !landmarkName.trim()) || isSaving || isSearching || isLookingUp}
          >
            {isSaving ? '保存中...' : keepCoordinatesOnSave ? '位置はそのままで保存' : '目的地を保存'}
          </button>
        </form>
      )}
    </div>
  )
}