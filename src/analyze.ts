import { loadFace, track } from './face'
import {
  measure,
  observations,
  rate,
  type Caption,
  type Scan,
  type Speech,
  type Review,
} from './metrics'

export type Mode = 'Astra' | 'Local'
export type Status = { astra: boolean; offline: boolean }
export const getStatus = (): Promise<Status> => fetch('/api/status').then((res) => res.json())

async function transcribe(samples: Float32Array, signal: AbortSignal): Promise<Caption[]> {
  const { Model } = await import('vosk-browser')
  signal.throwIfAborted()
  const model = new Model('/speech/vosk.tar.gz', -1)
  try {
    return await new Promise<Caption[]>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      model.on('error', reject)
      model.on('load', (msg) => {
        if (msg.event !== 'load' || !msg.result) return reject()
        const recognizer = new model.KaldiRecognizer(rate)
        const words: Caption[] = []
        recognizer.setWords(true)
        const size = rate / 2
        let position = 0
        const next = () => {
          if (signal.aborted) return
          if (position < samples.length) {
            recognizer.acceptWaveformFloat(samples.slice(position, position + size), rate)
            position += size
          } else if (position < samples.length + size) {
            position += size
            recognizer.retrieveFinalResult()
          } else resolve(words)
        }
        recognizer.on('error', reject)
        recognizer.on('result', (msg) => {
          if (msg.event === 'result')
            for (const w of msg.result.result || []) {
              words.push({ text: w.word === 'i' ? 'I' : w.word, start: w.start, end: w.end })
            }
          next()
        })
        recognizer.on('partialresult', next)
        next()
      })
    })
  } finally {
    model.terminate()
  }
}
function group(words: Caption[]) {
  const lines: Caption[] = []
  for (const word of words) {
    const prev = lines.at(-1)
    if (!prev || prev.text.length > 46 || word.start - prev.end > 0.6 || /[.?!]$/.test(prev.text))
      lines.push({ ...word })
    else {
      prev.text += ' ' + word.text
      prev.end = word.end
    }
  }
  return lines
}
function waitFor(video: HTMLVideoElement, event: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const end = () => {
      clearTimeout(timer)
      video.removeEventListener(event, ok)
      video.removeEventListener('error', fail)
      signal.removeEventListener('abort', fail)
    }
    const fail = () => {
      end()
      reject(new Error('This video cannot be decoded. Try an H.264 MP4 with AAC audio.'))
    }
    const ok = () => {
      end()
      resolve()
    }
    const timer = setTimeout(fail, 15000)
    video.addEventListener(event, ok)
    video.addEventListener('error', fail)
    signal.addEventListener('abort', fail, { once: true })
  })
}
async function serverReview(file: File, question: string, signal: AbortSignal): Promise<Speech> {
  const response = await fetch('/api/analyze', {
    method: 'POST',
    signal,
    body: file,
    headers: {
      'Content-Type': file.name.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4',
      'X-Scope': 'astra',
      'X-Question': encodeURIComponent(question),
    },
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
export async function analyze(
  file: File,
  question: string,
  engine: Mode,
  signal: AbortSignal,
  progress: (msg: string) => void,
): Promise<Review> {
  if (!/\.(mp4|webm|mov)$/i.test(file.name) || file.size > 100 * 1024 * 1024)
    throw new Error('Choose an MP4, MOV or WebM up to 100 MB.')
  if (engine === 'Astra' && /\.mov$/i.test(file.name))
    throw new Error('Use MP4 or WebM with Astra, or switch to local analysis.')
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  const notes: string[] = []
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    progress('Reading video…')
    const ready = waitFor(video, 'loadeddata', signal)
    video.src = url
    await ready
    const { duration } = video
    if (!video.videoWidth || !Number.isFinite(duration) || duration <= 0)
      throw new Error('Choose a playable video file with a known duration.')
    if (duration > 300) throw new Error('Choose a clip up to 5 minutes long.')
    progress('Measuring pitch and audio levels…')
    let samples: Float32Array<ArrayBufferLike> = new Float32Array(0)
    try {
      const audio = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await file.arrayBuffer())
      samples = audio.getChannelData(0)
      if (audio.numberOfChannels > 1) {
        const right = audio.getChannelData(1)
        for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] + right[i]) * 0.5
      }
    } catch {
      notes.push('No decodable audio track. Audio measurements are unavailable.')
    }
    signal.throwIfAborted()
    const audio = measure(samples)
    const name = question.trim() || file.name
    if (engine === 'Astra') {
      progress('Astra is reviewing the video and audio…')
      const { summary, captions, cues } = await serverReview(file, question, signal)
      return {
        url,
        name,
        duration,
        engine,
        notes,
        audio,
        summary,
        captions: captions.filter((c) => c.start >= 0 && c.start < duration && c.end > c.start),
        cues: cues
          .filter((c) => c.time >= 0 && c.time < duration)
          .sort((a, b) => a.time - b.time)
          .slice(0, 5),
      }
    }
    const speech =
      audio.base && (await getStatus().catch(() => ({ offline: false }))).offline
        ? transcribe(samples, AbortSignal.any([signal, AbortSignal.timeout(240000)])).catch(() => null)
        : Promise.resolve(null)
    const frames: Scan[] = []
    try {
      const detector = await loadFace()
      const count = Math.min(100, Math.max(4, Math.ceil(duration * 2)))
      for (let i = 0; i < count; i++) {
        signal.throwIfAborted()
        progress('Checking facial movements · ' + Math.floor((100 * i) / count) + '%')
        const sought = waitFor(video, 'seeked', signal)
        video.currentTime = ((i + 0.4) * duration) / count
        await sought
        const face = track(detector, video)
        if (face) frames.push(face.stats)
      }
    } catch {
      notes.push('The face scan could not finish.')
    }
    signal.throwIfAborted()
    if (!frames.length) notes.push('No clear face was detected in the sampled frames.')
    progress('Checking speech and repeated words…')
    const words = await speech
    signal.throwIfAborted()
    if (!words?.length)
      notes.push('No automatic transcript available. Repeated words could not be checked.')
    const cues = observations(audio, frames, words || [], duration)
    const summary = [
      audio.base ? 'Median pitch was ' + audio.base + ' Hz.' : 'No consistent voice pitch was detected.',
      frames.length ? 'The scan found a face in ' + frames.length + ' sampled frames.' : '',
      words?.length ? 'Review the automatic captions to check what was said.' : '',
    ]
      .filter(Boolean)
      .join(' ')
    return { url, name, duration, audio, engine, notes, cues, summary, captions: group(words || []) }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}
