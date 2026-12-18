import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../astra.mjs'

for (const fails of [false, true]) {
  test(
    'Astra uses hosted video and requests deletion on ' + (fails ? 'failure' : 'success'),
    async () => {
      const calls = []
      const expected = { summary: 'Example', cues: [], captions: [] }
      const mock = async (url, options) => {
        const { method, body } = options
        calls.push([url, method])
        if (method === 'DELETE') return Response.json({ deleted: true })
        if (url.endsWith('/files')) {
          assert.equal(body.get('purpose'), 'user_data')
          assert.equal(body.get('expires_after[seconds]'), '3600')
          return Response.json({ id: 'file-123' })
        }
        const data = JSON.parse(body)
        assert.equal(data.input[0].content[0].file_id, 'file-123')
        assert.equal(data.tools[0].type, 'video_read')
        assert.equal(data.model, 'gpt-6.3-astra')
        assert.equal(data.store, false)
        if (fails) return new Response(null, { status: 401 })
        return Response.json({
          output: [{ content: [{ type: 'output_text', text: JSON.stringify(expected) }] }],
        })
      }
      const pending = analyze(
        'test',
        new Blob(['test'], { type: 'video/mp4' }),
        'Topic',
        new AbortController().signal,
        mock,
      )
      if (fails) await assert.rejects(pending)
      else assert.deepEqual(await pending, expected)
      assert.deepEqual(calls.at(-1), ['https://api.openai.com/v1/files/file-123', 'DELETE'])
    },
  )
}
