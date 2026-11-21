# Turn on Vaak's optional server features

Vaak works with none of this. Recordings, transcripts, and keys stay in the browser. The steps below are only for the features that need an account somewhere else. You pay those companies directly. This repository does not create the accounts.

## What works with zero setup

- Microphone and file transcription in the browser, or with a key you paste for Groq, OpenAI, Gemini, AssemblyAI, or Deepgram.
- Speaker names. AssemblyAI, Deepgram, and Gemini can label real voices when you add their key. Otherwise the split is marked approximate.
- Live text every few seconds when a cloud key is saved.
- Search, ask, notes, exports, encrypted backup.
- On the Android app, microphone recording and, on Android 10+, playback-audio capture. The file stays on the phone until you transcribe it.

## Supabase, for accounts, sync, sharing, and the bot helper

1. Create a free Supabase project.
2. In the SQL editor, run `supabase/migrations/202611210001_vaak_cloud.sql`.
3. Create a private Storage bucket named `vaak-audio`.
4. Authentication: enable Email and Google. Set the site URL to `https://waxen-arbor-9wgb.here.now`.
5. Rebuild the site with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Do not put the service role key in the web build.
6. Deploy the functions in `supabase/functions` (`recall-bot`, `recall-status`, `hosted-transcribe`).

Private synced meetings should be encrypted in the browser before upload (the backup code is the same AES-GCM). Meetings you mark shared are readable by workspace members and by whoever operates the Supabase project. That is access control, not end-to-end encryption. Say so to teammates.

Cost: Supabase's free tier covers a small team. Past that, their published database and storage prices apply.

## Recall.ai bot

1. Create a Recall.ai account and copy an API key into Vaak Settings. Pick the region that matches the key (US West, EU Central, or Asia Pacific).
2. Either let the browser call Recall directly, or deploy `recall-bot` and `recall-status` so the call is not blocked by the browser.
3. Paste a Zoom, Meet, or Teams link and send the bot. When the call ends, import the transcript. The recording and transcript live at Recall under your key.

Cost: Recall bills per recording minute. Check their current price before a long meeting.

## Hosted transcription (your keys, their quota)

Off unless you set `GROQ_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` on the `hosted-transcribe` function and rebuild the site with `VITE_HOSTED_MODE=true`.

Each signed-in user gets 8 requests per UTC day on the free plan. A row with `plan = 'pro'` skips that cap. Nothing in the app charges a card. You would add that later by setting the plan yourself after payment.

The audio goes from the phone to your function, then to Groq with your key. Tell people that in the privacy page, which already describes it.

## Android

Build a release bundle. Sign it with the original upload key (`io.voxarc.vaak`). Do not make a new keystore. The Play declarations are listed in `play/declarations-1.2.0.txt`.
