import type { LearningState, QuickStudySession } from '../types'

function mergeLatest<T>(cloud: Partial<Record<string, T>>, local: Partial<Record<string, T>>, timestamp: (entry: T) => string) {
  const merged = { ...cloud }
  for (const [key, incoming] of Object.entries(local)) {
    const saved = merged[key]
    if (incoming && (!saved || timestamp(incoming) > timestamp(saved))) merged[key] = incoming
  }
  return merged
}

function latestQuickSession(cloud?: QuickStudySession, local?: QuickStudySession) {
  if (!local || (cloud && cloud.updatedAt >= local.updatedAt)) return cloud
  return local
}

function mergePractice(cloud: LearningState, local: LearningState) {
  const dayPlan = (local.dayPlan?.updatedAt ?? '') > (cloud.dayPlan?.updatedAt ?? '') ? local.dayPlan : cloud.dayPlan
  const latest = (a?: Record<string, string>, b?: Record<string, string>) => {
    if (!b || Object.keys(b).every(id => (a?.[id] ?? '') >= b[id])) return a
    return mergeLatest(a ?? {}, b, at => at) as Record<string, string>
  }
  return { dayPlan, seenAt: latest(cloud.seenAt, local.seenAt), spokenAt: latest(cloud.spokenAt, local.spokenAt) }
}

// The owner is checked by the caller. Even a "clean" cache can contain
// lessons missing from a snapshot subsequently written by another device.
export function restoreSavedReviews(cloud: LearningState, local: LearningState) {
  return mergePendingStudyState(cloud, local, false)
}

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])]

export function mergePendingStudyState(cloud: LearningState, local: LearningState, pending = true): LearningState {
  const sameBase = pending && Boolean(cloud.lastSyncedAt && cloud.lastSyncedAt === local.lastSyncedAt)
  const preferred = pending ? local : cloud
  const lessonWords = new Set([...local.lessonSets, ...cloud.lessonSets].flatMap(set => set.wordIds))
  // Bookmarks can be removed. Only use the current version for those on
  // a clean pull or a direct edit. Lesson vocabulary is always additive.
  const bookmarks = sameBase ? local : pending ? null : cloud
  const savedIds = new Set(bookmarks?.customWords.map(w => w.id))
  const customWords = new Map(cloud.customWords.map((word) => [word.id, word]))
  for (const word of local.customWords) if (!customWords.has(word.id)) customWords.set(word.id, word)

  const lessonSets = new Map(cloud.lessonSets.map((set) => [set.id, set]))
  for (const set of local.lessonSets) {
    const remote = lessonSets.get(set.id)
    if (!remote) {
      lessonSets.set(set.id, set)
      continue
    }

    const localIsNewer = (set.lastPracticedAt ?? '') > (remote.lastPracticedAt ?? '')
    const difficult = new Set(remote.difficultWordIds)
    const mastered = new Set(remote.masteredWordIds)
    const localDifficult = new Set(set.difficultWordIds)
    const localMastered = new Set(set.masteredWordIds)
    for (const id of set.wordIds) {
      if ((local.review[id]?.lastReviewedAt ?? '') <= (cloud.review[id]?.lastReviewedAt ?? '')) continue
      if (localDifficult.has(id)) difficult.add(id)
      else difficult.delete(id)
      if (localMastered.has(id)) mastered.add(id)
      else mastered.delete(id)
    }
    const archive = (set.archiveUpdatedAt ?? '') > (remote.archiveUpdatedAt ?? '') ? set : remote
    lessonSets.set(set.id, {
      ...remote,
      archived: archive.archived,
      archiveUpdatedAt: archive.archiveUpdatedAt,
      wordIds: [...new Set([...remote.wordIds, ...set.wordIds])],
      priorityUntil: remote.priorityUntil > set.priorityUntil ? remote.priorityUntil : set.priorityUntil,
      practiceCount: Math.max(remote.practiceCount, set.practiceCount),
      lastPracticedAt: localIsNewer ? set.lastPracticedAt : remote.lastPracticedAt,
      difficultWordIds: [...difficult],
      masteredWordIds: [...mastered],
    })
  }
  const mistakes = { ...cloud.grammar.mistakes }
  for (const [id, count] of Object.entries(local.grammar.mistakes)) mistakes[id] = Math.max(mistakes[id] ?? 0, count)
  const merged: LearningState = {
    ...cloud,
    theme: preferred.theme,
    dailyGoal: preferred.dailyGoal,
    grammar: { completed: union(cloud.grammar.completed, local.grammar.completed), mistakes },
    reading: {
      completed: union(cloud.reading.completed, local.reading.completed),
      answers: { ...cloud.reading.answers, ...local.reading.answers, ...preferred.reading.answers },
      savedWords: bookmarks?.reading.savedWords ?? union(cloud.reading.savedWords, local.reading.savedWords),
    },
    ...mergePractice(cloud, local),
    customWords: [...customWords.values()].filter(w => !bookmarks || !w.id.startsWith('reading-') || lessonWords.has(w.id) || savedIds.has(w.id)),
    lessonSets: [...lessonSets.values()],
    review: mergeLatest(cloud.review, local.review, (entry) => entry.lastReviewedAt ?? '') as LearningState['review'],
    lessonImportance: mergeLatest(cloud.lessonImportance ?? {}, local.lessonImportance ?? {}, (entry) => entry.updatedAt),
    lessonSessions: mergeLatest(cloud.lessonSessions ?? {}, local.lessonSessions ?? {}, (entry) => entry.updatedAt),
    quickSession: latestQuickSession(cloud.quickSession, local.quickSession),
    studyMistakes: mergeLatest(cloud.studyMistakes ?? {}, local.studyMistakes ?? {}, (entry) => entry.updatedAt),
    approachSize: (cloud.approachSize?.updatedAt ?? '') > (local.approachSize?.updatedAt ?? '')
      ? cloud.approachSize : local.approachSize ?? cloud.approachSize,
    activeDays: union(cloud.activeDays, local.activeDays),
  }
  // Keep legacy optional fields absent if neither device has data.
  for (const key of ['lessonImportance', 'lessonSessions', 'studyMistakes'] as const) {
    if (!cloud[key] && !local[key]) delete merged[key]
  }
  return JSON.stringify(merged) === JSON.stringify(cloud) ? cloud : merged
}
