import { LINKS } from '../landing/content/links'
import type { SiteMessages } from './messages'

export type FooterLink = { label: string; href: string }
export type FooterColumn = { title: string; links: FooterLink[] }

const SECURITY_POLICY = 'https://github.com/open-pencil/open-pencil/security/policy'
const DISCORD = 'https://discord.gg/4wXc9fuZfm'

/** Donations to the project. */
export const DONATE_URL = 'https://ko-fi.com/dannote'

/**
 * The footer's link columns for a docs locale. Pages that have a translation link inside the
 * locale.
 */
export function footerColumns(messages: SiteMessages, localeIndex: string): FooterColumn[] {
  const translated = (path: string) => (localeIndex === 'root' ? path : `/${localeIndex}${path}`)
  return [
    {
      title: messages.product,
      links: [{ label: messages.download, href: translated(LINKS.downloadPage) }]
    },
    {
      title: messages.resources,
      links: [
        // Getting Started is English only until it is translated.
        { label: messages.docs, href: LINKS.docs },
        { label: messages.sdk, href: translated('/developers/sdk/') },
        { label: 'GitHub', href: LINKS.github },
        { label: 'Discord', href: DISCORD },
        { label: messages.donate, href: DONATE_URL }
      ]
    },
    {
      title: messages.legal,
      links: [
        { label: messages.privacy, href: translated(LINKS.privacy) },
        { label: messages.security, href: SECURITY_POLICY }
      ]
    }
  ]
}
