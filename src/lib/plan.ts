import type { DayPlan, LearningState, LessonSet, PlanSize, StudyEntry, Word } from '../types'
import { localDateKey } from './storage'
import { lessonWordImportance, orderLessons, pendingStudyMistakes, todayQueue } from './study'

export const modes = [
  { size: 5, name: 'Минимум', time: '3–5 мин' },
  { size: 10, name: 'Обычный', time: '7–12 мин' },
  { size: 20, name: 'Усиленный', time: '15–25 мин' },
] as const

export function defaultSize(date = new Date()): PlanSize {
  return [2, 4].includes(date.getDay()) ? 5 : 10
}

export function wordKey(word: Word) {
  return [word.article, word.lemma, word.translation].join('|').toLowerCase().replace(/\s+/g, ' ')
}

// Each group finishes both directions before the next five words start.
export function blocks(ids: string[], reverse: (id: string) => boolean, width = 5) {
  const entries: StudyEntry[] = []
  for (let i = 0; i < ids.length; i += width) {
    const group = ids.slice(i, i + width)
    const block = i / width
    for (const id of group) entries.push({ id, block, direction: 'de-ru', practiceOnly: reverse(id) })
    for (const id of group.filter(reverse)) entries.push({ id, block, direction: 'ru-de' })
  }
  return entries
}

export function buildPlan(words: Word[], state: LearningState, size: PlanSize, now = new Date()): DayPlan {
  const day = localDateKey(now)
  const { ids } = todayQueue(words, state, now.getTime())
  const byId = new Map(words.map(w => [w.id, w]))
  const lessons = orderLessons(state.lessonSets, now.getTime())
  const recent = new Set(lessons.slice(0, 2).concat(lessons.filter(s => Date.parse(s.priorityUntil) > now.getTime())).flatMap(s => s.wordIds))
  const lessonIds = new Set(lessons.flatMap(s => s.wordIds))
  const errors = pendingStudyMistakes(state, words)
  const missed = new Set(errors.map(e => e.id))
  const reverseErrors = new Set(errors.filter(e => e.direction === 'ru-de').map(e => e.id))
  const importance = (id: string) => lessonWordImportance(state, id)
  const due = (id: string) => Boolean(state.review[id]?.lastReviewedAt)
  const candidates = ids.filter(id => lessonIds.has(id))
  const picked: string[] = []
  const keys = new Set(words.filter(w => {
    const at = state.review[w.id]?.lastReviewedAt
    return at && localDateKey(new Date(at)) === day
  }).map(wordKey))
  function take(pool: string[], count: number) {
    for (const id of pool) {
      if (count <= 0 || picked.length >= size) break
      const key = wordKey(byId.get(id)!)
      if (keys.has(key)) continue
      keys.add(key)
      picked.push(id)
      count--
    }
  }
  const main = candidates.filter(id => importance(id) > 1)
  const byImportance = (a: string, b: string) => importance(b) - importance(a)
  const reviews = main.filter(due).sort((a,b) => byImportance(a,b) || state.review[a].dueAt.localeCompare(state.review[b].dueAt))
  const fresh = main.filter(id => recent.has(id) && !due(id)).sort(byImportance)
  // Rotate older lessons so a large set cannot occupy this slot indefinitely.
  const older = lessons.filter(s => !s.wordIds.some(id => recent.has(id)))
  const offset = Math.floor(Date.parse(day) / 86400000) % Math.max(1, older.length)
  const oldOrder = new Map([...older.slice(offset), ...older.slice(0, offset)].flatMap((s,i) => s.wordIds.map(id => [id,i] as const)))
  const old = main.filter(id => oldOrder.has(id) && !due(id)).sort((a,b) => byImportance(a,b) || oldOrder.get(a)! - oldOrder.get(b)!)
  for (let i = 0; i < size / 5; i++) {
    take(fresh, 2)
    take(main.filter(id => missed.has(id) || state.review[id]?.hard).sort(byImportance), i % 2 ? 0 : 1)
    take(reviews, i % 2 ? 2 : 1)
    take(old, 1)
    const missing = () => (i + 1) * 5 - picked.length
    take(main, missing())
    take(candidates, missing())
    take(ids, missing())
  }
  const entries = blocks(picked, id => importance(id) === 3 || reverseErrors.has(id) || (importance(id) === 2 && due(id)))
  return { day, size, entries, answered: 0, updatedAt: now.toISOString() }
}

export function currentPlan(words: Word[], state: LearningState, now = new Date()) {
  const saved = state.dayPlan
  return saved?.day === localDateKey(now) ? resumePlan(saved, state) : buildPlan(words, state, defaultSize(now), now)
}

export function stages(set: LessonSet, state: LearningState) {
  const result = { new: 0, familiar: 0, learning: 0, solid: 0 }
  for (const id of set.wordIds) {
    const review = state.review[id]
    if (review?.hard || set.difficultWordIds.includes(id)) result.learning++
    else if (review?.repetitions >= 2) result.solid++
    else if (review?.repetitions || state.seenAt?.[id] || set.masteredWordIds.includes(id)) result.familiar++
    else result.new++
  }
  return result
}

export function resumePlan(plan: DayPlan, state: LearningState) {
  const done = plan.entries.slice(0, plan.answered)
  const remaining = plan.entries.slice(plan.answered).filter(({ id }) => {
    const at = state.review[id]?.lastReviewedAt
    return !at || localDateKey(new Date(at)) !== plan.day
  })
  return { ...plan, entries: [...done, ...remaining] }
}

export function recordPractice(state: LearningState, entry: StudyEntry, quality: number, at: string) {
  return {
    seenAt: { ...state.seenAt, [entry.id]: at },
    spokenAt: entry.direction === 'ru-de' && quality >= 4
      ? { ...state.spokenAt, [entry.id]: at } : state.spokenAt,
  }
}
