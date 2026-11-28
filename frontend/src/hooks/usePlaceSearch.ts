import { useCallback, useRef, useState } from 'react'
import type { Destination } from '../types/index'
import { searchPlaces } from '../utils/geocoding'
import type { PlaceCandidate } from '../utils/geocoding'

const NOT_FOUND_MESSAGE = '該当する場所が見つかりませんでした。別の表記でお試しください。'
const FAILED_MESSAGE = '場所の検索に失敗しました。通信状況を確認してください。'

/** 目的地の候補検索と、ユーザーが選んだ候補を管理する */
export function usePlaceSearch() {
  const [candidates, setCandidates] = useState<PlaceCandidate[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  // 連続で検索したとき、古いリクエストの結果で上書きしないための番号
  const latestRequestId = useRef(0)

  const search = useCallback(async (query: string, near?: Destination | null): Promise<PlaceCandidate[]> => {
    const requestId = latestRequestId.current + 1
    latestRequestId.current = requestId
    setIsSearching(true)
    setSearchError(null)
    setSelectedId(null)

    try {
      const results = await searchPlaces(query, { near })
      if (latestRequestId.current !== requestId) return []
      setCandidates(results)
      if (results.length === 0) setSearchError(NOT_FOUND_MESSAGE)
      return results
    } catch {
      if (latestRequestId.current !== requestId) return []
      setCandidates([])
      setSearchError(FAILED_MESSAGE)
      return []
    } finally {
      if (latestRequestId.current === requestId) setIsSearching(false)
    }
  }, [])

  const select = useCallback((candidate: PlaceCandidate | null) => {
    setSelectedId(candidate?.id ?? null)
  }, [])

  /** 候補を消す。進行中の検索結果も捨てる */
  const reset = useCallback(() => {
    latestRequestId.current += 1
    setCandidates((current) => (current.length > 0 ? [] : current))
    setSelectedId(null)
    setSearchError(null)
    setIsSearching(false)
  }, [])

  const selected = candidates.find((candidate) => candidate.id === selectedId) ?? null

  return { candidates, selected, isSearching, searchError, search, select, reset }
}
