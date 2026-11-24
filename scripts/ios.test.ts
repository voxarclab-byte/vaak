import assert from 'node:assert/strict'
import { THIRD_PARTY_PROCESSORS, consentCopy } from '../src/lib/consent.ts'
import { transcriptFromSpeech } from '../src/lib/speech-transcript.ts'

for (const name of ['Groq', 'OpenAI', 'Gemini', 'AssemblyAI', 'Deepgram', 'Recall']) {
  assert.ok(THIRD_PARTY_PROCESSORS.includes(name as (typeof THIRD_PARTY_PROCESSORS)[number]))
  assert.match(consentCopy(), new RegExp(name))
}
assert.match(consentCopy(), /agree/)
assert.equal(consentCopy().includes('automatically'), false)

const english = transcriptFromSpeech({
  text: 'The train to Madurai leaves at six.',
  language: 'en-IN',
  durationSec: 8,
  segments: [{ text: 'The train to Madurai leaves at six.', start: 0.4, duration: 3.2 }],
})
assert.equal(english.languageCode, 'en')
assert.equal(english.languageName, 'English')
assert.equal(english.englishText, english.originalText)
assert.equal(english.englishSegments[0]?.start, 0.4)
assert.equal(english.englishSegments[0]?.end, 3.6)

const tamil = transcriptFromSpeech({
  text: 'பயணம்',
  language: 'ta-IN',
  durationSec: 2,
  segments: [],
})
assert.equal(tamil.languageCode, 'ta')
assert.equal(tamil.englishSegments.length, 1)
assert.equal(tamil.englishSegments[0]?.text, 'பயணம்')

const empty = transcriptFromSpeech({ text: '   ', language: 'hi-IN', durationSec: 1, segments: [{ text: '  ', start: 0, duration: 1 }] })
assert.equal(empty.englishSegments.length, 0)
assert.equal(empty.languageName, 'Hindi')

console.log('ios tests passed')
