import { useEffect, useState } from 'react'
import type { Destination } from '../types/index'

/**
 * 位置情報の利用がすでに許可されている場合だけ現在地を返す。
 * 許可ダイアログは出さない (検索結果を近い順に並べる目的でしか使わないため)。
 */
export function useGrantedPosition(): Destination | null {
  const [position, setPosition] = useState<Destination | null>(null)

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation || !navigator.permissions?.query) return

    let cancelled = false
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (cancelled || status.state !== 'granted') return
        navigator.geolocation.getCurrentPosition(
          (current) => {
            if (!cancelled) setPosition({ lat: current.coords.latitude, lng: current.coords.longitude })
          },
          () => undefined,
          { enableHighAccuracy: false, maximumAge: 10 * 60 * 1000, timeout: 5000 },
        )
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [])

  return position
}
