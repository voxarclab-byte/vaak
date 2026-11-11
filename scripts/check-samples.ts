import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { env } from '@huggingface/transformers'
import { transcribeClip } from '../src/lib/whisper.ts'
import type { BrowserModelId, LanguageChoice } from '../src/lib/types.ts'

env.allowLocalModels = false
env.cacheDir = fileURLToPath(new URL('../.cache/', import.meta.url))

const model = (process.argv[2] ?? 'small') as BrowserModelId
if (!['tiny', 'base', 'small'].includes(model)) {
  throw new Error('Usage: tsx scripts/check-samples.ts [tiny|base|small]')
}

const root = fileURLToPath(new URL('..', import.meta.url))

const samples: Array<{
  id: string
  file: string
  expectLanguage: string[]
  english: RegExp
  referenceOriginal: string
  referenceEnglish: string
}> = [
  {
    id: 'english',
    file: 'public/samples/english.mp3',
    expectLanguage: ['en'],
    english: /madurai/i,
    referenceOriginal:
      'Good morning. The train to Madurai leaves at seven thirty. Please carry your ticket and a bottle of water.',
    referenceEnglish:
      'Good morning. The train to Madurai leaves at seven thirty. Please carry your ticket and a bottle of water.',
  },
  {
    id: 'hindi',
    file: 'public/samples/hindi.mp3',
    expectLanguage: ['hi'],
    english: /train|madurai|water|ticket|seven|7:30|7\.30/i,
    referenceOriginal:
      'सुप्रभात। मदुरै जाने वाली ट्रेन साढ़े सात बजे निकलेगी। कृपया अपना टिकट और पानी की बोतल साथ ले जाएं।',
    referenceEnglish:
      'Good morning. The train to Madurai leaves at half past seven. Please bring your ticket and a bottle of water.',
  },
  {
    id: 'tamil',
    file: 'public/samples/tamil.mp3',
    expectLanguage: ['ta'],
    english: /train|madurai|water|ticket|seven|7:30|7\.30|morning/i,
    referenceOriginal:
      'காலை வணக்கம். மதுரைக்குச் செல்லும் ரயில் ஏழரை மணிக்குப் புறப்படும். தயவுசெய்து உங்கள் பயணச்சீட்டையும் ஒரு தண்ணீர் பாட்டிலையும் எடுத்துச் செல்லுங்கள்.',
    referenceEnglish:
      'Good morning. The train to Madurai leaves at half past seven. Please take your ticket and a bottle of water.',
  },
  {
    id: 'hinglish',
    file: 'public/samples/hinglish.mp3',
    expectLanguage: ['hi', 'en'],
    english: /meeting|slide|five|5|demo/i,
    referenceOriginal: 'Kal ka demo meeting five PM pe hai. Please slides ready rakhna.',
    referenceEnglish: 'The demo meeting is at five PM tomorrow. Please keep the slides ready.',
  },
]

function decode(file: string): Float32Array {
  const result = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-acodec', 'pcm_f32le', 'pipe:1'],
    { maxBuffer: 32 * 1024 * 1024 },
  )
  if (result.status !== 0) {
    throw new Error(result.stderr.toString() || `ffmpeg failed for ${file}`)
  }
  const bytes = result.stdout
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return new Float32Array(copy)
}

const report = []
for (const sample of samples) {
  const pcm = decode(`${root}${sample.file}`)
  const started = Date.now()
  let detected = ''
  const transcript = await transcribeClip(
    model,
    pcm,
    'auto' satisfies LanguageChoice,
    (status) => {
      if (status.progress == null || status.progress === 100) console.log(`  ${sample.id}: ${status.label}`)
    },
    (info) => {
      detected = info.ranked.map((item) => `${item.code}:${item.score.toFixed(2)}`).join('  ')
    },
  )
  const languageOk = sample.expectLanguage.includes(transcript.languageCode)
  const englishOk = sample.english.test(transcript.englishText)
  const row = {
    id: sample.id,
    seconds: Number((pcm.length / 16000).toFixed(2)),
    elapsedSec: Number(((Date.now() - started) / 1000).toFixed(1)),
    language: transcript.languageCode,
    languageName: transcript.languageName,
    source: transcript.languageSource,
    codeMix: transcript.codeMix,
    ranked: detected,
    languageOk,
    englishOk,
    original: transcript.originalText,
    english: transcript.englishText,
    referenceOriginal: sample.referenceOriginal,
    referenceEnglish: sample.referenceEnglish,
  }
  report.push(row)
  console.log('\n---', sample.id, languageOk ? 'LANG OK' : 'LANG FAIL', englishOk ? 'TEXT OK' : 'TEXT CHECK', '---')
  console.log(JSON.stringify(row, null, 2))
}

console.log('\nDone.')
