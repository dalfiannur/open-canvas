import type { docsLocales } from '#docs/locales/docs.ts'

/** What the site header and footer say, in each docs locale. */
export interface SiteMessages {
  tagline: string
  product: string
  download: string
  resources: string
  docs: string
  sdk: string
  legal: string
  privacy: string
  security: string
  /** `{year}` is replaced. */
  copyright: string
  license: string
  /** The header's theme button, named for what it switches to. */
  lightTheme: string
  darkTheme: string
  /** The header's GitHub button; `{stars}` is replaced. */
  githubStars: string
  /** The sidebar's choice of the keyboard whose shortcuts pages show. */
  shortcuts: string
  automatic: string
  /** The banner above the header that asks for donations, its link, and its close button. */
  supportBanner: string
  supportLink: string
  dismiss: string
  /** The footer's link to the donation page. */
  donate: string
}

const en: SiteMessages = {
  tagline: 'The open-source design editor. Open your Figma files, own your work.',
  product: 'Product',
  download: 'Download',
  resources: 'Resources',
  docs: 'Docs',
  sdk: 'SDK',
  legal: 'Legal',
  privacy: 'Privacy policy',
  security: 'Security',
  copyright: '© {year} Open Canvas',
  license: 'Released under the MIT License.',
  lightTheme: 'Switch to light theme',
  darkTheme: 'Switch to dark theme',
  githubStars: 'Open Canvas on GitHub, {stars} stars',
  shortcuts: 'Shortcuts',
  automatic: 'Automatic',
  supportBanner: 'Open Canvas is independent and funded by its users.',
  supportLink: 'Help keep development going',
  dismiss: 'Dismiss',
  donate: 'Donate'
}

const de: SiteMessages = {
  tagline: 'Der Open-Source-Design-Editor. Öffne deine Figma-Dateien, behalte deine Arbeit.',
  product: 'Produkt',
  download: 'Herunterladen',
  resources: 'Ressourcen',
  docs: 'Dokumentation',
  sdk: 'SDK',
  legal: 'Rechtliches',
  privacy: 'Datenschutzerklärung',
  security: 'Sicherheit',
  copyright: '© {year} Open Canvas',
  license: 'Veröffentlicht unter der MIT-Lizenz.',
  lightTheme: 'Zum hellen Design wechseln',
  darkTheme: 'Zum dunklen Design wechseln',
  githubStars: 'Open Canvas auf GitHub, {stars} Sterne',
  shortcuts: 'Tastenkürzel',
  automatic: 'Automatisch',
  supportBanner: 'Open Canvas ist unabhängig und lebt von Spenden.',
  supportLink: 'Jetzt unterstützen',
  dismiss: 'Schließen',
  donate: 'Spenden'
}

const es: SiteMessages = {
  tagline: 'El editor de diseño de código abierto. Abre tus archivos de Figma, tu trabajo es tuyo.',
  product: 'Producto',
  download: 'Descargar',
  resources: 'Recursos',
  docs: 'Documentación',
  sdk: 'SDK',
  legal: 'Legal',
  privacy: 'Política de privacidad',
  security: 'Seguridad',
  copyright: '© {year} Open Canvas',
  license: 'Publicado bajo la licencia MIT.',
  lightTheme: 'Cambiar al tema claro',
  darkTheme: 'Cambiar al tema oscuro',
  githubStars: 'Open Canvas en GitHub, {stars} estrellas',
  shortcuts: 'Atajos',
  automatic: 'Automático',
  supportBanner: 'Open Canvas es independiente y vive de donaciones.',
  supportLink: 'Apoya el proyecto',
  dismiss: 'Cerrar',
  donate: 'Donar'
}

const fr: SiteMessages = {
  tagline: 'L’éditeur de design open source. Ouvrez vos fichiers Figma, gardez votre travail.',
  product: 'Produit',
  download: 'Télécharger',
  resources: 'Ressources',
  docs: 'Documentation',
  sdk: 'SDK',
  legal: 'Mentions légales',
  privacy: 'Politique de confidentialité',
  security: 'Sécurité',
  copyright: '© {year} Open Canvas',
  license: 'Publié sous licence MIT.',
  lightTheme: 'Passer au thème clair',
  darkTheme: 'Passer au thème sombre',
  githubStars: 'Open Canvas sur GitHub, {stars} étoiles',
  shortcuts: 'Raccourcis',
  automatic: 'Automatique',
  supportBanner: 'Open Canvas est indépendant et vit de vos dons.',
  supportLink: 'Soutenir le projet',
  dismiss: 'Fermer',
  donate: 'Faire un don'
}

const it: SiteMessages = {
  tagline: 'L’editor di design open source. Apri i tuoi file Figma, il tuo lavoro resta tuo.',
  product: 'Prodotto',
  download: 'Scarica',
  resources: 'Risorse',
  docs: 'Documentazione',
  sdk: 'SDK',
  legal: 'Note legali',
  privacy: 'Informativa sulla privacy',
  security: 'Sicurezza',
  copyright: '© {year} Open Canvas',
  license: 'Rilasciato con licenza MIT.',
  lightTheme: 'Passa al tema chiaro',
  darkTheme: 'Passa al tema scuro',
  githubStars: 'Open Canvas su GitHub, {stars} stelle',
  shortcuts: 'Scorciatoie',
  automatic: 'Automatico',
  supportBanner: 'Open Canvas è indipendente e vive di donazioni.',
  supportLink: 'Sostieni il progetto',
  dismiss: 'Chiudi',
  donate: 'Dona'
}

const pl: SiteMessages = {
  tagline: 'Edytor projektów open source. Otwieraj pliki Figmy, Twoja praca należy do Ciebie.',
  product: 'Produkt',
  download: 'Pobierz',
  resources: 'Zasoby',
  docs: 'Dokumentacja',
  sdk: 'SDK',
  legal: 'Informacje prawne',
  privacy: 'Polityka prywatności',
  security: 'Bezpieczeństwo',
  copyright: '© {year} Open Canvas',
  license: 'Udostępniono na licencji MIT.',
  lightTheme: 'Przełącz na jasny motyw',
  darkTheme: 'Przełącz na ciemny motyw',
  githubStars: 'Open Canvas na GitHubie, gwiazdki: {stars}',
  shortcuts: 'Skróty',
  automatic: 'Automatycznie',
  supportBanner: 'Open Canvas jest niezależny i utrzymuje się z darowizn.',
  supportLink: 'Wesprzyj projekt',
  dismiss: 'Zamknij',
  donate: 'Wesprzyj'
}

const ru: SiteMessages = {
  tagline: 'Редактор дизайна с открытым кодом. Открывайте файлы Figma, ваша работа остаётся вашей.',
  product: 'Продукт',
  download: 'Скачать',
  resources: 'Ресурсы',
  docs: 'Документация',
  sdk: 'SDK',
  legal: 'Правовая информация',
  privacy: 'Политика конфиденциальности',
  security: 'Безопасность',
  copyright: '© {year} Open Canvas',
  license: 'Распространяется по лицензии MIT.',
  lightTheme: 'Включить светлую тему',
  darkTheme: 'Включить тёмную тему',
  githubStars: 'Open Canvas на GitHub, звёзд: {stars}',
  shortcuts: 'Сочетания клавиш',
  automatic: 'Автоматически',
  supportBanner: 'Open Canvas независим и существует на пожертвования.',
  supportLink: 'Поддержать проект',
  dismiss: 'Закрыть',
  donate: 'Поддержать'
}

/** Keyed by the docs locale index, as `useData().localeIndex` gives it; `root` is English. */
export const SITE_MESSAGES: Record<keyof typeof docsLocales, SiteMessages> = {
  root: en,
  de,
  es,
  fr,
  it,
  pl,
  ru
}
