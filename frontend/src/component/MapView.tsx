import { lazy, Suspense, useState } from 'react'
import { supportsWebGL2 } from '../utils/webgl'
import DestinationMap, { type DestinationMapProps } from './DestinationMap'

// WebGL2 が使えない端末でだけ読み込む（Leaflet と地理院タイルの簡易の地図）
const FallbackMap = lazy(() => import('./FallbackMap'))

/**
 * 集合場所の地図。WebGL2 が使えない端末や、地図を作れなかったときは、簡易の地図に切り替える（#66）。
 */
export default function MapView(props: Omit<DestinationMapProps, 'onMapError'>) {
  const [useFallback, setUseFallback] = useState(() => !supportsWebGL2())

  if (useFallback) {
    return (
      <Suspense fallback={null}>
        <FallbackMap {...props} />
      </Suspense>
    )
  }
  return <DestinationMap {...props} onMapError={() => setUseFallback(true)} />
}
