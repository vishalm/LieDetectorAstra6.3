import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision'
import { clamp, signed } from './metrics'
import type { Scan } from './metrics'

let model: Promise<FaceLandmarker> | undefined
export function loadFace() {
  return (model ??= FilesetResolver.forVisionTasks('/wasm').then((base) =>
    FaceLandmarker.createFromOptions(base, {
      baseOptions: { modelAssetPath: '/face_landmarker.task' },
      runningMode: 'IMAGE',
      numFaces: 1,
      minFaceDetectionConfidence: 0.42,
    }),
  ))
}
type Point = { x: number; y: number }
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const patch = document.createElement('canvas')
export function track(detector: FaceLandmarker, video: HTMLVideoElement) {
  const { videoWidth: w, videoHeight: h } = video
  let landmarks = detector.detect(video).faceLandmarks[0]
  let x = 0,
    y = 0,
    width = w,
    height = h
  // Retry smaller fields of view for a distant face in a wide interview shot.
  if (!landmarks && w > h * 1.3) {
    width = height = h
    patch.width = patch.height = Math.min(512, h)
    for (const edge of [w - h, 0]) {
      x = edge
      patch.getContext('2d')!.drawImage(video, x, 0, h, h, 0, 0, patch.width, patch.height)
      landmarks = detector.detect(patch).faceLandmarks[0]
      if (landmarks) break
    }
  }
  if (!landmarks) return null
  const points = landmarks.map((p) => ({ x: x + p.x * width, y: y + p.y * height }))
  const left = mid(points[33], points[133]),
    right = mid(points[362], points[263])
  const eyes = mid(left, right),
    mouth = mid(points[13], points[14])
  const unit = distance(left, right)
  const stats: Scan = {
    time: video.currentTime,
    tilt: (Math.atan2(right.y - left.y, right.x - left.x) * 180) / Math.PI,
    opening: distance(points[13], points[14]) / unit,
    brow: (distance(points[105], left) + distance(points[334], right)) / (2 * unit),
  }
  return { points, left, right, eyes, mouth, unit, stats, w, h }
}
export type Face = NonNullable<ReturnType<typeof track>>
const aqua = '#64f6ea',
  lime = '#d3ff58',
  peach = '#ffb28c'
type Ctx = CanvasRenderingContext2D
function line(ctx: Ctx, color: string, pts: Point[], dots = false, width = 1.6) {
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.beginPath()
  for (const p of pts) ctx.lineTo(p.x, p.y)
  ctx.stroke()
  if (dots)
    for (const p of pts) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, width * 1.8, 0, 2 * Math.PI)
      ctx.fillStyle = color
      ctx.fill()
      ctx.strokeStyle = '#102023'
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
}
function bracket(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  s: number,
  color: string,
  width: number,
) {
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const a = x + (i * w) / 2,
        b = y + (j * h) / 2
      line(
        ctx,
        color,
        [
          { x: a - i * s, y: b },
          { x: a, y: b },
          { x: a, y: b - j * s },
        ],
        false,
        width,
      )
    }
}
function contours(ctx: Ctx, face: Face, region: 'eyes' | 'mouth', size: number) {
  const path = (indices: number[], color: string) =>
    line(
      ctx,
      color,
      indices.map((i) => face.points[i]),
      true,
      size,
    )
  if (region === 'eyes') {
    line(ctx, aqua, [face.left, face.right], true, size * 1.5)
    path([70, 63, 105, 66, 107], aqua)
    path([336, 296, 334, 293, 300], aqua)
  } else path([61, 40, 37, 0, 267, 270, 291, 321, 314, 17, 84, 91, 61], peach)
}

export function drawCrop(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  face: Face,
  region: 'eyes' | 'mouth' | 'face',
) {
  const ctx = canvas.getContext('2d')!
  const c = region === 'face' ? mid(face.eyes, face.mouth) : face[region]
  const width = Math.min(face.w, face.unit * (region === 'eyes' ? 2.52 : region === 'mouth' ? 2 : 4.25))
  const height = (width * canvas.height) / canvas.width
  const x = clamp(c.x - width / 2, 0, face.w - width),
    y = clamp(c.y - height / 2, 0, face.h - height)
  ctx.drawImage(video, x, y, width, height, 0, 0, canvas.width, canvas.height)
  ctx.save()
  const scale = canvas.width / width
  ctx.scale(scale, scale)
  ctx.translate(-x, -y)
  if (region !== 'face') contours(ctx, face, region, (canvas.width > 600 ? 2.8 : 2.1) / scale)
  ctx.restore()
}

export function drawOverlay(canvas: HTMLCanvasElement, f: Face) {
  const ctx = canvas.getContext('2d')!
  const { w, h, left, right, eyes, mouth, points, unit, stats } = f
  const scale = Math.max(w, h * 1.35) / 1280
  const size = clamp(unit, 55 * scale, Math.min(w, h) * 0.33)
  const top = Math.min(points[10].y - size * 0.56, eyes.y - size * 1.52)
  const bottom = points[152].y + size * 0.34
  const center = mid(points[234], points[454]).x
  ctx.save()
  ctx.shadowColor = '#02090a99'
  ctx.shadowBlur = 3 * scale
  bracket(
    ctx,
    center,
    (top + bottom) / 2,
    Math.max(size * 2.94, distance(points[234], points[454]) * 1.25),
    bottom - top,
    23 * scale,
    lime,
    2.5 * scale,
  )
  const side = eyes.x > w * 0.45 ? -1 : 1
  function callout(anchor: Point, dy: number, color: string, text: string) {
    ctx.font = '600 ' + Math.round(18 * scale) + 'px "IBM Plex Mono", monospace'
    const bw = ctx.measureText(text).width + 28 * scale,
      bh = 36 * scale
    const x = clamp(center + side * (size * 1.95 + 54 * scale), bw / 2 + 10, w - bw / 2 - 10)
    const y = clamp(anchor.y + dy * size, bh, h - bh)
    const end = x - (side * bw) / 2
    line(
      ctx,
      color,
      [anchor, { x: anchor.x + side * 0.77 * size, y }, { x: end, y }],
      false,
      1.65 * scale,
    )
    ctx.fillStyle = 'rgba(5,15,18,.93)'
    ctx.beginPath()
    ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 5 * scale)
    ctx.fill()
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, x, y)
  }
  callout(side < 0 ? left : right, -0.68, aqua, signed(Math.round(stats.tilt)) + '°')
  line(ctx, aqua, [left, right], true, 2.65 * scale)
  callout(points[side < 0 ? 61 : 291], 0.51, peach, 'MOUTH')
  bracket(
    ctx,
    mouth.x,
    mouth.y,
    distance(points[61], points[291]) + size * 0.45,
    Math.max(size * 0.61, distance(points[0], points[17]) * 1.35),
    8 * scale,
    peach,
    1.6 * scale,
  )
  line(ctx, peach, [points[61], points[291]], true, 1.7 * scale)
  ctx.restore()
}
