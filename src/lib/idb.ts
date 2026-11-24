import { fixtureMeetings } from './fixture.ts'
import type { Meeting } from './meetings.ts'

const DB = 'vaak.meetings.v1'
const MEETINGS = 'meetings'
const AUDIO = 'audio'
const SEEDED = 'vaak.seeded.v1'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(MEETINGS)) db.createObjectStore(MEETINGS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(AUDIO)) db.createObjectStore(AUDIO)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open the meeting library.'))
  })
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('The meeting library failed.'))
  })
}

export async function listMeetings(): Promise<Meeting[]> {
  const db = await openDb()
  const rows = await requestToPromise(db.transaction(MEETINGS).objectStore(MEETINGS).getAll() as IDBRequest<Meeting[]>)
  db.close()
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

export async function getMeeting(id: string): Promise<Meeting | null> {
  const db = await openDb()
  const row = await requestToPromise(db.transaction(MEETINGS).objectStore(MEETINGS).get(id) as IDBRequest<Meeting | undefined>)
  db.close()
  return row ?? null
}

export async function putMeeting(meeting: Meeting): Promise<void> {
  const db = await openDb()
  await requestToPromise(db.transaction(MEETINGS, 'readwrite').objectStore(MEETINGS).put(meeting))
  db.close()
}

export async function deleteMeeting(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction([MEETINGS, AUDIO], 'readwrite')
  tx.objectStore(MEETINGS).delete(id)
  tx.objectStore(AUDIO).delete(id)
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not delete that meeting.'))
  })
  db.close()
}

export async function putAudio(id: string, parts: Blob[]): Promise<void> {
  const db = await openDb()
  await requestToPromise(db.transaction(AUDIO, 'readwrite').objectStore(AUDIO).put(parts, id))
  db.close()
}

export async function getAudio(id: string): Promise<Blob[]> {
  const db = await openDb()
  const stored = await requestToPromise(db.transaction(AUDIO).objectStore(AUDIO).get(id) as IDBRequest<Blob[] | Blob | undefined>)
  db.close()
  if (!stored) return []
  return Array.isArray(stored) ? stored : [stored]
}

export async function seedLibrary(onMeetings?: () => void): Promise<void> {
  if (localStorage.getItem(SEEDED) === '1') return
  const existing = await listMeetings()
  if (existing.length > 0) {
    localStorage.setItem(SEEDED, '1')
    return
  }
  for (const meeting of fixtureMeetings()) await putMeeting(meeting)
  onMeetings?.()
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}samples/hinglish.mp3`)
    if (response.ok) await putAudio('sample-rag-sync', [await response.blob()])
  } catch {
    // The sample transcript still opens without audio.
  }
  localStorage.setItem(SEEDED, '1')
}
