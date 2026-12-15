import type { PlaceCandidate } from '../utils/geocoding'
import styles from './PlaceCandidateList.module.css'

interface PlaceCandidateListProps {
  candidates: PlaceCandidate[]
  selectedId: string | null
  /** large: 部屋作成ページ用 / compact: 地図上の設定パネル用 */
  variant?: 'large' | 'compact'
  hint?: string | null
  /** 読み上げ用のリストの名前 */
  label?: string
  onSelect: (candidate: PlaceCandidate) => void
}

export default function PlaceCandidateList({
  candidates,
  selectedId,
  variant = 'compact',
  hint,
  label = '目的地の候補',
  onSelect,
}: PlaceCandidateListProps) {
  if (candidates.length === 0) return null

  return (
    <div className={[styles.root, variant === 'large' ? styles.large : styles.compact].join(' ')}>
      {hint && <p className={styles.hint}>{hint}</p>}
      <ul className={styles.list} aria-label={label}>
        {candidates.map((candidate) => {
          const isSelected = candidate.id === selectedId
          return (
            <li key={candidate.id}>
              <button
                type="button"
                className={[styles.option, isSelected && styles.isSelected].filter(Boolean).join(' ')}
                aria-pressed={isSelected}
                onClick={() => onSelect(candidate)}
              >
                <span className={styles.check} aria-hidden="true">{isSelected ? '✓' : ''}</span>
                <span className={styles.text}>
                  <span className={styles.name}>{candidate.name}</span>
                  {candidate.address && candidate.address !== candidate.name && (
                    <span className={styles.address}>{candidate.address}</span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
