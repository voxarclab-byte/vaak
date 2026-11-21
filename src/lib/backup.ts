const MAGIC = 'VAAK1'

export async function encryptBackup(json: string, passphrase: string): Promise<Blob> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(passphrase, copyBytes(salt))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: copyBytes(iv) }, key, new TextEncoder().encode(json)))
  const packed = new ArrayBuffer(MAGIC.length + salt.length + iv.length + cipher.length)
  const out = new Uint8Array(packed)
  out.set(new TextEncoder().encode(MAGIC), 0)
  out.set(salt, MAGIC.length)
  out.set(iv, MAGIC.length + salt.length)
  out.set(cipher, MAGIC.length + salt.length + iv.length)
  return new Blob([packed], { type: 'application/octet-stream' })
}

export async function decryptBackup(blob: Blob, passphrase: string): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const magic = new TextDecoder().decode(bytes.slice(0, MAGIC.length))
  if (magic !== MAGIC) throw new Error('That file is not a Vaak backup.')
  const salt = bytes.slice(MAGIC.length, MAGIC.length + 16)
  const iv = bytes.slice(MAGIC.length + 16, MAGIC.length + 28)
  const cipher = bytes.slice(MAGIC.length + 28)
  const key = await deriveKey(passphrase, copyBytes(salt))
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: copyBytes(iv) }, key, copyBytes(cipher))
    return new TextDecoder().decode(plain)
  } catch {
    throw new Error('That passphrase did not open the backup.')
  }
}

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(bytes.byteLength)
  const copy = new Uint8Array(buffer)
  copy.set(bytes)
  return copy
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
