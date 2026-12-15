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

export function restoreSavedReviews(cloud: LearningState, local: LearningState): LearningState {
  const review = mergeLatest(cloud.review, local.review, (entry) => entry.lastReviewedAt ?? '') as LearningState['review']
  const quickSession = latestQuickSession(cloud.quickSession, local.quickSession)
  const practice = mergePractice(cloud, local)
  if (practice.dayPlan === cloud.dayPlan && practice.seenAt === cloud.seenAt && practice.spokenAt === cloud.spokenAt && quickSession === cloud.quickSession && Object.keys(review).every((id) => review[id] === cloud.review[id])) return cloud
  return { ...cloud, ...practice, review, quickSession }
}

export function mergePendingStudyState(cloud: LearningState, local: LearningState): LearningState {
  if (cloud.lastSyncedAt && cloud.lastSyncedAt === local.lastSyncedAt) return local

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
    lessonSets.set(set.id, {
      ...remote,
      wordIds: [...new Set([...remote.wordIds, ...set.wordIds])],
      priorityUntil: remote.priorityUntil > set.priorityUntil ? remote.priorityUntil : set.priorityUntil,
      practiceCount: Math.max(remote.practiceCount, set.practiceCount),
      lastPracticedAt: localIsNewer ? set.lastPracticedAt : remote.lastPracticedAt,
      difficultWordIds: [...difficult],
      masteredWordIds: [...mastered],
    })
  }
  return {
    ...local,
    ...mergePractice(cloud, local),
    customWords: [...customWords.values()],
    lessonSets: [...lessonSets.values()],
    review: mergeLatest(cloud.review, local.review, (entry) => entry.lastReviewedAt ?? '') as LearningState['review'],
    lessonImportance: mergeLatest(cloud.lessonImportance ?? {}, local.lessonImportance ?? {}, (entry) => entry.updatedAt),
    lessonSessions: mergeLatest(cloud.lessonSessions ?? {}, local.lessonSessions ?? {}, (entry) => entry.updatedAt),
    quickSession: latestQuickSession(cloud.quickSession, local.quickSession),
    studyMistakes: mergeLatest(cloud.studyMistakes ?? {}, local.studyMistakes ?? {}, (entry) => entry.updatedAt),
    approachSize: (cloud.approachSize?.updatedAt ?? '') > (local.approachSize?.updatedAt ?? '')
      ? cloud.approachSize : local.approachSize ?? cloud.approachSize,
    activeDays: [...new Set([...cloud.activeDays, ...local.activeDays])],
  }
}
