import type { ApproachSize, DailyStudyMode, LearningState, LessonSet, LessonStudyScope, StudyEntry, StudyMistake, Word } from '../types'
import { localDateKey } from './storage'

export const approachSizes = [5, 8, 12] as const

export function shortApproachSize(state: LearningState): ApproachSize {
  const saved = state.approachSize?.value
  return saved && approachSizes.includes(saved) ? saved : 5
}

export function cardCountLabel(count: number) {
  const last = count % 10
  const lastTwo = count % 100
  if (lastTwo >= 11 && lastTwo <= 14) return `${count} карточек`
  if (last === 1) return `${count} карточка`
  if (last >= 2 && last <= 4) return `${count} карточки`
  return `${count} карточек`
}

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
  const today = localDateKey(new Date(now))
  const dueIds = new Set<string>()
  const remaining = new Set<string>()
  for (const { id } of words) {
    const review = state.review[id]
    if (!review) {
      remaining.add(id)
    } else if (Date.parse(review.dueAt) <= now) {
      dueIds.add(id)
      if (!review.lastReviewedAt || localDateKey(new Date(review.lastReviewedAt)) !== today) remaining.add(id)
    }
  }
  // Keep the daily plan moving while allowing due retries in the explicit review mode.
  const ranked = new Set([...remaining, ...dueIds])
  const lessonIds = orderLessons(state.lessonSets, now).flatMap((set) => {
    // At the same importance, cover new lesson words before circling back to due cards.
    const newFirst = [...set.wordIds].sort((a, b) => Number(Boolean(state.review[a]?.lastReviewedAt))
      - Number(Boolean(state.review[b]?.lastReviewedAt)))
    return orderLessonWords(newFirst, state).filter((id) => ranked.delete(id))
  })
  const otherIds = words.filter((word) => ranked.has(word.id)).sort((a, b) => {
    const reviewA = state.review[a.id]
    const reviewB = state.review[b.id]
    return Number(Boolean(a.custom)) - Number(Boolean(b.custom))
      || Number(Boolean(reviewB)) - Number(Boolean(reviewA))
      || (reviewA && reviewB ? Date.parse(reviewA.dueAt) - Date.parse(reviewB.dueAt) : 0)
      || a.rank - b.rank
  }).map((word) => word.id)
  const ordered = [...lessonIds, ...otherIds]
  return {
    ids: ordered.filter((id) => remaining.has(id)),
    lessonCount: lessonIds.filter((id) => remaining.has(id)).length,
    reviewIds: ordered.filter((id) => dueIds.has(id)),
  }
}

export function reviewedTodayCount(state: LearningState, today = localDateKey()) {
  return Object.values(state.review).filter(({ lastReviewedAt }) =>
    lastReviewedAt && localDateKey(new Date(lastReviewedAt)) === today).length
}

export function todayStudyLimit(state: LearningState, today = localDateKey()) {
  const remaining = state.dailyGoal - reviewedTodayCount(state, today)
  return remaining > 0 ? remaining : Math.min(state.dailyGoal, 8)
}

export function dailyStudyIds(mode: DailyStudyMode, words: Word[], state: LearningState, now = Date.now()) {
  const { ids, reviewIds } = todayQueue(words, state, now)
  if (mode === 'review') return reviewIds.slice(0, shortApproachSize(state))
  if (mode === 'quick') return quickStudyPlan(ids, state, localDateKey(new Date(now))).ids
  return ids.slice(0, todayStudyLimit(state, localDateKey(new Date(now))))
}

export function quickStudyPlan(ids: string[], state: LearningState, day = localDateKey()) {
  const size = shortApproachSize(state)
  const saved = state.quickSession
  if (saved?.day === day && saved.size === size && saved.remaining.length) {
    const available = new Set(ids)
    const remaining = saved.remaining.map(({ id }) => id).filter((id) => available.has(id))
    if (remaining.length) return { ids: remaining, answered: saved.answered }
  }
  return { ids: ids.slice(0, size), answered: 0 }
}

export function updateStudyMistakes(state: LearningState, { id, direction }: StudyEntry, quality: number, updatedAt: string) {
  const key = `${direction}:${id}`
  const pending = quality < 3
  const current = state.studyMistakes?.[key]
  if (!pending && !current?.pending) return state.studyMistakes
  // Keep the latest resolution so an older device cannot restore an answered mistake.
  return { ...state.studyMistakes, [key]: { id, direction, pending, updatedAt } }
}

export function pendingStudyMistakes(state: LearningState, words: Word[]) {
  const available = new Set(words.map(({ id }) => id))
  return Object.values(state.studyMistakes ?? {})
    .filter((entry): entry is StudyMistake => Boolean(entry?.pending && available.has(entry.id)))
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .map(({ id, direction }) => ({ id, direction }))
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
