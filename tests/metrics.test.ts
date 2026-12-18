import test from 'node:test'
import assert from 'node:assert/strict'
import { measure, rate, observations, repetitions, stamp, atTime } from '../src/metrics.ts'

test('estimates voiced pitch and isolates a quiet gap', () => {
  const sound = Float32Array.from({ length: rate * 2 }, (_, i) => {
    const t = i / rate
    return t > 0.7 && t < 1 ? 0 : Math.sin(2 * Math.PI * t * (t > 1.5 ? 200 : 130)) * 0.3
  })
  const metrics = measure(sound)
  assert.equal(metrics.base, 130)
  assert.equal(atTime(metrics, 1.8).hz, 200)
  assert.equal(metrics.quiet.length, 1)
  assert.equal(
    observations(metrics, [], [], 2).some((c) => c.kind === 'pitch'),
    true,
  )
})

test('silence yields neither voice readings nor invented observations', () => {
  const metrics = measure(new Float32Array(16000))
  assert.equal(metrics.base, 0)
  assert.deepEqual(observations(metrics, [], [], 1), [])
  assert.equal(stamp(65.37, true), '01:05.37')
})

test('checks repetitions with punctuation, spacing and timestamps', () => {
  const words = 'You could, you could, you could have a plan'
    .split(' ')
    .map((text, i) => ({ text, start: i / 4, end: (i + 1) / 4 }))
  const [cue] = repetitions(words)
  assert.equal(cue.quote, 'you could')
  assert.match(cue.detail, /3 times/)
  assert.equal(cue.time, 0)
  assert.equal(
    repetitions([
      { start: 0, end: 1, text: 'Yes' },
      { start: 6, end: 7, text: 'yes' },
    ]).length,
    0,
  )
})
