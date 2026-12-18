import { useEffect, useRef, useState, useMemo } from 'react'
import { AudioLines } from 'lucide-react'
import { clamp, pad, stamp, type Review } from './metrics'

type Props = {
  review: Review
  time: number
  active: number
  seek: (t: number) => void
  inspect: (i: number) => void
}
export default function Timeline({ review, time, active, seek, inspect }: Props) {
  const { duration: d, audio, cues } = review
  const [quiet, toggle] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(900)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const step =
    [0.25, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120].find(
      (s) => (s / d) * width > Math.min(100, width / 5),
    ) || 120
  const ticks = Array.from({ length: Math.ceil(d / step) }, (_, i) => i * step).filter(
    (t) => !t || width * (1 - t / d) > 19,
  )
  const pct = (t: number) => (100 * t) / d + '%'
  const pos = (x: number) => clamp(((x - ref.current!.getBoundingClientRect().left) * d) / width, 0, d)
  return (
    <section className="timeline">
      <div className="timelineHead">
        <h2>
          <AudioLines size={20} />
          Audio timeline
        </h2>
        <button
          className={'quiet ' + (quiet ? '' : 'off')}
          aria-pressed={quiet}
          title="Highlight intervals below −40 dBFS for at least 0.25 s"
          onClick={() => toggle(!quiet)}
        >
          <i />
          Quiet intervals
        </button>
        <div className="jumps">
          {cues.length > 0 && <span>Close-ups</span>}
          {cues.map((c, i) => (
            <button
              key={i}
              className={i === active ? 'selected' : ''}
              onClick={() => inspect(i)}
              title={'Inspect ' + c.title}
              aria-label={'Close-up ' + (i + 1) + ' · ' + c.title}
            >
              {pad(i + 1)}
            </button>
          ))}
        </div>
        <div className="clock">
          {stamp(time, true)} <span>/ {stamp(d, true)}</span>
        </div>
      </div>
      <div
        className="track"
        ref={ref}
        role="slider"
        aria-label="Video position"
        aria-valuenow={time}
        aria-valuemin={0}
        aria-valuemax={d}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          seek(pos(e.clientX))
        }}
        onPointerMove={(e) => {
          setHover(pos(e.clientX))
          if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(pos(e.clientX))
        }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'Home') seek(0)
          if (e.key === 'End') seek(d)
        }}
      >
        <div className="wave">
          {ticks.map((t) => (
            <i className="tick" key={t} style={{ left: pct(t) }} />
          ))}
          <Waveform levels={audio.level} time={time} width={width} duration={d} />
          {quiet &&
            audio.quiet.map((g) => (
              <i
                key={g.start}
                className="interval"
                style={{ left: pct(g.start), width: pct(g.end - g.start) }}
              />
            ))}
          {cues.map((c, i) => (
            <button
              key={i}
              title={stamp(c.time, true) + ' · ' + c.title}
              aria-label={'Go to ' + c.title}
              style={{ left: pct(c.time) }}
              className={'pin ' + (active === i ? 'active' : '')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => seek(c.time)}
            >
              <b>{pad(i + 1)}</b>
            </button>
          ))}
          {hover !== null && (
            <div
              className="hover"
              style={{ left: pct(clamp(hover, (d * 36) / width, d * (1 - 36 / width))) }}
            >
              <b>{stamp(hover, true)}</b>
            </div>
          )}
          <i className="playhead" style={{ left: pct(time) }} />
        </div>
        <div className="scale">
          {ticks.map((t) => (
            <span key={t} style={{ left: pct(t) }}>
              {stamp(t)}
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}

function Waveform({
  levels,
  time,
  width,
  duration,
}: {
  levels: number[]
  time: number
  width: number
  duration: number
}) {
  const path = useMemo(() => {
    const n = Math.max(1, Math.floor(width / 2.65))
    return Array.from({ length: n }, (_, i) => {
      const start = Math.floor((i * levels.length) / n)
      const db = Math.max(
        -90,
        ...levels.slice(start, Math.max(start + 1, Math.floor(((i + 1) * levels.length) / n))),
      )
      const h = clamp(Math.pow(10, (db + 11) / 26) * 27, 1, 29)
      return 'M' + ((i * width) / n).toFixed(2) + ' ' + (30 - h).toFixed(2) + 'v' + (2 * h).toFixed(2)
    }).join('')
  }, [levels, width])
  return (
    <svg viewBox={`0 0 ${width} 60`} preserveAspectRatio="none" className="waveform" aria-hidden>
      <defs>
        <clipPath id="played">
          <rect width={(time / duration) * width} height="60" />
        </clipPath>
      </defs>
      <path d={path} stroke="#465559" strokeWidth="1.75" strokeLinecap="round" />
      <path d={path} stroke="#66d8d3" strokeWidth="1.75" strokeLinecap="round" clipPath="url(#played)" />
    </svg>
  )
}
