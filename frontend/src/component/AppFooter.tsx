import styles from './AppFooter.module.css'

const DEFAULT_CONTACT_URL = 'https://github.com/jphacks/sd_2604/issues'

function resolveContactHref(): { href: string; label: string; isExternal: boolean } {
  const email = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim()
  if (email) {
    return {
      href: `mailto:${email}`,
      label: email,
      isExternal: false,
    }
  }

  const url = (import.meta.env.VITE_CONTACT_URL as string | undefined)?.trim() || DEFAULT_CONTACT_URL
  return {
    href: url,
    label: '運営連絡窓口（GitHub Issues）',
    isExternal: true,
  }
}

interface AppFooterProps {
  compact?: boolean
}

export default function AppFooter({ compact = false }: AppFooterProps) {
  const contact = resolveContactHref()

  return (
    <footer className={compact ? `${styles.footer} ${styles.compact}` : styles.footer}>
      <p className={styles.text}>
        不具合・権利侵害・データ削除要請のご連絡：
        <a
          className={styles.link}
          href={contact.href}
          target={contact.isExternal ? '_blank' : undefined}
          rel={contact.isExternal ? 'noopener noreferrer' : undefined}
        >
          {contact.label}
        </a>
      </p>
    </footer>
  )
}
