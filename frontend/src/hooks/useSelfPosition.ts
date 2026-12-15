import { useCallback, useEffect, useRef, useState } from 'react'
import type { Destination } from '../types/index'

const DENIED_MESSAGE = '位置情報の利用が許可されていません。ブラウザの設定で許可してください。'
const FAILED_MESSAGE = '現在地を取得できませんでした。'
const MESSAGE_DURATION_MS = 4000

/**
 * 地図の「現在地へ移動」ボタンのための、この端末の現在地。
 * ボタンを押したときに初めて位置情報を使い、それからは地図の青い点を動かすために追い続ける。
 * ここで取った位置は画面に出すだけで、どこにも送らない（共有はルームの位置共有が行う）。
 */
export function useSelfPosition() {
  const [position, setPosition] = useState<Destination | null>(null)
  const [isLocating, setIsLocating] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const watchId = useRef<number | null>(null)
  const messageTimer = useRef<number | null>(null)

  useEffect(() => () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
    if (messageTimer.current !== null) window.clearTimeout(messageTimer.current)
  }, [])

  const showError = useCallback((message: string) => {
    setErrorMessage(message)
    if (messageTimer.current !== null) window.clearTimeout(messageTimer.current)
    messageTimer.current = window.setTimeout(() => setErrorMessage(null), MESSAGE_DURATION_MS)
  }, [])

  /** 今の位置を取る。取れなければ null（理由は errorMessage に出す） */
  const locate = useCallback((): Promise<Destination | null> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      showError(FAILED_MESSAGE)
      return Promise.resolve(null)
    }

    setIsLocating(true)
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (current) => {
          const next = { lat: current.coords.latitude, lng: current.coords.longitude }
          setPosition(next)
          setIsLocating(false)
          setErrorMessage(null)
          if (watchId.current === null) {
            watchId.current = navigator.geolocation.watchPosition(
              (watched) => setPosition({ lat: watched.coords.latitude, lng: watched.coords.longitude }),
              () => undefined,
              { enableHighAccuracy: true, maximumAge: 10_000 },
            )
          }
          resolve(next)
        },
        (error) => {
          setIsLocating(false)
          showError(error.code === error.PERMISSION_DENIED ? DENIED_MESSAGE : FAILED_MESSAGE)
          resolve(null)
        },
        { enableHighAccuracy: true, maximumAge: 30_000, timeout: 10_000 },
      )
    })
  }, [showError])

  return { position, isLocating, errorMessage, locate }
}
