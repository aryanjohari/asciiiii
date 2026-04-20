# asciiiii

Terminal-style **CLI face** for streamed chat: voice in (Web Speech API STT) with a fixed **1.5s** silence end-of-utterance, mock SSE from `POST /api/chat`, automatic TTS (`speechSynthesis`) after each reply, and **FIGlet “Banner”** block ASCII art (via [`figlet`](https://www.npmjs.com/package/figlet)) drawn full-screen on black. While you dictate, interim text is re-rendered as banner art; streamed assistant tokens update the same art with debounced FIGlet passes and **GSAP** line reveals.

## Prerequisites

- **Node.js** 20+ recommended (matches Next.js / ESLint engine ranges).
- **Browser**: Speech recognition works best in **Chromium** (Chrome, Edge, Brave). Safari and Firefox support differs; treat this UI as Chromium-first for v1.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Allow the microphone when prompted.

### Scripts

| Command       | Purpose              |
| ------------- | -------------------- |
| `npm run dev` | Next.js dev server   |
| `npm run build` | Production build   |
| `npm run start` | Start production   |
| `npm run lint`  | ESLint             |

## Environment

| Variable          | Values      | Description |
| ----------------- | ----------- | ----------- |
| `CHAT_BACKEND`    | `mock` (default), `cli` | `mock` streams tokenized text with delays. `cli` returns a placeholder error event until you wire a real adapter in [`lib/chat-backend.ts`](lib/chat-backend.ts). |

Example:

```bash
CHAT_BACKEND=mock npm run dev
```

## How the flow works

1. Click **Listen** — STT runs with continuous recognition.
2. Speak your question; when you pause for **~1.5s**, the utterance is committed and sent to **`POST /api/chat`** as JSON `{ "message": "..." }`.
3. While the request is in flight and the response streams, **recognition is not running** (no mic capture for a new question).
4. Tokens arrive as **SSE** slowly (mock ~0.5–0.9s between tokens in [`lib/chat-backend.ts`](lib/chat-backend.ts)). The transcript is converted to **Banner** ASCII art ([`public/fonts/Banner.flf`](public/fonts/Banner.flf)). **Banner letters are many lines tall** — all rows are stacked in the DOM, then revealed top-to-bottom with a stagger ([`lib/ascii-playback.ts`](lib/ascii-playback.ts)) so whole glyphs form instead of a single scanline at a time.
5. **TTS** reads the concatenated assistant text automatically after the stream when the browser supports `speechSynthesis`.
6. **End conversation** aborts the mic, cancels in-flight fetch and speech, and clears the screen.

The silence window is fixed in code (`SILENCE_MS` in [`components/TerminalFace.tsx`](components/TerminalFace.tsx)); there is no settings UI.

## Manual test checklist

- [ ] Mock stream: question appears echoed in the streamed body; filler text follows.
- [ ] Silence commit: pause after speaking and confirm the request fires without pressing Send.
- [ ] Mic off during reply: recognition should not restart until **Listen** is available again (idle after stream and TTS).
- [ ] `CHAT_BACKEND=cli`: stream shows an error event in the UI (placeholder until CLI is integrated).

## Project layout

| Path | Role |
| ---- | ---- |
| [`app/api/chat/route.ts`](app/api/chat/route.ts) | SSE chat endpoint; selects mock vs CLI placeholder. |
| [`lib/chat-backend.ts`](lib/chat-backend.ts) | Mock stream + CLI placeholder; swap in a real CLI/bridge later. |
| [`lib/voice/VoiceInputController.ts`](lib/voice/VoiceInputController.ts) | STT + silence end detection. |
| [`lib/voice/VoiceOutputController.ts`](lib/voice/VoiceOutputController.ts) | TTS queue over `speechSynthesis`. |
| [`lib/sse-client.ts`](lib/sse-client.ts) | Browser SSE parser for `fetch` bodies. |
| [`components/TerminalFace.tsx`](components/TerminalFace.tsx) | UI, phase state machine, FIGlet + GSAP line reveals. |
| [`lib/figlet-art.ts`](lib/figlet-art.ts) | Loads Banner from `/fonts`, renders text to ASCII art. |

## Future: real CLI

Keep the same SSE framing from [`lib/chat-backend.ts`](lib/chat-backend.ts) and [`app/api/chat/route.ts`](app/api/chat/route.ts) so the client stays unchanged when you spawn a process or connect to a bridge.
