import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import sirv from 'sirv'
import { analyze } from './astra.mjs'

if (existsSync('.env')) process.loadEnvFile()
const port = Number(process.env.PORT || 5173)
const prod = process.argv.includes('--production')
const key = process.env.OPENAI_API_KEY
const web = prod
  ? sirv('dist', { single: true })
  : (
      await (
        await import('vite')
      ).createServer({
        server: { middlewareMode: true, hmr: { port: port + 1 } },
        worker: { format: 'es' },
      })
    ).middlewares
let busy = false
const limit = 100 * 1024 * 1024
const server = createServer(async (req, res) => {
  if (!req.url.startsWith('/api/')) return web(req, res)
  const send = (status, object) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(object))
  }
  if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host))
    return send(403, { error: 'Use localhost.' })
  if (req.url === '/api/status')
    return send(200, {
      astra: !!key,
      offline: existsSync((prod ? 'dist' : 'public') + '/speech/vosk.tar.gz'),
    })
  if (req.url !== '/api/analyze' || req.method !== 'POST')
    return send(404, { error: 'Unknown endpoint.' })
  if (req.headers.origin !== 'http://' + req.headers.host || req.headers['x-scope'] !== 'astra')
    return send(403, { error: 'Local requests only.' })
  if (!key) return send(503, { error: 'Set OPENAI_API_KEY in .env and restart to enable Astra.' })
  if (busy) return send(429, { error: 'Wait for the current analysis to finish.' })
  const type = req.headers['content-type']
  if (!['video/mp4', 'video/webm'].includes(type)) return send(415, { error: 'Choose MP4 or WebM.' })
  if (!(Number(req.headers['content-length']) <= limit))
    return send(413, { error: 'Choose a file up to 100 MB.' })
  busy = true
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  try {
    const data = []
    for await (const chunk of req) data.push(chunk)
    const question = decodeURIComponent(req.headers['x-question'] || '').slice(0, 300)
    const result = await analyze(
      key,
      new Blob(data, { type }),
      question,
      AbortSignal.any([controller.signal, AbortSignal.timeout(300000)]),
    )
    send(200, result)
  } catch (err) {
    send(502, {
      error: err.publicMessage || 'Astra could not finish. Try a shorter clip or run locally.',
    })
  } finally {
    busy = false
  }
})
server.listen(port, '127.0.0.1', () => console.log('Interview Scope  http://localhost:' + port))
