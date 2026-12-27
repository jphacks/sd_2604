import { useEffect } from 'react'
import styles from './LegalDialog.module.css'

export type LegalTab = 'terms' | 'privacy'

interface LegalDialogProps {
  activeTab: LegalTab | null
  onChangeTab: (tab: LegalTab) => void
  onClose: () => void
}

const DEFAULT_CONTACT_URL = 'https://github.com/jphacks/sd_2604/issues'

function resolveContact(): { href: string; label: string; isExternal: boolean } {
  const email = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim()
  if (email) {
    return { href: `mailto:${email}`, label: email, isExternal: false }
  }
  const url = (import.meta.env.VITE_CONTACT_URL as string | undefined)?.trim() || DEFAULT_CONTACT_URL
  return { href: url, label: '運営連絡窓口（GitHub Issues）', isExternal: true }
}

export default function LegalDialog({ activeTab, onChangeTab, onClose }: LegalDialogProps) {
  useEffect(() => {
    if (!activeTab) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTab, onClose])

  if (!activeTab) return null

  const contact = resolveContact()

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 id="legal-dialog-title" className={styles.title}>
            {activeTab === 'terms' ? '利用規約' : 'プライバシーポリシー'}
          </h2>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            aria-label="閉じる"
          >
            ×
          </button>
        </div>

        <div className={styles.tabs} role="tablist" aria-label="規約とポリシー">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'terms'}
            className={activeTab === 'terms' ? `${styles.tab} ${styles.tabActive}` : styles.tab}
            onClick={() => onChangeTab('terms')}
          >
            利用規約
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'privacy'}
            className={activeTab === 'privacy' ? `${styles.tab} ${styles.tabActive}` : styles.tab}
            onClick={() => onChangeTab('privacy')}
          >
            プライバシーポリシー
          </button>
        </div>

        <div className={styles.body}>
          {activeTab === 'terms' ? (
            <>
              <section className={styles.section}>
                <h3>1. サービスの概要</h3>
                <p>
                  「もうつく（Motsuku）」は、待ち合わせの参加者が URL を共有して現在地や到着予定時刻をリアルタイムに確認できる Web アプリケーションです。
                </p>
              </section>
              <section className={styles.section}>
                <h3>2. 利用上の注意・禁止事項</h3>
                <ul>
                  <li>本人の同意なく第三者の位置情報を取得・共有する行為を禁止します。</li>
                  <li>歩行中や運転中のスマートフォン操作（歩きスマホ・ながら運転）は危険ですのでお控えください。</li>
                  <li>サービスへの過度な負荷をかける自動アクセスや不正な操作を禁止します。</li>
                  <li>ルーム URL を知っている人は参加・閲覧できるため、共有範囲の管理は利用者の責任で行ってください。</li>
                </ul>
              </section>
              <section className={styles.section}>
                <h3>3. 免責事項</h3>
                <p>
                  GPS の測位誤差や通信状況により、位置表示や到着予定時刻は実際の状況と異なる場合があります。本サービスの利用または利用不能により生じた損害について、運営は故意または重過失がある場合を除き責任を負いません。
                </p>
              </section>
              <section className={styles.section}>
                <h3>4. 出典・権利表記</h3>
                <ul>
                  <li>地図データ：OpenFreeMap / © OpenStreetMap contributors</li>
                  <li>場所検索：Photon (Komoot / OpenStreetMap) および 国土地理院（出典：国土地理院）</li>
                </ul>
              </section>
            </>
          ) : (
            <>
              <section className={styles.section}>
                <h3>1. 取得・送信する情報</h3>
                <ul>
                  <li>
                    <strong>位置情報（GPS 座標・移動速度・到着予想時刻）</strong>：集合地点から 500m 以上離れておりジャミングが ON の場合は、約 700m グリッドの中心座標へ丸めた緯度・経度および 45 度刻みの方角を送信します。500m 以内に入った場合またはジャミング OFF 時は現在地座標を送信します。
                  </li>
                  <li><strong>表示名</strong>：ルーム作成・参加時に利用者が入力した名前。</li>
                  <li><strong>端末識別子</strong>：ブラウザの localStorage に保存される識別子（ルーム内の参加者識別にのみ利用）。</li>
                </ul>
              </section>
              <section className={styles.section}>
                <h3>2. 利用目的と保存期間</h3>
                <p>
                  取得した情報は、同一ルーム内の参加者へ待ち合わせ状況を表示する目的のみに利用します。ルームデータは Cloudflare KV 上に一時保存され、集合時刻（未設定時は作成時刻）から最大 24 時間で自動削除されます。また、全員の退室またはオーナーによる削除操作で即座に消去されます。
                </p>
              </section>
              <section className={styles.section}>
                <h3>3. 外部送信先と利用目的（外部送信規律）</h3>
                <ul>
                  <li><strong>Cloudflare（Pages / Workers / KV）</strong>：アプリの配信およびルーム状態・位置情報の一時保存・中継のため。</li>
                  <li><strong>OpenFreeMap / OpenStreetMap</strong>：地図タイルの取得・表示のため。</li>
                  <li><strong>Photon（photon.komoot.io / OpenStreetMap）</strong>：場所名検索のため（入力クエリおよび近傍優先付け用の約 1km 精度座標を送信）。</li>
                  <li><strong>国土地理院（msearch.gsi.go.jp）</strong>：日本国内の住所・地名検索のため（入力クエリを送信）。</li>
                  <li><strong>Google Fonts</strong>：Web フォント読み込みのため。</li>
                </ul>
              </section>
            </>
          )}

          <section className={styles.section}>
            <h3>運営連絡先</h3>
            <p>
              不具合報告・権利侵害・データ削除要請などのご連絡：{' '}
              <a
                className={styles.link}
                href={contact.href}
                target={contact.isExternal ? '_blank' : undefined}
                rel={contact.isExternal ? 'noopener noreferrer' : undefined}
              >
                {contact.label}
              </a>
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}
