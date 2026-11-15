# Vaak

Vaak turns spoken English, Hindi, and Tamil into an English transcript. English is written down as spoken. Hindi and Tamil are translated into English, and the original-language wording is kept beside that translation. Mixed Hinglish and Tanglish are handled on a best-effort basis.

Everything in the default mode runs in the browser. There is no server and no API key. Audio is not uploaded.

## Why this approach

[Whisper](https://github.com/openai/whisper) Small, quantized to 8-bit, is the accuracy-to-size point that still fits a static site:

- One multilingual model covers English, Hindi, and Tamil.
- Its **translate** task is trained to emit English, so Hindi and Tamil do not need a second translation model.
- A separate **transcribe** pass keeps the original wording.
- The model is loaded with [Transformers.js](https://huggingface.co/docs/transformers.js) (`onnx-community/whisper-small`, dtype `q8`) inside a web worker, so the page stays responsive. Weights download from Hugging Face on first use (240 MB) and stay in the browser cache.
- Transformers.js still assumes English when you omit `language`. Vaak runs one decoder step over Whisper's language tokens and uses that label, with a manual override for English, Hindi, or Tamil.

Tiny and Base are in Settings for a faster download, at a clear cost to Hindi and Tamil.

OpenAI is optional. Paste your own key in Settings and Vaak calls `whisper-1`, which is the OpenAI model that both returns timestamped segments and translates speech to English. The key lives in `localStorage` and is sent only to `api.openai.com`. Nothing is hardcoded.

Tamil in particular is the weak spot of Whisper Small. The OpenAI path is there for clips where the local model is not good enough. Sarvam and Google Speech are strong on Indian languages too; they are not wired in, so the app stays one static site plus one optional key.

## Run it locally

Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4738](http://127.0.0.1:4738).

The microphone needs a secure context. `localhost` counts. File upload works without a mic: mp3, wav, m4a, webm, and ogg. The page also has short English, Hindi, Tamil, and Hinglish samples.

```bash
npm test              # transcript export, captions, and code-mix checks
npm run build         # static site in dist/
npm run preview       # serve dist/ on port 4738
npm run check:samples # run Whisper Small on the sample clips (downloads the model)
```

`check:samples` needs `ffmpeg` and network access to Hugging Face. Pass `tiny` or `base` to try a smaller model: `npm run check:samples -- tiny`.

## Deploy

`npm run build` writes a static `dist/` folder. Publish that directory on any static host: Cloudflare Pages, Netlify, GitHub Pages, S3, or nginx. Asset paths are relative, so a project subpath works.

No custom headers are required. The ONNX Runtime WASM runtime is bundled into the build (about 26 MB) so the site does not depend on a third-party WASM CDN. The Whisper weights themselves are still fetched from `huggingface.co` the first time someone transcribes, then cached in the browser.

Microphone capture needs HTTPS in production.

## Expert briefing

After each English transcript, Vaak can write a short briefing: at most three summary bullets, a one-line tech decoder (term, plain meaning, why it matters here), crisp to-dos with owners and resolved dates, and a rating out of 10. "No deadline stated" is used when the speaker gave none.

That step needs a key in Settings. Groq is the recommended provider (`openai/gpt-oss-120b` for the briefing, `whisper-large-v3` for speech). OpenAI (`gpt-6-astra`) and Gemini are alternatives. Keys stay in local storage. With no key, transcription still runs in the browser and the briefing panel explains that a key is required. Preview a sample report from the empty state.

Groq audio calls go to `https://api.groq.com/openai/v1`. The API allows browser CORS. Recordings are cut into about 10-minute parts so each upload stays under 25 MB. A failed part is retried once. A 429 waits, using Retry-After when Groq sends it, then tries again. OpenAI uses the same split. Gemini sends each part inline, or through the Files API when a part is large. A long transcript is summarised in pieces, then merged into the same short briefing.

## Meetings

Every recording and upload is saved in this browser (IndexedDB): title, date, duration, language, tags, and folder. Search runs across transcripts. Open a meeting to play audio against the timestamped transcript, edit a line, rename approximate speakers, highlight a line, and bookmark a moment while recording.

Notes cover a short summary, outline, action items, and key questions, then the expert layer: tech explained in plain words, to-dos, and a rating out of 10. Ask a question about one meeting or all of them; answers cite timestamps. The view can switch among English, Hindi, Tamil, and the original transcript. Hindi and Tamil for your own meetings use the same key as the briefing.

Export TXT, Markdown, DOCX, SRT, or PDF (print), copy, or use the phone share sheet. The production build is a static PWA (manifest and service worker).

With a Groq, OpenAI, or Gemini key, about every 30 seconds of a recording is transcribed while you are still talking. A full pass still runs after you stop. In-browser Whisper does not attempt that live pass.

## Using it

1. Leave language on Auto, or set English, हिन्दी, or தமிழ்.
2. Record, drop a file, or pick a sample. With a Groq key, speech uses Whisper Large v3.
3. Read the detected language, the English transcript, and the original when it differs.
4. Read the briefing, copy a section, or download Markdown / save PDF.
5. Copy either text, or download `.txt` and timestamped `.srt`.

The first browser run downloads the model before the first words appear. Later runs in the same browser skip that download. Cancel stops an in-flight job.

## Limits

- Whisper Small's Tamil is usable on clear speech and weaker on fast speech, names, and noise. Hindi is generally better. English is the strongest of the three.
- Hinglish and Tanglish depend on a language-token guess plus a small list of common Roman-script words. Code-switching mid-sentence can still come out mixed.
- Recordings stop at 60:00 and keep the audio. Uploads longer than 60 minutes are refused. Files over 200 MB are refused.
- Hosted speech (Groq, OpenAI) still rejects a single upload over 25 MB. Vaak splits those into about 10 minutes of 16 kHz mono WAV, or keeps the compressed recording parts when they are already under the cap.
- In-browser Whisper walks the hour in 30-second windows. It is much slower than realtime on a phone, and a long Hindi or Tamil clip loads the model twice (original, then English). Keep the tab in front while recording. Wake Lock is used where the browser allows it.
- There is no live partial transcript during the hour. Transcription starts after you stop.
- Long silences can make Whisper repeat a phrase. Vaak collapses obvious loops, not all of them.
- There is no speaker diarization and no word-level timing.
- m4a/aac playback depends on the browser's decoder. WAV and MP3 are the safe formats.
- The OpenAI key is visible to scripts on this origin. Use a key you can revoke, and do not open the app on a site you do not trust.
- This is not a certified transcription or translation service.
