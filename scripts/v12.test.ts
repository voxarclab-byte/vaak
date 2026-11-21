import assert from 'node:assert/strict'
import { assemblyTurns } from '../src/lib/assembly.ts'
import { cloudEnabled, hostedEnabled } from '../src/lib/cloud.ts'
import { deepgramTurns } from '../src/lib/deepgram.ts'
import { cer, wer } from '../src/lib/wer.ts'

assert.equal(cloudEnabled(), false)
assert.equal(hostedEnabled(), false)

const assembly = assemblyTurns([{ speaker: 'B', start: 0, end: 1500, text: 'Priya ships today.' }])
assert.equal(assembly[0]?.speaker, 'speaker-2')
assert.equal(assembly[0]?.end, 1.5)

const deepgram = deepgramTurns([{ speaker: 1, start: 0.2, end: 1.4, transcript: 'அர்ஜுன் staging.' }])
assert.equal(deepgram[0]?.speaker, 'speaker-2')
assert.ok(deepgram[0]?.text.includes('அர்ஜுன்'))

assert.equal(wer('the train leaves', 'the train leaves'), 0)
assert.ok(wer('the train leaves', 'the bus leaves') > 0)
assert.ok(wer('the train leaves', 'the bus leaves') < 1)
assert.equal(cer('madurai', 'madurai'), 0)

console.log('v1.2 tests passed')
