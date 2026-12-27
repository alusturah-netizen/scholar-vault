'use client'

import { useEffect, useState } from 'react'
import Crosshair from '@/components/crosshair'

const INK_ON_LIGHT = '#56615b'
const INK_ON_DARK = '#b7d957'
const LUMINANCE_THRESHOLD = 0.52

type Rgba = { r: number; g: number; b: number; a: number }
type Tone = 'light' | 'dark'

function parseColor(value: string): Rgba | null {
  const match = value.match(/^rgba?\(([^)]+)\)$/)
  if (!match) return null
  const parts = match[1]
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number)
  if (parts.length < 3 || parts.slice(0, 3).some(Number.isNaN)) return null
  const alpha = parts.length > 3 ? parts[3] : 1
  return { r: parts[0], g: parts[1], b: parts[2], a: Number.isNaN(alpha) ? 1 : alpha }
}

// Composites the backgrounds under the pointer from the page root down to the hit
// element, so translucent panels and dark overlays resolve to what is actually drawn.
function toneAt(x: number, y: number): Tone {
  const hit = document.elementFromPoint(x, y)
  if (!hit) return 'light'

  const marked = hit.closest<HTMLElement>('[data-crosshair-tone]')
  if (marked) return marked.dataset.crosshairTone === 'dark' ? 'dark' : 'light'

  const layers: Rgba[] = []
  for (let node: Element | null = hit; node; node = node.parentElement) {
    const background = parseColor(getComputedStyle(node).backgroundColor)
    if (background && background.a > 0) layers.push(background)
  }

  let base: Rgba = { r: 255, g: 255, b: 255, a: 1 }
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]
    const rest = 1 - layer.a
    base = {
      r: layer.r * layer.a + base.r * rest,
      g: layer.g * layer.a + base.g * rest,
      b: layer.b * layer.a + base.b * rest,
      a: 1,
    }
  }

  const luminance = (0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b) / 255
  return luminance >= LUMINANCE_THRESHOLD ? 'light' : 'dark'
}

export default function SiteCrosshair() {
  const [tone, setTone] = useState<Tone>('light')

  useEffect(() => {
    let frame = 0
    let x = -1
    let y = -1

    const measure = () => {
      frame = 0
      if (x < 0 || y < 0) return
      const next = toneAt(x, y)
      setTone((current) => (current === next ? current : next))
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      x = event.clientX
      y = event.clientY
      schedule()
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule, { passive: true })

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <Crosshair
      className="site-crosshair"
      color={tone === 'dark' ? INK_ON_DARK : INK_ON_LIGHT}
      opacity={0.24}
      thickness={1}
      smoothing={0.38}
      showCoordinates={false}
      targetEffect="lock"
      targetSelector="a, button, input[type='button'], input[type='submit'], input[type='reset'], [role='button'], [data-crosshair-target]"
      clickPulse={false}
      hideCursor={false}
      style={{}}
    />
  )
}
