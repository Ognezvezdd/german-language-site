import { Account, AppwriteException, Client, Databases, ID, Permission, Query, Role, type Models } from 'appwrite'
import type { LearningState, Word } from '../types'
import { normalizeLearningState } from './storage'

const endpoint = import.meta.env.VITE_APPWRITE_ENDPOINT || ''
const projectId = import.meta.env.VITE_APPWRITE_PROJECT_ID || ''
const databaseId = import.meta.env.VITE_APPWRITE_DATABASE_ID || ''
const stateCollectionId = import.meta.env.VITE_APPWRITE_STATE_COLLECTION_ID || 'learning_state'
const wordsCollectionId = import.meta.env.VITE_APPWRITE_WORDS_COLLECTION_ID || 'shared_words'
const sharedWordsPageSize = 100
const sharedPayloadMaxBytes = 48_000

export const appwriteConfigured = Boolean(endpoint && projectId && databaseId)

const client = new Client()
if (appwriteConfigured) client.setEndpoint(endpoint).setProject(projectId)

export const account = new Account(client)
const databases = new Databases(client)

type StateDocument = Models.Document & {
  userId: string
  payload: string
  updatedAt: string
}

type WordDocument = Models.Document & {
  ownerId: string
  payload: string
  createdAt: string
}

function parseWordPayload(payload: string): Word[] {
  try {
    const parsed = JSON.parse(payload) as Word | Word[]
    const words = Array.isArray(parsed) ? parsed : [parsed]
    return words.filter((word): word is Word => Boolean(word && typeof word === 'object' && word.id))
  } catch {
    return []
  }
}

function splitWordPayloads(words: Word[]) {
  const encoder = new TextEncoder()
  const chunks: Word[][] = []
  let current: Word[] = []

  for (const word of words) {
    const candidate = [...current, word]
    const candidateSize = encoder.encode(JSON.stringify(candidate)).byteLength
    if (current.length && candidateSize > sharedPayloadMaxBytes) {
      chunks.push(current)
      current = [word]
    } else {
      current = candidate
    }
  }

  if (current.length) chunks.push(current)
  return chunks
}

function fallbackHash(value: string) {
  let first = 0x811c9dc5
  let second = 0x9e3779b9
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    first = Math.imul(first ^ code, 0x01000193)
    second = Math.imul(second ^ code, 0x85ebca6b)
  }
  return `${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`
}

function sharedDocumentId(userId: string, words: Word[]) {
  const source = `${userId}:${words.map((word) => word.id).join(':')}`
  return `sw_${fallbackHash(source)}`
}

function isConflict(error: unknown) {
  return Boolean(error && typeof error === 'object' && 'code' in error && Number(error.code) === 409)
}

function isMissingDocument(error: unknown) {
  return Boolean(error && typeof error === 'object' && 'type' in error && error.type === 'document_not_found')
}

export async function getCurrentUser() {
  if (!appwriteConfigured) return null
  try {
    return await account.get()
  } catch (error) {
    if (error instanceof AppwriteException && error.code === 401) return null
    throw error
  }
}

export async function register(email: string, password: string, name: string) {
  await account.create(ID.unique(), email, password, name)
  await account.createEmailPasswordSession(email, password)
  return account.get()
}

export async function login(email: string, password: string) {
  await account.createEmailPasswordSession(email, password)
  return account.get()
}

export async function requestPasswordRecovery(email: string) {
  const callback = new URL(import.meta.env.BASE_URL, window.location.origin)
  callback.searchParams.set('mode', 'recovery')
  try {
    await account.createRecovery(email.trim(), callback.href)
  } catch (error) {
    if (!(error instanceof AppwriteException) || error.type !== 'user_not_found') throw error
  }
}

export async function completePasswordRecovery(userId: string, secret: string, password: string) {
  await account.updateRecovery(userId, secret, password)
}

export function passwordRecoveryError(error: unknown, completing = false) {
  if (error instanceof AppwriteException) {
    if (error.code === 429) return 'Слишком много попыток. Попробуй чуть позже.'
    if (completing && (error.code === 401 || error.code === 404)) {
      return 'Ссылка истекла или уже использована. Запроси новое письмо на странице входа.'
    }
    if (completing && error.code === 400) {
      return 'Попробуй другой пароль или запроси новую ссылку на странице входа.'
    }
  }
  return completing ? 'Не удалось сохранить пароль. Попробуй ещё раз.' : 'Не удалось запросить письмо. Проверь адрес и попробуй ещё раз.'
}

export async function logout() {
  await account.deleteSession('current')
}

// Avoid downloading the entire dictionary on idle tabs.
export async function cloudVersionMatches(userId: string, version: string) {
  try {
    const doc = await databases.getDocument<StateDocument>(databaseId, stateCollectionId, userId, [Query.select(['updatedAt'])])
    return Date.parse(doc.updatedAt) === Date.parse(version)
  } catch (error) {
    if (isMissingDocument(error) || (error instanceof AppwriteException && error.code === 400)) return false
    throw error
  }
}

export async function loadCloudState(userId: string): Promise<LearningState | null> {
  try {
    const doc = await databases.getDocument<StateDocument>(databaseId, stateCollectionId, userId)
    if (doc.userId !== userId) throw new Error('Unexpected state owner')
    const data = JSON.parse(doc.payload)
    if (!data || data.version !== 1 || !data.review) throw new Error('Invalid cloud state')
    return normalizeLearningState(data)
  } catch (error) {
    if (isMissingDocument(error)) return null
    throw error
  }
}

export async function saveCloudState(userId: string, state: LearningState) {
  const updatedAt = new Date().toISOString()
  const data = {
    userId,
    payload: JSON.stringify({ ...state, lastSyncedAt: updatedAt }),
    updatedAt,
  }

  try {
    await databases.updateDocument(databaseId, stateCollectionId, userId, data)
  } catch (error) {
    if (!isMissingDocument(error)) throw error
    await databases.createDocument(
      databaseId,
      stateCollectionId,
      userId,
      data,
      [
        Permission.read(Role.user(userId)),
        Permission.update(Role.user(userId)),
        Permission.delete(Role.user(userId)),
      ],
    )
  }
  return updatedAt
}

export async function loadSharedWords(): Promise<Word[]> {
  if (!appwriteConfigured) return []
  const words = new Map<string, Word>()
  let cursor: string | undefined

  while (true) {
    const queries = [Query.orderAsc('$id'), Query.limit(sharedWordsPageSize)]
    if (cursor) queries.push(Query.cursorAfter(cursor))
    const result = await databases.listDocuments<WordDocument>(databaseId, wordsCollectionId, queries)
    result.documents.flatMap((document) => parseWordPayload(document.payload)).forEach((word) => words.set(word.id, word))
    if (result.documents.length < sharedWordsPageSize) break
    cursor = result.documents[result.documents.length - 1]?.$id
    if (!cursor) break
  }

  return [...words.values()]
}

export async function publishSharedWords(userId: string, words: Word[]) {
  if (!appwriteConfigured || !words.length) return { words: 0, documents: 0 }
  const chunks = splitWordPayloads(words)

  for (const chunk of chunks) {
    const documentId = sharedDocumentId(userId, chunk)
    try {
      await databases.createDocument(
        databaseId,
        wordsCollectionId,
        documentId,
        { ownerId: userId, payload: JSON.stringify(chunk), createdAt: new Date().toISOString() },
        [Permission.read(Role.any()), Permission.update(Role.user(userId)), Permission.delete(Role.user(userId))],
      )
    } catch (error) {
      if (!isConflict(error)) throw error
    }
  }

  return { words: words.length, documents: chunks.length }
}

export function friendlyAppwriteError(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String((error as { message: unknown }).message)
    if (message.toLowerCase().includes('invalid credentials')) return 'Неверный email или пароль.'
    if (message.toLowerCase().includes('already exists')) return 'Аккаунт с таким email уже существует.'
    return message
  }
  return 'Не удалось связаться с Appwrite.'
}
