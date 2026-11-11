/** Whisper's multilingual language list, code then English name. */
const WHISPER_LANGUAGES: ReadonlyArray<readonly [string, string]> = [
  ['en', 'english'],
  ['zh', 'chinese'],
  ['de', 'german'],
  ['es', 'spanish'],
  ['ru', 'russian'],
  ['ko', 'korean'],
  ['fr', 'french'],
  ['ja', 'japanese'],
  ['pt', 'portuguese'],
  ['tr', 'turkish'],
  ['pl', 'polish'],
  ['ca', 'catalan'],
  ['nl', 'dutch'],
  ['ar', 'arabic'],
  ['sv', 'swedish'],
  ['it', 'italian'],
  ['id', 'indonesian'],
  ['hi', 'hindi'],
  ['fi', 'finnish'],
  ['vi', 'vietnamese'],
  ['he', 'hebrew'],
  ['uk', 'ukrainian'],
  ['el', 'greek'],
  ['ms', 'malay'],
  ['cs', 'czech'],
  ['ro', 'romanian'],
  ['da', 'danish'],
  ['hu', 'hungarian'],
  ['ta', 'tamil'],
  ['no', 'norwegian'],
  ['th', 'thai'],
  ['ur', 'urdu'],
  ['hr', 'croatian'],
  ['bg', 'bulgarian'],
  ['lt', 'lithuanian'],
  ['la', 'latin'],
  ['mi', 'maori'],
  ['ml', 'malayalam'],
  ['cy', 'welsh'],
  ['sk', 'slovak'],
  ['te', 'telugu'],
  ['fa', 'persian'],
  ['lv', 'latvian'],
  ['bn', 'bengali'],
  ['sr', 'serbian'],
  ['az', 'azerbaijani'],
  ['sl', 'slovenian'],
  ['kn', 'kannada'],
  ['et', 'estonian'],
  ['mk', 'macedonian'],
  ['br', 'breton'],
  ['eu', 'basque'],
  ['is', 'icelandic'],
  ['hy', 'armenian'],
  ['ne', 'nepali'],
  ['mn', 'mongolian'],
  ['bs', 'bosnian'],
  ['kk', 'kazakh'],
  ['sq', 'albanian'],
  ['sw', 'swahili'],
  ['gl', 'galician'],
  ['mr', 'marathi'],
  ['pa', 'punjabi'],
  ['si', 'sinhala'],
  ['km', 'khmer'],
  ['sn', 'shona'],
  ['yo', 'yoruba'],
  ['so', 'somali'],
  ['af', 'afrikaans'],
  ['oc', 'occitan'],
  ['ka', 'georgian'],
  ['be', 'belarusian'],
  ['tg', 'tajik'],
  ['sd', 'sindhi'],
  ['gu', 'gujarati'],
  ['am', 'amharic'],
  ['yi', 'yiddish'],
  ['lo', 'lao'],
  ['uz', 'uzbek'],
  ['fo', 'faroese'],
  ['ht', 'haitian creole'],
  ['ps', 'pashto'],
  ['tk', 'turkmen'],
  ['nn', 'nynorsk'],
  ['mt', 'maltese'],
  ['sa', 'sanskrit'],
  ['lb', 'luxembourgish'],
  ['my', 'myanmar'],
  ['bo', 'tibetan'],
  ['tl', 'tagalog'],
  ['mg', 'malagasy'],
  ['as', 'assamese'],
  ['tt', 'tatar'],
  ['haw', 'hawaiian'],
  ['ln', 'lingala'],
  ['ha', 'hausa'],
  ['ba', 'bashkir'],
  ['jw', 'javanese'],
  ['su', 'sundanese'],
  ['yue', 'cantonese'],
]

const CODE_TO_NAME = new Map(WHISPER_LANGUAGES)
const NAME_TO_CODE = new Map(WHISPER_LANGUAGES.map(([code, name]) => [name, code]))

function titleCase(name: string): string {
  return name.replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function languageName(code: string): string {
  const known = CODE_TO_NAME.get(code)
  return known ? titleCase(known) : code.toUpperCase()
}

/** Accept a code (`hi`), English name (`hindi`), or token (`<|hi|>`). */
export function normalizeLanguageCode(input: string): string {
  const lower = input.trim().toLowerCase()
  const token = lower.match(/^<\|([a-z]{2,3})\|>$/)
  if (token?.[1] && CODE_TO_NAME.has(token[1])) return token[1]
  const fromName = NAME_TO_CODE.get(lower)
  if (fromName) return fromName
  if (CODE_TO_NAME.has(lower)) return lower
  return lower
}

export function codeFromTokenKey(key: string): string | null {
  const wrapped = key.match(/^<\|([a-z]{2,3})\|>$/)
  if (wrapped?.[1] && CODE_TO_NAME.has(wrapped[1])) return wrapped[1]
  if (CODE_TO_NAME.has(key)) return key
  return null
}

const HINGLISH_MARKERS = [
  'hai',
  'hain',
  'hoon',
  'hun',
  'ka',
  'ke',
  'ki',
  'ko',
  'se',
  'mein',
  'main',
  'pe',
  'par',
  'nahi',
  'nahin',
  'kya',
  'kal',
  'aaj',
  'tha',
  'thi',
  'raha',
  'rahi',
  'rahe',
  'karo',
  'karna',
  'rakhna',
  'chahiye',
  'baje',
  'wala',
  'wali',
  'kijiye',
  'bahut',
  'accha',
  'achha',
  'theek',
  'thik',
  'yaar',
  'haan',
  'han',
  'abhi',
  'lekin',
  'phir',
]

const TANGLISH_MARKERS = [
  'illa',
  'irukku',
  'iruku',
  'pannunga',
  'venum',
  'nalla',
  'enna',
  'romba',
  'sollunga',
  'vandhu',
  'apram',
  'naan',
  'neenga',
  'seri',
  'puriyala',
  'theriyum',
  'theriyathu',
  'eppadi',
  'epdi',
  'vaanga',
  'ponga',
]

function markerHits(text: string, markers: readonly string[]): number {
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return 0
  const set = new Set(markers)
  return words.filter((word) => set.has(word)).length
}

function hasNativeScript(text: string): boolean {
  const devanagari = text.match(/[\u0900-\u097F]/g)?.length ?? 0
  const tamil = text.match(/[\u0B80-\u0BFF]/g)?.length ?? 0
  return devanagari > 4 || tamil > 4
}

export type CodeMixKind = 'hinglish' | 'tanglish'

/**
 * Roman-script Hindi or Tamil mixed with English. Whisper often labels this
 * English even when a translate pass (forced to Hindi or Tamil) reads it better.
 */
export function detectCodeMix(text: string): CodeMixKind | null {
  if (hasNativeScript(text)) return null
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length < 4) return null
  const hindi = markerHits(text, HINGLISH_MARKERS)
  const tamil = markerHits(text, TANGLISH_MARKERS)
  const best = hindi >= tamil ? hindi : tamil
  const kind: CodeMixKind | null = hindi >= tamil ? 'hinglish' : 'tanglish'
  if (best < 2) return null
  if (best / words.length < 0.12 && best < 3) return null
  return kind
}
