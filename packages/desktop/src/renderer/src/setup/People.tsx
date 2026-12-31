import type { ReactNode } from 'react'

/** Four people who speak, made of what the logo is made of: silver and flame. Drawn, not pictures of anybody. */
interface Look { skin: [string, string]; back: ReactNode; body: ReactNode; front: ReactNode; more?: ReactNode; beard?: ReactNode; late: number }
const DARK = '#2a1c1e'
const LOOKS: Record<string, Look> = {
  af_heart: { skin: ['#ead9d6', '#c7aeac'], late: -0.2,
    back: <path fill="var(--accent)" d="M80 9C54 9 44 27 45 50c1 18-9 25-7 41 2 14 17 17 27 12h30c10 5 25 2 27-12 2-16-8-23-7-41C116 27 106 9 80 9z" />,
    front: <path fill="var(--accent-line)" d="M50 54C48 28 62 14 80 14s32 14 30 40c-5-9-9-17-12-23-9 8-28 11-38 9-3 4-7 9-10 14z" />,
    body: <><path fill="#2d2629" d="M26 134c2-24 22-32 54-32s52 8 54 32z" /><path fill="var(--accent-line)" d="M103 116c-3-4-9-1-6 4l6 6 6-6c3-5-3-8-6-4z" /></> },
  am_michael: { skin: ['#d9b9a6', '#b08d7b'], late: -1.7,
    back: <path fill={DARK} d="M50 50C46 24 60 11 80 11s34 13 30 39l-4 8H54z" />,
    front: <><path fill={DARK} d="M51 48c-3-22 8-37 29-37 10-4 31 6 29 37-4-7-6-12-7-17-12 3-32 3-44-1-2 6-4 11-7 18z" /><path d="M64 50q5-3 10-1M86 49q5-2 10 1" stroke={DARK} strokeWidth="2.6" fill="none" strokeLinecap="round" /></>,
    beard: <><path fill={DARK} opacity=".82" d="M53.500 62c2 20 14 32 26.500 32s24.500-12 26.500-32c-4 7-8 9.500-13 9-8-2.500-19-2.500-27 0-5 .5-9-2-13-9z" /><ellipse cx="80" cy="78" rx="10" ry="4.600" fill="#b08d7b" /></>,
    body: <><path fill="var(--accent)" d="M20 134c2-25 24-32 60-32s58 7 60 32z" /><path fill="none" stroke="var(--accent-line)" strokeWidth="5" strokeLinecap="round" d="M60 104q20 17 40 0" /><path stroke="#f6f1f1" strokeWidth="2.4" strokeLinecap="round" d="M72 115v11M88 115v9" /></> },
  bf_emma: { skin: ['#c99a80', '#a3765f'], late: -2.9,
    back: <path fill="#3a2023" d="M80 9c-27 0-37 18-36 42 0 14-1 27 2 37h68c3-10 2-23 2-37C117 27 107 9 80 9z" />,
    front: <path fill="#50292d" d="M51 55c-4-26 9-41 29-41s33 15 29 41c-2-6-4-10-6-13H57c-2 3-4 7-6 13z" />,
    more: <><circle cx="50.500" cy="74" r="3.400" fill="var(--accent-line)" /><circle cx="109.500" cy="74" r="3.400" fill="var(--accent-line)" /></>,
    body: <><path fill="#d9d1d2" d="M27 134c2-22 21-31 53-31s51 9 53 31z" /><path fill="#f6f1f1" d="M65 94h30l3 15q-18 9-36 0z" /></> },
  bm_george: { skin: ['#efe3e0', '#cbb8b4'], late: -4.1,
    back: <path fill="#9c8d91" d="M52 48c-3-22 8-36 28-36s31 14 28 36l-3 10H55z" />,
    front: <><path fill="#b9adb0" d="M52 49c-4-20 6-36 24-37 20-3 36 10 32 37-3-6-5-10-6-15-14 1-26-3-33-9-4 9-11 14-17 24z" /><g fill="none" stroke="#1b1114" strokeWidth="2.3"><circle cx="69.500" cy="58" r="8.600" /><circle cx="90.500" cy="58" r="8.600" /><path d="M78 57q2-2 4 0M61 56l-7-2M99 56l7-2" /></g></>,
    body: <><path fill="#2d2629" d="M22 134c2-24 23-32 58-32s56 8 58 32z" /><path fill="#f6f1f1" d="M64 101l16 20 16-20-6-5H70z" /><path fill="var(--accent-line)" d="M80 113l-6-5v10zM80 113l6-5v10z" /></> },
}

/** `open`: how far the mouth is open while it speaks, 0 to 1. */
export function Person({ id, open }: { id: string; open: number }): ReactNode {
  const p = LOOKS[id]; if (!p) return null
  return (
    <svg viewBox="0 0 160 134" aria-hidden="true" style={{ ['--late' as string]: `${p.late}s` }}>
      <path className="arc" d="M34 50q-9 14 0 28" /><path className="arc two" d="M22 42q-15 22 0 44" /><path className="arc" d="M126 50q9 14 0 28" /><path className="arc two" d="M138 42q15 22 0 44" />
      {p.body}
      <g className="head">
        {p.back}
        <path fill={p.skin[1]} d="M69 84h22v20q-11 9-22 0z" /><path fill={p.skin[0]} d="M53 52c0-20 12-31 27-31s27 11 27 31c0 24-13 41-27 41S53 76 53 52z" />
        {p.beard}
        <g className="eyes" fill="#1b1114"><ellipse cx="69.500" cy="58" rx="3" ry="3.800" /><ellipse cx="90.500" cy="58" rx="3" ry="3.800" /></g>
        <path d="M80 62q3 6-1 8" fill="none" stroke={p.skin[1]} strokeWidth="2.2" strokeLinecap="round" />
        <ellipse cx="80" cy="78" rx={7.6 - open * 2} ry={1.6 + open * 5.600} fill="#5a0d1c" />
        {p.front}{p.more}
      </g>
    </svg>
  )
}
