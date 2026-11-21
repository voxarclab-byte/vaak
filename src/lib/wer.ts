export function wer(reference: string, hypothesis: string): number {
  const ref = tokenize(reference)
  const hyp = tokenize(hypothesis)
  if (ref.length === 0) return hyp.length === 0 ? 0 : 1
  return distance(ref, hyp) / ref.length
}

export function cer(reference: string, hypothesis: string): number {
  const ref = [...reference.replace(/\s+/g, '')]
  const hyp = [...hypothesis.replace(/\s+/g, '')]
  if (ref.length === 0) return hyp.length === 0 ? 0 : 1
  return distance(ref, hyp) / ref.length
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

function distance(ref: string[], hyp: string[]): number {
  const rows = Array.from({ length: ref.length + 1 }, () => new Array<number>(hyp.length + 1).fill(0))
  for (let i = 0; i <= ref.length; i += 1) rows[i]![0] = i
  for (let j = 0; j <= hyp.length; j += 1) rows[0]![j] = j
  for (let i = 1; i <= ref.length; i += 1) {
    for (let j = 1; j <= hyp.length; j += 1) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1
      rows[i]![j] = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost)
    }
  }
  return rows[ref.length]![hyp.length]!
}
