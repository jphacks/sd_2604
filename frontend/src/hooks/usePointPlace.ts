import { useCallback, useRef, useState } from 'react'
import type { Destination } from '../types/index'
import { lookUpPlaceAt, type PointPlace } from '../utils/geocoding'

const FAILED_MESSAGE = 'この地点の名前を調べられませんでした。場所の欄に名前を入力してください。'

/** 地図で選んだ地点の名前の候補と住所を調べる。続けて調べたときは、最後の結果だけを使う */
export function usePointPlace() {
  const [place, setPlace] = useState<PointPlace | null>(null)
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [lookUpError, setLookUpError] = useState<string | null>(null)
  const latestRequestId = useRef(0)

  const lookUp = useCallback(async (point: Destination): Promise<PointPlace | null> => {
    const requestId = latestRequestId.current + 1
    latestRequestId.current = requestId
    setIsLookingUp(true)
    setLookUpError(null)
    setPlace(null)

    try {
      const result = await lookUpPlaceAt(point)
      if (latestRequestId.current !== requestId) return null
      setPlace(result)
      return result
    } catch {
      if (latestRequestId.current !== requestId) return null
      setLookUpError(FAILED_MESSAGE)
      return null
    } finally {
      if (latestRequestId.current === requestId) setIsLookingUp(false)
    }
  }, [])

  /** 結果を消す。調べている途中の結果も捨てる */
  const clear = useCallback(() => {
    latestRequestId.current += 1
    setPlace(null)
    setIsLookingUp(false)
    setLookUpError(null)
  }, [])

  return { place, isLookingUp, lookUpError, lookUp, clear }
}
