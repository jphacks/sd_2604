import { useState } from 'react'
import LegalDialog, { type LegalTab } from './LegalDialog'
import styles from './LegalLinks.module.css'

interface LegalLinksProps {
  compact?: boolean
}

export default function LegalLinks({ compact = false }: LegalLinksProps) {
  const [activeTab, setActiveTab] = useState<LegalTab | null>(null)

  return (
    <>
      <footer className={compact ? `${styles.footer} ${styles.compact}` : styles.footer}>
        <div className={styles.links}>
          <button type="button" className={styles.linkButton} onClick={() => setActiveTab('terms')}>
            利用規約
          </button>
          <span className={styles.separator} aria-hidden="true">・</span>
          <button type="button" className={styles.linkButton} onClick={() => setActiveTab('privacy')}>
            プライバシーポリシー
          </button>
        </div>
        <p className={styles.attribution}>
          地図：OpenFreeMap / © OpenStreetMap contributors・検索：Photon / 出典：国土地理院
        </p>
      </footer>

      <LegalDialog
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onClose={() => setActiveTab(null)}
      />
    </>
  )
}
