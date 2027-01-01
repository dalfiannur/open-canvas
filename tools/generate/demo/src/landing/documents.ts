/**
 * The documents the docs landing's stages open, by the file each is served as under `/landing/`.
 * `generate.ts` writes them there before the site is built.
 */
export const LANDING_DOCUMENTS = {
  tour: 'tour.fig',
  board: 'board.jam',
  deck: 'deck.deck'
} as const

export type LandingDocument = keyof typeof LANDING_DOCUMENTS
