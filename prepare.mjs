import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/wasm', { recursive: true })

// Keep the models out of git. Downloads are verified before being served locally.
const assets = [
  {
    path: 'public/face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  },
  {
    path: 'public/speech/vosk.tar.gz',
    url: 'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz',
    sha256: 'f0b24bb92a48ca575b6a96500d6b543f0f079c573dfe85bbe16001fc0404e1d8',
    // Existing installations may have the same model repackaged locally.
    alternative: '5de5a72e290d864dc5bc820ebc823e427b1f9953974f219699dde27b28b5cb30',
  },
]

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function prepare({ path, url, sha256, alternative }) {
  if (existsSync(path)) {
    const digest = hash(readFileSync(path))
    if (digest === sha256 || digest === alternative) return
    throw new Error(`Unexpected contents at ${path}. Move it aside and run npm run prepare again.`)
  }
  console.log(`Downloading ${path}`)
  const res = await fetch(url, { signal: AbortSignal.timeout(180000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${path}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (hash(bytes) !== sha256) throw new Error(`Checksum mismatch for ${path}`)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes, { flag: 'wx' })
}

await Promise.all(assets.map(prepare))
