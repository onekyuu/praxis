const paths = {
  logo: 'M3 8h18M7 3v4m10-4v4M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 9 3 3 5-5',
  dashboard: 'M3 4h7v7H3zm11 0h7v4h-7zM3 15h7v5H3zm11-3h7v8h-7z',
  calendar: 'M3 9h18M7 3v4m10-4v4M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 9h3m4 0h3M7 17h3',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-3-11a4 4 0 0 1 0 8M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  company: 'M4 21h16M6 21V4h9v17m0-12h3v12M9 8h3m-3 4h3m-3 4h3',
  logs: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6M8 13h8m-8 4h8',
  send: 'm22 2-7 20-4-9-9-4 20-7ZM22 2 11 13',
  travel: 'M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm4 0V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m-7 4v6m8-6v6',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  chevron: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  reset: 'M3 11a9 9 0 1 1 2.5 7M3 5v6h6',
  close: 'm6 6 12 12M6 18 18 6',
  check: 'm5 12 4 4L19 6',
  info: 'M12 11v5m0-8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
} as const

export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}
