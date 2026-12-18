import type { Review, Speech } from './metrics'

// A private demo can include a recording and its saved review. A clean checkout
// starts at the uploader and does not need these files or a paid API request.
const saved = import.meta.glob<Speech>('../astra-review.json', { eager: true, import: 'default' })[
  '../astra-review.json'
]
const audio = import.meta.glob<Review['audio']>('./audio.json', { eager: true, import: 'default' })[
  './audio.json'
]
export const example: Review | undefined = saved && audio ? {
  engine: 'Astra',
  name: 'Should AI companies merge?',
  url: '/interview.mp4',
  duration: 47.005,
  audio,
  notes: ['Saved GPT-6.3 Astra review. Captions and quotes are approximate. Check them against the audio.'],
  summary: saved.summary,
  captions: saved.captions,
  cues: saved.cues,
} : undefined
