import type { ReactNode } from 'react'

const Line = ({ children }: { children: ReactNode }): ReactNode => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
const Flame = ({ of, children }: { of: string; children: ReactNode }): ReactNode => <svg className={of} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{children}</svg>
/** The pictures of the setup. The arrows are strokes of flame that get a point, drawn like the logo. */
export const DRAWS = {
  go: <Flame of="fw"><path d="M1.600 13.900c4.100-2.900 8.300-3.600 13-2.700-1.200-2.300-2.700-4.500-5.100-6.900 5.500 1.400 9.900 4 12.900 7.800-3.600 3.500-7.700 6.100-13.200 7.600 2.400-2 4.100-3.900 5.300-5.900-4.200-1.100-8.200-1-12.900.1z" /></Flame>,
  get: <Flame of="dn"><path d="M10.500 1.500c2.900 3.600 3.500 7.300 2.700 11.500 2.100-1 4-2.400 6.100-4.600-1.200 4.900-3.500 8.600-6.900 11.300-3.100-3.200-5.400-6.900-6.700-11.700 1.800 2.100 3.500 3.600 5.200 4.700.9-3.700.8-7.100-.4-11.200z" /><path d="M4 21.200c5.300-1.300 10.700-1.300 16 0-5.300 1.100-10.700 1.100-16 0z" /></Flame>,
  star: <Flame of="st"><path d="M12 0c1 8 4 11 12 12-8 1-11 4-12 12-1-8-4-11-12-12 8-1 11-4 12-12Z" /></Flame>,
  tick: <svg className="s-tick" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.500 4.600 4.600L19 7.500" /></svg>,
  card: <Line><rect x="2.500" y="6" width="19" height="11" rx="2" /><circle cx="8.500" cy="11.500" r="2.600" /><circle cx="15.500" cy="11.500" r="2.600" /><path d="M5 17v3M9 17v3" /></Line>,
  chip: <Line><rect x="6" y="6" width="12" height="12" rx="2.500" /><path d="M9.500 2.500V6M14.500 2.500V6M9.500 18v3.500M14.500 18v3.500M2.500 9.500H6M2.500 14.500H6M18 9.500h3.500M18 14.500h3.500" /></Line>,
  memory: <Line><path d="M3 7.500h18v9H3zM7 10.500v3M11 10.500v3M15 10.500v3M6 16.500v2.500M10 16.500v2.500M14 16.500v2.500M18 16.500v2.500" /></Line>,
  disk: <Line><path d="M5 4h14l2.500 9v5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-5zM2.500 13h19M17.500 16.600h.01" /></Line>,
  talk: <Line><path d="M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5" /></Line>,
  think: <Line><path d="M12 3.200c.7 5.200 2.900 7.900 8.300 8.800-5.400.9-7.600 3.600-8.300 8.800-.7-5.200-2.900-7.900-8.300-8.800 5.400-.9 7.600-3.600 8.300-8.800z" /></Line>,
  draw: <Line><rect x="3" y="4" width="18" height="16" rx="2.500" /><circle cx="8.500" cy="9.300" r="1.700" /><path d="m4 18 5.500-5 3.500 3 3-2.600 4.500 4.100" /></Line>,
  ear: <Line><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.500 10.500a6.500 6.500 0 0 0 13 0M12 17v4" /></Line>,
  own: <Line><path d="M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500" /></Line>,
  off: <Line><path d="M9 9v2a3 3 0 0 0 4.600 2.500M15 11V6a3 3 0 0 0-5.800-1M5.500 10.500a6.500 6.500 0 0 0 10 5.500M18.500 10.500c0 1-.2 2-.6 2.800M12 17v4M4 3l16 18" /></Line>,
  simple: <Line><path d="M4 17c3-7 5-10 8-10s5 3 8 10" /><circle cx="12" cy="7" r="2" /></Line>,
  middle: <Line><path d="M4 8h16M4 16h16" /><circle cx="9" cy="8" r="2.300" /><circle cx="15" cy="16" r="2.300" /></Line>,
  all: <Line><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="1.900" /><circle cx="16" cy="12" r="1.900" /><circle cx="11" cy="18" r="1.900" /></Line>,
  bring: <Line><path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M12 4v11M7.500 10.500 12 15l4.500-4.500" /></Line>,
}
export type DrawnIcon = keyof typeof DRAWS
