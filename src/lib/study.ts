import type { DailyStudyMode, LearningState, LessonSet, LessonStudyScope, StudyEntry, Word } from '../types'
import { localDateKey } from './storage'

export const shortApproachSize = 5

export function lessonWordImportance(state: LearningState, id: string) {
  return state.lessonImportance?.[id]?.value ?? 2
}

export function lessonSessionKey(setId: string, scope: LessonStudyScope) {
  return `${setId}:${scope}`
}

export function lessonIdByWord(sets: LessonSet[]) {
  return new Map(sets.flatMap((set) => set.wordIds.map((id) => [id, set.id] as const)))
}

export function orderLessonWords(ids: string[], state: LearningState, difficultIds: string[] = []) {
  const difficult = new Set(difficultIds)
  return [...ids].sort((a, b) => lessonWordImportance(state, b) - lessonWordImportance(state, a)
    || Number(difficult.has(b)) - Number(difficult.has(a)))
}

export function orderLessons(sets: LessonSet[], now = Date.now()) {
  const active = (set: LessonSet) => Number(Date.parse(set.priorityUntil) > now)
  return [...sets].sort((a, b) => active(b) - active(a)
    || b.lessonDate.localeCompare(a.lessonDate)
    || b.createdAt.localeCompare(a.createdAt))
}

export function todayQueue(words: Word[], state: LearningState, now = Date.now()) {
  const available = (id: string) => !state.review[id] || Date.parse(state.review[id].dueAt) <= now
  const remaining = new Set(words.filter((word) => available(word.id)).map((word) => word.id))
  const lessonIds = orderLessons(state.lessonSets, now).flatMap((set) =>
    orderLessonWords(set.wordIds, state).filter((id) => remaining.delete(id)))
  const otherIds = words.filter((word) => remaining.has(word.id)).sort((a, b) => {
    const reviewA = state.review[a.id]
    const reviewB = state.review[b.id]
    return Number(Boolean(a.custom)) - Number(Boolean(b.custom))
      || Number(Boolean(reviewB)) - Number(Boolean(reviewA))
      || (reviewA && reviewB ? Date.parse(reviewA.dueAt) - Date.parse(reviewB.dueAt) : 0)
      || a.rank - b.rank
  }).map((word) => word.id)
  return { ids: [...lessonIds, ...otherIds], lessonCount: lessonIds.length }
}

export function reviewedTodayCount(state: LearningState, today = localDateKey()) {
  return Object.values(state.review).filter(({ lastReviewedAt }) =>
    lastReviewedAt && localDateKey(new Date(lastReviewedAt)) === today).length
}

export function todayStudyLimit(state: LearningState) {
  const remaining = state.dailyGoal - reviewedTodayCount(state)
  return remaining > 0 ? remaining : Math.min(state.dailyGoal, 8)
}

export function dailyStudyIds(mode: DailyStudyMode, words: Word[], state: LearningState) {
  const { ids } = todayQueue(words, state)
  if (mode === 'review') return ids.filter((id) => state.review[id]).slice(0, shortApproachSize)
  return ids.slice(0, mode === 'quick' ? shortApproachSize : todayStudyLimit(state))
}

export function recordMistake(mistakes: StudyEntry[], entry: StudyEntry, quality: number) {
  const index = mistakes.findIndex(({ id, direction }) => id === entry.id && direction === entry.direction)
  if (index < 0 && quality < 3) return [...mistakes, { id: entry.id, direction: entry.direction }]
  if (index >= 0 && quality >= 3) return mistakes.filter((_, position) => position !== index)
  return mistakes
}

export function recordLessonResult(set: LessonSet, wordId: string, quality: number, final: boolean) {
  if (!final && quality >= 3) return set
  const recalled = quality >= 3
  const difficult = new Set(set.difficultWordIds)
  const mastered = new Set(set.masteredWordIds)
  if (recalled) {
    difficult.delete(wordId)
    mastered.add(wordId)
  } else {
    difficult.add(wordId)
    mastered.delete(wordId)
  }
  return { ...set, difficultWordIds: [...difficult], masteredWordIds: [...mastered] }
}
