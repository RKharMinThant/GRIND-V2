type P = { size?: number }
const base = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export const SearchIcon = ({ size = 18 }: P) => (
  <svg {...base} width={size} height={size}>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m20 20-4.9-4.9" />
  </svg>
)

export const BackIcon = ({ size = 18 }: P) => (
  <svg {...base} width={size} height={size} strokeWidth={1.9}>
    <path d="M14.5 5.5 8 12l6.5 6.5" />
  </svg>
)

export const StarIcon = ({ size = 22, filled = false }: P & { filled?: boolean }) => (
  <svg {...base} width={size} height={size} fill={filled ? 'currentColor' : 'none'}>
    <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z" />
  </svg>
)

export const MoreIcon = ({ size = 20 }: P) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden>
    <circle cx="5" cy="12" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="19" cy="12" r="1.7" />
  </svg>
)

export const MinusIcon = ({ size = 18 }: P) => (
  <svg {...base} width={size} height={size} strokeWidth={1.9}>
    <path d="M5 12h14" />
  </svg>
)

export const PlusIcon = ({ size = 18 }: P) => (
  <svg {...base} width={size} height={size} strokeWidth={1.9}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const CloseIcon = ({ size = 16 }: P) => (
  <svg {...base} width={size} height={size} strokeWidth={1.9}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
)
