/**
 * Our own symbols on a 24 grid, stroke 2, round ends – never copied from an icon set. Fuller than
 * the app's glyphs (src/ui/Glyph.tsx): the README's pictures (scripts/readme-art.ts) and the start
 * page (src/pages/Overview.tsx), which tells the README's story, draw with them.
 */
export const SYMBOLS = {
  server:
    'M4 3h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM4 13h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2zM6 7h.01M6 17h.01',
  shield: 'M12 2.5l7.5 3v6c0 4.6-3.2 8.4-7.5 10-4.3-1.6-7.5-5.4-7.5-10v-6zM8.5 12l2.5 2.5 4.5-5',
  // Passkeys: a fingerprint – ridges around one core.
  fingerprint: 'M12 13.5V21M9 20.5V14a3 3 0 0 1 6 0v3.5M6 18.5V14a6 6 0 0 1 12 0v4.5M3.5 13a8.5 8.5 0 0 1 17 0M7 5.5a9.5 9.5 0 0 1 10 0',
  // Free software: a heart with two hands meeting in it.
  heartHands:
    'M12 20.5s-8.5-4.8-8.5-10.6A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.5 2.6c0 5.8-8.5 10.6-8.5 10.6zM7.5 13.5l2.8-2.4 2 1.4 1.9-1.6 2.3 2.1M10.3 11.1l1.7-1.4',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7',
  checks: 'M3 6l2 2 3.5-3.5M3 13l2 2 3.5-3.5M12 7h9M12 14h9M3 20h18',
  columns: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18M15 3v18',
  thumbs: 'M7 10v11M3 10h4v11H3zM7 10l4-7c1.4 0 2.5 1.1 2.5 2.5V9h5.2a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7',
  swords: 'M3.5 3.5l12 12M13.5 18l4.5-4.5M15.5 15.5l4 4M20.5 3.5l-12 12M10.5 18L6 13.5M8.5 15.5l-4 4',
  people: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8',
  lock: 'M6 11h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 18 21H6a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 6 11zM7.5 11V7.5a4.5 4.5 0 0 1 9 0V11M12 15v2',
  book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v14H6.5A2.5 2.5 0 0 0 4 19.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  tag: 'M3 12V3h9l9 9-9 9zM7.5 7.5h.01',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
}

export type SymbolName = keyof typeof SYMBOLS
