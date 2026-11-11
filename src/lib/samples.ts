export const SAMPLES = [
  {
    id: 'english',
    title: 'English',
    hint: 'Travel reminder',
    file: 'samples/english.mp3',
  },
  {
    id: 'hindi',
    title: 'Hindi',
    hint: 'यात्रा',
    file: 'samples/hindi.mp3',
  },
  {
    id: 'tamil',
    title: 'Tamil',
    hint: 'பயணம்',
    file: 'samples/tamil.mp3',
  },
  {
    id: 'hinglish',
    title: 'Hinglish',
    hint: 'A mixed line',
    file: 'samples/hinglish.mp3',
  },
] as const

export type SampleId = (typeof SAMPLES)[number]['id']
