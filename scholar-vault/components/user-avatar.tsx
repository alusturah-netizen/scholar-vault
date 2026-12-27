import { avatarSrc } from '@/lib/avatar'

const IDENTICON_COLORS = ['#1f2b26', '#2f4a3f', '#48663a', '#5f7d36', '#3b5750', '#263b35']

type Props = {
  userId: string
  name?: string
  avatarUrl?: string | null
  size?: number
  className?: string
}

function hashSeed(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function createGenerator(seed: number) {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function identiconFor(userId: string) {
  const seed = hashSeed(userId || 'scholar')
  const random = createGenerator(seed)
  const half: boolean[][] = Array.from({ length: 5 }, () => Array.from({ length: 3 }, () => random() > 0.45))
  const filled = half.flat().filter(Boolean).length
  if (filled < 4) {
    half[2][1] = true
    half[1][1] = true
    half[3][0] = true
  }
  const color = IDENTICON_COLORS[Math.floor(random() * IDENTICON_COLORS.length)]
  return { half, color }
}

export default function UserAvatar({ userId, name, avatarUrl, size = 32, className }: Props) {
  const src = avatarSrc(avatarUrl)
  const label = `${name?.trim() || 'Scholar'} profile picture`
  const classes = className ? `user-avatar ${className}` : 'user-avatar'

  if (src) {
    return (
      <img
        className={classes}
        src={src}
        alt={label}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        loading="lazy"
      />
    )
  }

  const { half, color } = identiconFor(userId)
  const cells: Array<{ key: string; x: number; y: number }> = []
  for (let row = 0; row < 5; row += 1) {
    for (let column = 0; column < 5; column += 1) {
      const mirrored = column < 3 ? half[row][column] : half[row][4 - column]
      if (mirrored) cells.push({ key: `${row}-${column}`, x: column, y: row })
    }
  }

  return (
    <span className={classes} role="img" aria-label={label} style={{ width: size, height: size }}>
      <svg viewBox="0 0 5 5" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
        {cells.map((cell) => (
          <rect key={cell.key} x={cell.x} y={cell.y} width="1" height="1" fill={color} />
        ))}
      </svg>
    </span>
  )
}
