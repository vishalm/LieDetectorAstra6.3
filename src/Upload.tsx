import { useEffect, useRef, useState } from 'react'
import { UploadCloud, FileVideo, LoaderCircle, Cpu, Sparkles, Check } from 'lucide-react'
import { getStatus, analyze, type Mode } from './analyze'
import type { Review } from './metrics'

export function Upload({
  done,
  initial,
  reset,
}: {
  done: (r: Review) => void
  initial?: File
  reset?: () => void
}) {
  const [status, setStatus] = useState({ astra: false, offline: false })
  const [mode, setMode] = useState<Mode>('Local')
  const [file, setFile] = useState(initial)
  const [question, setQuestion] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [drag, setDrag] = useState(false)
  const cancel = useRef<AbortController | null>(null)
  useEffect(() => {
    getStatus()
      .then((s) => {
        setStatus(s)
        if (s.astra) setMode('Astra')
      })
      .catch(() => {})
    return () => cancel.current?.abort()
  }, [])
  const select = (f?: File) => {
    if (f) {
      setFile(f)
      setError('')
    }
  }
  async function start() {
    if (!file || progress) return
    setError('')
    const job = (cancel.current = new AbortController())
    try {
      const result = await analyze(file, question, mode, job.signal, setProgress)
      if (!job.signal.aborted) done(result)
    } catch (e) {
      if (!job.signal.aborted)
        setError(e instanceof Error ? e.message : 'Could not read this recording.')
    } finally {
      setProgress('')
    }
  }
  return (
    <>
      <h2>Analyze a video</h2>
      <fieldset disabled={!!progress}>
        <label
          className={'drop ' + (drag ? 'drag' : '')}
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setDrag(false)
            if (!progress) select(e.dataTransfer.files[0])
          }}
        >
          {file ? <FileVideo /> : <UploadCloud />}
          <strong>{file ? file.name : 'Drop a video here or browse files'}</strong>
          <small>
            {file
              ? (file.size / 1048576).toFixed(1) + ' MB · Click to change'
              : 'MP4, WebM or MOV · Up to 100 MB and 5 minutes'}
          </small>
          <input
            aria-label="Choose video"
            type="file"
            accept=".mp4,.mov,.webm"
            onChange={(e) => select(e.target.files?.[0])}
          />
        </label>
        <label className="field">
          {mode === 'Local' ? 'Clip title' : 'Interview question'} <small>(optional)</small>
          <input
            type="text"
            value={question}
            maxLength={160}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={mode === 'Local' ? 'Interview title' : 'What is the speaker’s position?'}
          />
        </label>
        <div className="modes">
          {(['Local', 'Astra'] as const).map((m) => (
            <button
              key={m}
              disabled={m === 'Astra' && !status.astra}
              aria-pressed={m === mode}
              onClick={() => {
                setMode(m)
                setError('')
              }}
            >
              {m === 'Local' ? <Cpu /> : <Sparkles />}
              {m === 'Local' ? 'On device' : 'GPT-6.3 Astra'}
              {mode === m && <Check size={16} />}
            </button>
          ))}
        </div>
        <p>
          {mode === 'Astra'
            ? 'Sends your MP4 or WebM and question to OpenAI for analysis. API charges apply. The app requests file deletion after review.'
            : 'Your clip stays in this browser. Includes face tracking, pitch and pauses' +
              (status.offline
                ? ', plus automatic English captions and repeated words.'
                : '. Local caption model unavailable.')}
        </p>
        {!status.astra && <small>Set OPENAI_API_KEY in .env and restart to enable Astra.</small>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="primary analyze" disabled={!file || !!progress} onClick={start}>
        {progress ? (
          <>
            <LoaderCircle className="spin" />
            {progress}
          </>
        ) : (
          <>Analyze video</>
        )}
      </button>
      {progress ? (
        <button className="text" onClick={() => cancel.current?.abort()}>
          Cancel analysis
        </button>
      ) : (
        reset && (
          <button className="text" onClick={reset}>
            Load example interview
          </button>
        )
      )}
    </>
  )
}
