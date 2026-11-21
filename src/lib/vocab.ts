import type { Settings } from './types.ts'

export function vocabularyTerms(settings: Settings): string[] {
  return settings.vocabulary
    .split(/[\n,]/)
    .map((term) => term.trim())
    .filter((term) => term.length > 0)
    .slice(0, 80)
}

/** Hint passed to Whisper and to the briefing. Empty when the user saved no terms. */
export function vocabularyHint(settings: Settings): string {
  const terms = vocabularyTerms(settings)
  if (terms.length === 0) return ''
  return `Spell these names and terms exactly when they are spoken: ${terms.join(', ')}.`
}
