# Interview Scope

Interview Scope lets you review an interview in your browser. It marks moments like a pause, a pitch change or a repeated phrase on a timeline. Click a marker to replay that part of the recording and check the observation against what the speaker said.

**Can it tell if someone is lying?** The report always says **Inconclusive**. A change in delivery can have many explanations. The app provides no probability of lying and does not verify claims.

## Quick start

Install [Node.js](https://nodejs.org/) 22.18 or newer and use Chrome with WebGL enabled. You can try the app without an API key.

```sh
git clone https://github.com/jimclydegm/LieDetectorAstra6.3.git
cd LieDetectorAstra6.3
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The first install downloads about 43 MB of face and speech models and verifies their SHA-256 checksums. If a download fails, check your connection and run `npm run prepare` again.

## Try a recording

1. Drop a video onto the page or click **Browse files**. Bring your own clip. The repository includes no interview footage or saved reports.
2. Choose **On device** and click **Analyze video**. For a first test, try 20–30 seconds of one person speaking clearly with their face in view.
3. Play the clip and select a timestamp to inspect the speaker’s delivery. Use **Play with close-ups** for a guided replay when cues are available.
4. Click **Inconclusive** to open the report. You can download it as JSON. The export includes the captions and observations, so treat it as private if the recording is sensitive.

Clips can be up to **5 minutes and 100 MiB**. MP4 with H.264 video and AAC audio works well in Chrome. WebM is also supported. MOV works only on device and depends on browser codec support.

## How analysis works

| Mode | What it does | Where the video goes |
| --- | --- | --- |
| **On device** | MediaPipe samples facial movements. Pitchy measures voice pitch. Vosk generates English captions, which the app checks for repeated words. | The recording stays in your browser. No API charges apply. |
| **GPT-6.3 Astra** | The server requests a summary, timestamped captions and up to five observations using the recording and your optional interview question. The browser still measures audio and tracks the face during playback. | The local server sends the video and question to OpenAI. Each new analysis uses your API project’s credits. Replaying a completed review makes no new API request. |

The pitch gauge compares the current voice pitch with the median pitch of voiced segments in the same clip. The app flags quiet intervals of at least 250 milliseconds. Multiple speakers, music and edits can distort these measurements. Check captions and quotes against the recording before citing them.

## Optional Astra setup

Use this mode only with footage you have permission to share. Your API project needs access to `gpt-6.3-astra` and the `video_read` tool.

1. Stop the server. If you don't already have a `.env` file, copy the template with `cp .env.example .env`.
2. Open `.env` in a local editor. Put your own key after `OPENAI_API_KEY=` and save the file. Keep the key out of `.env.example`, browser code and Git.
3. Run `npm run dev` again. Choose **GPT-6.3 Astra**, select an MP4 or WebM file, and optionally enter the interview question. Check the selected mode before clicking **Analyze video**. Astra is selected by default when the server has a key.

If Astra is disabled, check [the server status](http://localhost:5173/api/status). The `astra` field only indicates whether a key is configured. It cannot confirm model access or available credit.

The Node server uploads the clip via the Files API and calls the Responses API with `store: false`. It requests deletion of the uploaded file after success or failure and sets a one-hour file expiry as a fallback. See [astra.mjs](astra.mjs) for the request and cleanup logic.

The server listens on the loopback interface for personal use. Keep it local. It has no user authentication or per-user spending controls.

## Development

- `npm test` runs the signal-processing tests and checks the Astra request and cleanup logic with mocked API responses.
- `node tests/browser.mjs` runs Playwright checks against the running app using installed Chrome. Set `TEST_VIDEO` to a local video path to exercise on-device analysis and JSON export. The test blocks Astra requests.
- `npm run build` type-checks the source and builds the app. Stop the development server and run `npm start` to serve the build locally.

The React interface lives in [src/main.tsx](src/main.tsx). [src/analyze.ts](src/analyze.ts) coordinates the two analysis modes, [src/metrics.ts](src/metrics.ts) computes the audio metrics and observations, and [server.mjs](server.mjs) handles local API requests.

## Credits and license

The interface was inspired by [Kōda’s demo](https://x.com/aimikoda/status/2131560823101546625). [prepare.mjs](prepare.mjs) installs the [MediaPipe Face Landmarker](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) and [Vosk small English 0.15](https://alphacephei.com/vosk/models) from Alpha Cephei. The UI uses Lucide icons and Inter and IBM Plex Mono via Fontsource.

The source code is available under the [Apache License 2.0](LICENSE). Third-party models, fonts and libraries retain their own licenses.
