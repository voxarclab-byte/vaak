import assert from 'node:assert/strict'
import { toSrt, textsMatch } from '../src/lib/export.ts'
import { detectCodeMix } from '../src/lib/language.ts'
import { collapseLoops, fileAcceptError } from '../src/lib/text.ts'
import { encodeWav } from '../src/lib/wav.ts'

const srt = toSrt(
  [
    { start: 0, end: 4.2, text: 'Good morning.' },
    { start: 4.2, end: null, text: 'The train to Madurai.' },
  ],
  8.8,
)
assert.match(srt, /^1\n00:00:00,000 --> 00:00:04,200\nGood morning\./)
assert.match(srt, /2\n00:00:04,200 --> 00:00:08,800\nThe train to Madurai\./)

assert.equal(collapseLoops('thank you thank you thank you please sit'), 'thank you please sit')
assert.equal(collapseLoops('The train to Madurai leaves at seven thirty.'), 'The train to Madurai leaves at seven thirty.')

assert.equal(
  detectCodeMix('Kal ka demo meeting five PM pe hai. Please slides ready rakhna.'),
  'hinglish',
)
assert.equal(
  detectCodeMix('Good morning. The train to Madurai leaves at seven thirty. Please carry your ticket and a bottle of water.'),
  null,
)
assert.equal(detectCodeMix('सुप्रभात। मदुरै जाने वाली ट्रेन।'), null)

assert.equal(textsMatch(' Hello ', 'hello'), true)
assert.equal(textsMatch('Hello', 'Hello there'), false)

const wav = encodeWav(new Float32Array([0, 0.5, -0.5]), 16_000)
const bytes = new Uint8Array(await wav.arrayBuffer())
assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'RIFF')
assert.equal(String.fromCharCode(...bytes.slice(8, 12)), 'WAVE')
assert.equal(bytes.length, 44 + 6)

const mp3 = new File([new Uint8Array([1, 2, 3])], 'note.mp3', { type: 'audio/mpeg' })
assert.equal(fileAcceptError(mp3), null)
const text = new File([new Uint8Array([1])], 'notes.txt', { type: 'text/plain' })
assert.match(fileAcceptError(text) ?? '', /mp3, wav/)

console.log('export tests passed')
