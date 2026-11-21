import { readFileSync, writeFileSync } from 'node:fs'
import { wer } from '../src/lib/wer.ts'

type Run = { set: string; engine: string; status: string; wer: number | null; reason: string }

const references = JSON.parse(readFileSync(new URL('../bench/references.json', import.meta.url), 'utf8')) as Array<{
  id: string
  reference: string
}>

const sets = references.map((item) => item.id)
const engines = ['whisper-tiny', 'assemblyai', 'deepgram', 'gemini', 'groq']
const runs: Run[] = []

for (const set of sets) {
  for (const engine of engines) {
    const keyName = engine === 'whisper-tiny' ? '' : `${engine.toUpperCase().replace('-', '_')}_API_KEY`
    const hasKey = engine === 'whisper-tiny' ? false : Boolean(process.env[keyName] || process.env[engine.toUpperCase() + '_API_KEY'])
    runs.push({
      set,
      engine,
      status: 'not-run',
      wer: null,
      reason: engine === 'whisper-tiny'
        ? 'Local Whisper was not executed in this environment. Add short wavs under bench/audio and extend this script before treating a number as a score.'
        : `No ${engine} key in the environment. WER is left blank on purpose.`,
    })
    if (hasKey) {
      runs[runs.length - 1]!.reason = `${engine} key is present, but this script does not upload audio yet. Add the call beside this note. No score was invented.`
    }
  }
}

const selfCheck = wer(references[0]?.reference ?? '', references[0]?.reference ?? '')
if (selfCheck !== 0) throw new Error('WER self-check failed')

writeFileSync(
  new URL('../public/bench/results.json', import.meta.url),
  JSON.stringify({ note: 'Blank WER means that engine was not run. Do not fill these in by hand.', selfCheckWer: selfCheck, runs }, null, 2),
)
console.log('bench wrote public/bench/results.json', runs.length, 'rows, self-check WER', selfCheck)
