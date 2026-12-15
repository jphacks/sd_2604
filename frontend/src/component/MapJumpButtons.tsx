import styles from './MapJumpButtons.module.css'

interface MapJumpButtonsProps {
  hasDestination: boolean
  isLocating: boolean
  onJumpToSelf: () => void
  onJumpToDestination: () => void
}

/** 地図を現在地・目的地へ動かすボタン。地図の右下、ズームのボタンの上に置く */
export default function MapJumpButtons({ hasDestination, isLocating, onJumpToSelf, onJumpToDestination }: MapJumpButtonsProps) {
  return (
    <div className={styles.group}>
      <button
        type="button"
        className={[styles.button, isLocating && styles.isLocating].filter(Boolean).join(' ')}
        aria-label="現在地へ移動"
        title="現在地へ移動"
        aria-busy={isLocating}
        onClick={onJumpToSelf}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="6.5" />
          <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.button}
        aria-label="目的地へ移動"
        title="目的地へ移動"
        disabled={!hasDestination}
        onClick={onJumpToDestination}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 21V4" />
          <path d="M6 4.5h11l-2.5 4 2.5 4H6" fill="currentColor" fillOpacity="0.18" />
        </svg>
      </button>
    </div>
  )
}
