import { PitchDetector } from 'pitchy'

export type Kind = 'eyes' | 'mouth' | 'tilt' | 'speech' | 'pitch'
export type Cue = { time: number; kind: Kind; title: string; detail: string; quote?: string }
export type Caption = { start: number; end: number; text: string }
export type Scan = { time: number; tilt: number; opening: number; brow: number }
export type Speech = { captions: Caption[]; cues: Cue[]; summary: string }
export type Review = Speech & {
  url: string
  name: string
  duration: number
  audio: Metrics
  engine: 'Local' | 'Astra'
  notes: string[]
}
export const pad = (n: number) => String(n).padStart(2, '0')
export function stamp(value: number, precise = false) {
  const ticks = Math.floor(value * 100 + 0.001)
  return (
    pad(Math.floor(ticks / 6000)) +
    ':' +
    pad(Math.floor(ticks / 100) % 60) +
    (precise ? '.' + pad(ticks % 100) : '')
  )
}
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max))
export const signed = (x: number) => (x > 0 ? '+' : '') + x
export function median(xs: number[]) {
  const all = xs.slice().sort((a, b) => a - b)
  return all.length ? all[Math.floor(all.length / 2)] : 0
}
export const rate = 16000,
  hop = 320
export function measure(data: Float32Array) {
  const detector = PitchDetector.forFloat32Array(1024)
  const pitch: number[] = [],
    level: number[] = [],
    quiet: { start: number; end: number }[] = []
  let start = -1
  for (let i = 0; i < data.length; i += hop) {
    let sum = 0
    for (let j = i; j < Math.min(data.length, i + hop); j++) sum += data[j] ** 2
    const db = Math.max(-90, Math.round(10 * Math.log10(sum / hop)))
    level.push(db)
    if (db < -40 && start < 0) start = i / rate
    if (start >= 0 && (db >= -40 || i + hop >= data.length)) {
      const end = db >= -40 ? i / rate : data.length / rate
      if (end - start >= 0.25) quiet.push({ start, end })
      start = -1
    }
    const offset = clamp(i - 512, 0, data.length - 1024)
    const [hz, clarity] =
      db >= -48 && data.length >= 1024
        ? detector.findPitch(data.subarray(offset, offset + 1024), rate)
        : [0, 0]
    pitch.push(clarity > 0.79 && hz >= 65 && hz <= 420 ? Math.round(hz) : 0)
  }
  const voiced = pitch.filter(Boolean)
  return { level, pitch, base: median(voiced), quiet }
}
export type Metrics = ReturnType<typeof measure>
export function atTime(audio: Metrics, t: number) {
  const i = Math.floor((t * rate) / hop)
  return {
    hz: median(audio.pitch.slice(Math.max(0, i - 2), i + 3).filter(Boolean)),
    db: Math.max(-90, ...audio.level.slice(Math.max(i - 2, 0), i + 2)),
  }
}
export function repetitions(words: Caption[]) {
  const clean = words.map((w) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
  const cues: Cue[] = []
  for (let i = 0; i < words.length; i++) {
    for (let size = 4; size > 0; size--) {
      const phrase = clean.slice(i, i + size).join(' ')
      if (!clean[i] || i + 2 * size > words.length) continue
      let count = 1
      for (
        let next = i + size;
        next + size <= words.length &&
        words[next].start - words[next - 1].end < 1.4 &&
        clean.slice(next, next + size).join(' ') === phrase;
        next += size
      )
        count++
      if (count === 1) continue
      cues.push({
        time: words[i].start,
        kind: 'speech',
        title: 'Repeated ' + (size === 1 ? 'word' : 'phrase'),
        quote: phrase,
        detail:
          '“' +
          phrase +
          '” appears ' +
          (count === 2 ? 'twice' : count + ' times') +
          ' in a row in the automatic transcript.',
      })
      i += size * count - 1
      break
    }
  }
  return cues
}
export function observations(audio: Metrics, frames: Scan[], words: Caption[], duration: number) {
  const options: Cue[] = repetitions(words).slice(0, 2)
  if (frames.length > 2) {
    for (const [key, min, title, kind] of [
      ['brow', 0.07, 'Raised eyebrows', 'eyes'],
      ['tilt', 3, 'Head tilt', 'tilt'],
      ['opening', 0.045, 'Mouth movement', 'mouth'],
    ] as const) {
      const base = median(frames.map((x) => x[key]))
      const score = (x: Scan) => (key === 'tilt' ? Math.abs(x.tilt - base) : x[key] - base)
      const best = frames.slice().sort((a, b) => score(b) - score(a))[0]
      if (score(best) < min) continue
      const value = (x: number) => (key === 'tilt' ? x.toFixed(1) + '°' : Math.round(x * 100) + '%')
      const detail =
        key === 'tilt'
          ? 'The eye line tilts to ' + value(best.tilt) + ' from a median of ' + value(base) + '.'
          : (key === 'brow' ? 'Brow lift' : 'Lip separation') +
            ' reaches ' +
            value(best[key]) +
            ' of the eye distance, compared with a median of ' +
            value(base) +
            '.'
      options.push({ kind, title, detail, time: best.time })
    }
  }
  if (audio.base) {
    let peak = 0,
      time = 0
    for (let i = 0; i < audio.pitch.length; i++) {
      if (audio.level[i] < -36) continue
      const nearby = audio.pitch.slice(i, i + 5).filter(Boolean)
      const hz = median(nearby)
      if (nearby.length >= 4 && hz > peak) {
        peak = hz
        time = ((i + 2) * hop) / rate
      }
    }
    if (peak > audio.base * 1.12)
      options.splice(1, 0, {
        kind: 'pitch',
        title: 'Pitch rise',
        time,
        detail:
          'Pitch reaches about ' + peak + ' Hz here, above the clip median of ' + audio.base + ' Hz.',
      })
    for (const gap of audio.quiet.slice().sort((a, b) => b.end - b.start - (a.end - a.start))) {
      if (gap.start > 0.1 && gap.end < duration - 0.1)
        options.push({
          time: gap.start,
          kind: 'speech',
          title: 'Quiet interval',
          detail: 'The level stays below −40 dBFS for ' + (gap.end - gap.start).toFixed(2) + ' seconds.',
        })
    }
  }
  const chosen: Cue[] = []
  for (const cue of options) {
    if (
      cue.time < duration &&
      chosen.every((c) => Math.abs(c.time - cue.time) > Math.min(1.2, duration * 0.07))
    )
      chosen.push(cue)
    if (chosen.length === 5) break
  }
  return chosen.sort((a, b) => a.time - b.time)
}
