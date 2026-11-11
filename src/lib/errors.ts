export function friendlyModelError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  if (/failed to fetch|networkerror|network error|load failed/i.test(raw)) {
    return 'Couldn’t download the speech model. Check the connection to huggingface.co and try again.'
  }
  if (raw.length > 500) return `${raw.slice(0, 500)}…`
  return raw || 'Transcription failed.'
}
