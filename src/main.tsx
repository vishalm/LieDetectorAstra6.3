import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight,
  AudioLines,
  Captions,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Download,
  FileText,
  Focus,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  ScanFace,
  ScanLine,
  Upload as UploadIcon,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ExternalLink,
  Clapperboard,
} from 'lucide-react'
import { atTime, clamp, pad, signed, stamp, type Review } from './metrics'
import { loadFace, track, drawCrop, drawOverlay, type Face } from './face'
import { example } from './example'
import Timeline from './Timeline'
import { Upload } from './Upload'
import './style.css'

function Modal({
  children,
  close,
  wide = false,
}: {
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inner">
        <button className="dismiss icon" aria-label="Close" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  )
}
function Gauge({ hz, base, db }: { hz: number; base: number; db: number }) {
  const max = Math.max(240, Math.ceil((base * 1.9) / 20) * 20)
  const percent = base ? Math.round(100 * (hz / base - 1)) : 0
  return (
    <div className="pitchRow">
      <div className="dial">
        <svg viewBox="0 0 160 108">
          {Array.from({ length: 57 }, (_, i) => (
            <line
              key={i}
              transform={`rotate(${-101 + (202 * i) / 56} 80 79)`}
              x1="80"
              y1="5"
              x2="80"
              y2={i % 7 === 0 ? 19 : 15}
              stroke={hz >= 60 + ((max - 60) * i) / 56 ? 'var(--lime)' : '#374549'}
              strokeWidth="2.75"
            />
          ))}
          <text x="13" y="106">
            60
          </text>
          <text x="126" y="106">
            {max}
          </text>
        </svg>
        <strong>
          {hz || '—'}
          <span>Hz</span>
        </strong>
      </div>
      <div className="pitchDetail">
        <strong>{base && hz ? signed(percent) + '%' : '—'}</strong>
        <div>{base ? 'vs. ' + base + ' Hz median' : 'No pitch baseline'}</div>
        <div className="level">
          Level <b>{db > -90 ? db : '—'} dBFS</b>
        </div>
        <div className="meter">
          <i style={{ width: clamp(((db + 60) * 100) / 60, 0, 100) + '%' }} />
        </div>
      </div>
    </div>
  )
}
type Panel = 'upload' | 'help' | 'report' | 'inspect' | null
const exampleStart = 28.91
const source = 'https://x.com/innovationcncl/status/2131080373824049547'
const limit = 'Pitch, pauses and facial movements cannot establish whether someone is lying.'
function App() {
  const [review, setReview] = useState<Review | undefined>(example)
  if (review) return <Player review={review} setReview={setReview} />

  return (
    <main className="welcome">
      <h1><img width="36" height="34" src="/scope.svg" alt="" /> Interview Scope</h1>
      <section className="inner">
        <Upload done={setReview} />
      </section>
      <p>{limit}</p>
    </main>
  )
}

function Player({ review, setReview }: { review: Review; setReview: (r: Review) => void }) {
  const [time, setTime] = useState(review === example ? exampleStart : 0)
  const [panel, setPanel] = useState<Panel>(null)
  const [dropped, setDropped] = useState<File>()
  const [running, playState] = useState(false)
  const [muted, mute] = useState(false)
  const [showCC, cc] = useState(true)
  const [tracking, setTracking] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [expanded, expand] = useState(false)
  const [face, setFace] = useState<Face | null>(null)
  const [trackingError, setTrackingError] = useState('')
  const [mediaError, setMediaError] = useState(false)
  const [inspection, setInspection] = useState(0)
  const [region, setRegion] = useState<'eyes' | 'mouth' | 'face'>('face')
  const player = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const eyes = useRef<HTMLCanvasElement>(null)
  const mouth = useRef<HTMLCanvasElement>(null)
  const closeup = useRef<HTMLCanvasElement>(null)
  const { cues, duration, audio, captions, engine } = review
  const active = cues.length
    ? Math.max(
        0,
        cues.findLastIndex((c) => c.time <= time + 0.001),
      )
    : -1
  const cue = cues[active]
  const focus = cues[inspection]
  const sample = review === example
  const caption = captions.find((c) => c.start <= time && c.end > time)
  const current = atTime(audio, time)
  const [guided, guide] = useState(false)
  const [automatic, auto] = useState(false)
  const nextCue = useRef(0)
  const [wasPlaying, resume] = useState(false)
  const resumeTime = useRef(0)
  function open(p: Panel) {
    if (document.fullscreenElement) document.exitFullscreen()
    if (p !== 'inspect') guide(false)
    video.current?.pause()
    setPanel(p)
  }
  function seek(t: number) {
    const v = video.current!
    v.currentTime = clamp(t, 0, duration)
    setTime(v.currentTime)
  }
  function select(r: Review) {
    setFace(null)
    setPanel(null)
    setTime(r === example ? exampleStart : 0)
    setSpeed(1)
    cc(true)
    setTracking(true)
    setMediaError(false)
    if (review === r) seek(exampleStart)
    setReview(r)
  }
  function toggle() {
    const v = video.current!
    if (v.paused)
      v.play().catch((e) => {
        if (e.name !== 'AbortError') setMediaError(true)
      })
    else v.pause()
  }
  function inspect(i: number, part?: typeof region, scheduled = false) {
    auto(scheduled)
    if (!scheduled) guide(false)
    const item = cues[i]
    if (panel !== 'inspect') {
      resume(running)
      resumeTime.current = time
      open('inspect')
    }
    setInspection(part ? -1 : i)
    setRegion(part ?? (item?.kind === 'eyes' ? 'eyes' : item?.kind === 'mouth' ? 'mouth' : 'face'))
    const v = video.current!
    v.pause()
    seek(part ? time : item.time)
    v.muted = true
    v.playbackRate = 0.25
  }
  function close() {
    if (panel === 'inspect') {
      auto(false)
      const v = video.current!
      v.pause()
      v.muted = muted
      v.playbackRate = speed
      seek(resumeTime.current)
      if (wasPlaying) void v.play()
    }
    setDropped(undefined)
    setPanel(null)
  }
  function guidedPlay() {
    if (guided) {
      guide(false)
      return
    }
    nextCue.current = 0
    guide(true)
    seek(0)
    void video.current!.play()
  }
  useEffect(() => {
    if (!guided || !running || panel || video.current?.seeking) return
    const i = nextCue.current
    if (cues[i] && time >= cues[i].time) {
      nextCue.current++
      if (time - cues[i].time < 0.5) inspect(i, undefined, true)
    }
  }, [guided, time, running, panel])
  useEffect(() => {
    if (!automatic) return
    const start = window.setTimeout(slow, 550)
    const end = window.setTimeout(close, 7600)
    return () => {
      clearTimeout(start)
      clearTimeout(end)
    }
  }, [automatic])
  const [loopStart, loop] = useState(0)
  function slow() {
    const v = video.current!
    if (!v.paused) {
      v.pause()
      return
    }
    const t = Math.max(0, (focus?.time ?? resumeTime.current) - 0.34)
    loop(t)
    seek(t)
    void v.play()
  }
  useEffect(
    () => () => {
      if (review.url.startsWith('blob:')) URL.revokeObjectURL(review.url)
    },
    [review],
  )
  useEffect(() => {
    const v = video.current!
    let frame = 0,
      stop = false,
      last = -1
    loadFace()
      .then((detector) => {
        if (stop) return
        function draw() {
          if (stop) return
          if (
            !v.seeking &&
            v.readyState >= 2 &&
            Math.abs(last - v.currentTime) > (v.paused ? 0.0001 : 0.032)
          ) {
            last = v.currentTime
            const canvas = overlay.current!
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            try {
              const face = track(detector, v)
              setFace(face)
              if (face) {
                drawOverlay(canvas, face)
                drawCrop(eyes.current!, v, face, 'eyes')
                drawCrop(mouth.current!, v, face, 'mouth')
                if (closeup.current) drawCrop(closeup.current, v, face, region)
              } else if (closeup.current) {
                const c = closeup.current
                const scale = Math.min(c.width / v.videoWidth, c.height / v.videoHeight)
                c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
                c.getContext('2d')!.drawImage(
                  v,
                  (c.width - v.videoWidth * scale) / 2,
                  (c.height - v.videoHeight * scale) / 2,
                  v.videoWidth * scale,
                  v.videoHeight * scale,
                )
              }
            } catch {
              setTrackingError('Tracking unavailable')
              setFace(null)
              return
            }
          }
          frame = requestAnimationFrame(draw)
        }
        draw()
      })
      .catch(() => setTrackingError('Tracking unavailable'))
    return () => {
      stop = true
      cancelAnimationFrame(frame)
    }
  }, [review, panel, region, inspection])
  useEffect(() => {
    if (!running) return
    const v = video.current!
    let frame = 0
    function update() {
      if (!v.seeking) setTime(v.currentTime)
      if (panel === 'inspect' && v.currentTime >= loopStart + 1.65) v.pause()
      frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  }, [running, panel, loopStart])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (panel || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        toggle()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        seek(video.current!.currentTime + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 5 : 1))
      }
      if (e.key === 'Escape') expand(false)
    }
    function full() {
      expand(!!document.fullscreenElement)
    }
    window.addEventListener('keydown', handle)
    document.addEventListener('fullscreenchange', full)
    return () => {
      window.removeEventListener('keydown', handle)
      document.removeEventListener('fullscreenchange', full)
    }
  })
  function full() {
    if (document.fullscreenElement) void document.exitFullscreen()
    else if (expanded) expand(false)
    else if (player.current?.requestFullscreen)
      player.current.requestFullscreen().catch(() => expand(true))
    else expand(true)
  }
  function exportReport() {
    const { url, ...data } = review
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { ...data, truthfulness: 'Inconclusive', limitation: limit, sampleRateHz: 50 },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
    )
    link.download = 'interview-scope.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  const advance = (i: number, delta: number) => (i + delta + cues.length) % cues.length
  return (
    <main
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!panel && e.dataTransfer.files[0]) {
          setDropped(e.dataTransfer.files[0])
          open('upload')
        }
      }}
    >
      <header>
        <h1>
          <img width="36" height="34" src="/scope.svg" alt="" /> Interview Scope
        </h1>
        <div className="subject" title={review.name}>
          {review.name}
        </div>
        <div className="actions">
          <button className="verdict" onClick={() => open('report')} title="View analysis report">
            <span>Truthfulness</span>
            <em>
              <i />
              Inconclusive
              <ArrowUpRight size={15} />
            </em>
          </button>
          <button className="primary" onClick={() => open('upload')}>
            <UploadIcon size={17} />
            Upload video
          </button>
        </div>
      </header>
      <div className="layout">
        <div className={'player ' + (expanded ? 'expanded' : '')} ref={player}>
          <video
            ref={video}
            key={review.url}
            playsInline
            preload="auto"
            src={review.url}
            muted={muted}
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = sample ? exampleStart : 0
            }}
            onPlay={() => playState(true)}
            onPause={(e) => {
              playState(false)
              setTime(e.currentTarget.currentTime)
            }}
            onError={() => setMediaError(true)}
            onEnded={() => {
              if (panel !== 'inspect') {
                setTime(duration)
                open('report')
              }
            }}
          />
          <canvas ref={overlay} className={'overlay ' + (!tracking ? 'hide' : '')} />
          <button
            className="surface"
            aria-label={running ? 'Pause video' : 'Play video'}
            onClick={toggle}
            onDoubleClick={full}
          />
          <span className="sample">
            <i />
            {sample ? 'Saved · GPT-6.3 Astra' : engine === 'Local' ? 'Local analysis' : 'GPT-6.3 Astra'}
          </span>
          {mediaError && <p className="error">Unable to play this clip. Try an H.264 MP4.</p>}
          {showCC && caption && <p className="caption">{caption.text}</p>}
          <div className="controls">
            <button className="transport" title={running ? 'Pause' : 'Play'} onClick={toggle}>
              {running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </button>
            <button title={muted ? 'Unmute' : 'Mute'} onClick={() => mute(!muted)}>
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            <span className="position">
              {stamp(time)} <span>/ {stamp(duration)}</span>
            </span>
            <div className="spacer" />
            <button
              className="speed"
              title="Change playback speed"
              onClick={() => {
                const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]
                const s = speeds[(speeds.indexOf(speed) + 1) % speeds.length]
                video.current!.playbackRate = s
                setSpeed(s)
              }}
            >
              {speed}×
            </button>
            <button
              aria-pressed={tracking}
              title="Toggle face overlay"
              onClick={() => setTracking(!tracking)}
            >
              <ScanLine />
            </button>
            {!!captions.length && (
              <button aria-pressed={showCC} title="Toggle captions" onClick={() => cc(!showCC)}>
                <Captions />
              </button>
            )}
            <button title={expanded ? 'Exit fullscreen' : 'Fullscreen'} onClick={full}>
              {expanded ? <Minimize /> : <Maximize />}
            </button>
          </div>
        </div>
        <aside>
          <section className="cue">
            <div className="sectionTitle">
              <h3>
                <Focus />
                {cue && time < cue.time - 0.05 ? 'Upcoming' : 'Observation'}{' '}
                {cue && (
                  <span>
                    {pad(active + 1)} / {pad(cues.length)}
                  </span>
                )}
              </h3>
              {cues.length > 1 && (
                <div className="arrows">
                  {[-1, 1].map((n) => (
                    <button
                      key={n}
                      title={n < 0 ? 'Previous observation' : 'Next observation'}
                      onClick={() => seek(cues[advance(active, n)].time)}
                    >
                      {n < 0 ? <ChevronLeft /> : <ChevronRight />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {cue ? (
              <>
                <button
                  className="cueName"
                  onClick={() => inspect(active)}
                  title="Inspect in slow motion"
                >
                  {cue.title}
                  <ZoomIn />
                </button>
                <p>{cue.detail}</p>
                <button className="timeLink" onClick={() => seek(cue.time)}>
                  <Play size={11} fill="currentColor" />
                  {stamp(cue.time, true)}
                </button>
              </>
            ) : (
              <>
                <strong>No distinct cues</strong>
                <p>Try a clear recording with one visible speaker and minimal background noise.</p>
              </>
            )}
          </section>
          <section className="voice">
            <div className="sectionTitle">
              <h3>
                <AudioLines />
                Voice pitch
              </h3>
              <small>Clip baseline</small>
            </div>
            <Gauge hz={current.hz} db={current.db} base={audio.base} />
          </section>
          <section className="tracking">
            <div className="sectionTitle">
              <h3>
                <ScanFace />
                Face tracking
              </h3>
              <small className={face ? 'found' : ''}>
                <i />
                {face ? 'Tracking' : trackingError || 'No face'}
              </small>
            </div>
            <div className="crops">
              {(['eyes', 'mouth'] as const).map((part) => (
                <button
                  key={part}
                  onClick={() => inspect(active, part)}
                  disabled={!face}
                  title={'Inspect ' + part}
                >
                  <div className={'crop ' + part}>
                    <canvas
                      width="480"
                      height="226"
                      ref={part === 'eyes' ? eyes : mouth}
                      className={face ? '' : 'hide'}
                    />
                    {!face && <Focus />}
                  </div>
                  <div className="cropLabel">
                    {part === 'eyes' ? 'Head tilt' : 'Mouth open'}
                    <b>
                      {face
                        ? part === 'eyes'
                          ? signed(Math.round(face.stats.tilt)) + '°'
                          : Math.round(face.stats.opening * 100) + '%'
                        : '—'}
                    </b>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>
      <Timeline review={review} time={time} active={active} seek={seek} inspect={inspect} />
      <footer>
        {!!cues.length && (
          <button className="guided" onClick={guidedPlay} aria-pressed={guided}>
            <Clapperboard />
            {guided ? 'Stop close-ups' : 'Play with close-ups'}
          </button>
        )}
        <button onClick={() => open('help')}>
          <CircleHelp />
          How it works
        </button>
        <button onClick={() => open('report')}>
          <FileText />
          View report
          <ArrowUpRight />
        </button>
      </footer>
      {panel && (
        <Modal key={panel} close={close} wide={panel === 'inspect'}>
          {panel === 'upload' && (
            <Upload
              done={select}
              initial={dropped}
              reset={example && !sample ? () => select(example!) : undefined}
            />
          )}
          {panel === 'help' && (
            <>
              <h2>How it works</h2>
              <p>
                Upload a short clip of one speaker. Play with close-ups restarts the video and pauses at
                each cue for a slow replay. Click a numbered marker to seek or a close-up to replay a
                moment at quarter speed. Use the arrow keys to move one second and Space to play or
                pause.
              </p>
              <h4>Voice pitch</h4>
              <p>
                The gauge compares the current estimated pitch with the median of voiced frames. Colored
                intervals mark levels below −40 dBFS for at least 0.25 seconds. Music, noise and other
                voices can change these readings.
              </p>
              <h4>Face tracking</h4>
              <p>
                MediaPipe tracks one face. Head tilt is the eye-line angle. Mouth opening is the gap
                between the lips as a percentage of the distance between the eyes. Both change with
                camera angle.
              </p>
              <h4>Analysis</h4>
              <p>
                Local mode samples facial changes, checks audio and uses Vosk for English captions when
                installed. Astra reviews the original video and audio for speech and context. Check
                automatic observations against the recording.
              </p>
              <p>{limit}</p>
              {sample && <a href={source} target="_blank" rel="noreferrer">
                Sample interview · TIME Studios <ExternalLink size={14} />
              </a>}
            </>
          )}
          {panel === 'report' && (
            <>
              <h3>Analysis report · {sample ? 'Saved Astra review' : engine}</h3>
              <h2 className="result">Inconclusive</h2>
              <p>{limit} Independent evidence is needed to verify a claim.</p>
              <h4>{review.name}</h4>
              <p>{review.summary}</p>
              {review.notes.map((n) => (
                <p key={n}>{n}</p>
              ))}
              {!!cues.length && (
                <div className="reportList">
                  {cues.map((c, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        close()
                        seek(c.time)
                      }}
                    >
                      <b>{stamp(c.time, true)}</b>
                      {c.title}
                      <Play size={14} />
                    </button>
                  ))}
                </div>
              )}
              <div className="reportActions">
                <button
                  className="primary"
                  onClick={() => {
                    close()
                    seek(0)
                    void video.current!.play()
                  }}
                >
                  <RotateCcw size={16} />
                  Replay
                </button>
                <button onClick={exportReport}>
                  <Download size={17} />
                  Export JSON
                </button>
              </div>
            </>
          )}
          {panel === 'inspect' && (
            <>
              <h3>Close-up {focus && pad(inspection + 1) + ' / ' + pad(cues.length)}</h3>
              <h2>{focus?.title || 'Frame inspection'}</h2>
              <div className="detailVideo">
                {trackingError && (
                  <p className="error">Face tracking is unavailable. Check WebGL support.</p>
                )}
                <canvas ref={closeup} width="1120" height="630" />
                <span>
                  {running ? '0.25×' : 'Freeze frame'} · {stamp(time, true)}
                </span>
              </div>
              <div className="detailControls">
                <button
                  onClick={() => {
                    auto(false)
                    guide(false)
                    slow()
                  }}
                >
                  {running ? <Pause /> : <Play />}
                  {running ? 'Pause' : 'Slow replay'}
                </button>
                {(['face', 'eyes', 'mouth'] as const).map((r) => (
                  <button
                    key={r}
                    disabled={!face}
                    aria-pressed={r === region}
                    onClick={() => {
                      auto(false)
                      guide(false)
                      setRegion(r)
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              {focus && (
                <p>
                  {focus.quote && <strong>“{focus.quote}” </strong>}
                  {focus.detail}
                </p>
              )}
              <div className="reportActions">
                <button className="primary" onClick={close}>
                  {automatic ? 'Skip close-up' : 'Back to interview'}
                </button>
                {cues.length > 1 && (
                  <button onClick={() => inspect(advance(inspection < 0 ? active : inspection, 1))}>
                    Next cue
                    <ChevronRight />
                  </button>
                )}
              </div>
            </>
          )}
        </Modal>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
