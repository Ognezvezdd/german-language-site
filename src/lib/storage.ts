import type { LearningState } from '../types'

const STORAGE_KEY = 'klar-deutsch-state-v1'
const ACCOUNT_CACHE_KEY = 'klar-deutsch-cache-owner-v1'

export function loadAccountCache(): { userId: string; pending: boolean; cloudVersion?: string } | null {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNT_CACHE_KEY) ?? 'null')
  } catch {
    return null
  }
}

export function saveAccountCache(userId: string, pending: boolean, cloudVersion?: string) {
  localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify({ userId, pending, cloudVersion }))
}

export const emptyState = (): LearningState => ({
  version: 1,
  review: {},
  customWords: [],
  lessonSets: [],
  grammar: { completed: [], mistakes: {} },
  reading: { completed: [], answers: {}, savedWords: [] },
  activeDays: [],
  dailyGoal: 12,
  theme: 'system',
})

export function normalizeLearningState(parsed: Partial<LearningState> = {}): LearningState {
  const base = emptyState()
  return {
    ...base,
    ...parsed,
    review: parsed.review ?? {},
    customWords: parsed.customWords ?? [],
    lessonSets: parsed.lessonSets ?? [],
    grammar: { ...base.grammar, ...parsed.grammar },
    reading: { ...base.reading, ...parsed.reading },
    activeDays: parsed.activeDays ?? [],
  }
}

export function loadLocalState(): LearningState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyState()
    return normalizeLearningState(JSON.parse(raw) as Partial<LearningState>)
  } catch {
    return emptyState()
  }
}

export function saveLocalState(state: LearningState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

export function localDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function calculateStreak(days: string[]) {
  const unique = new Set(days)
  const cursor = new Date()
  const today = localDateKey(cursor)
  if (!unique.has(today)) cursor.setDate(cursor.getDate() - 1)

  let streak = 0
  while (unique.has(localDateKey(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export function savePersonalCopy(id: string, state: LearningState) {
  localStorage.setItem(STORAGE_KEY + ':' + id, JSON.stringify(state))
}

export function loadPersonalCopy(id: string): LearningState | null {
  const raw = localStorage.getItem(STORAGE_KEY + ':' + id)
  return raw ? normalizeLearningState(JSON.parse(raw)) : null
}

export function clearAccountCache() {
  localStorage.removeItem(ACCOUNT_CACHE_KEY)
}
