import type { ReviewProgress } from '../types'

export type ReviewRating = 0 | 2 | 4 | 5

const reviewIntervals = [3, 7, 14, 30]
const retryMinutes = 10
const dayPlural = new Intl.PluralRules('ru')
const nextDateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const newReviewProgress = (): ReviewProgress => ({
  repetitions: 0,
  interval: 0,
  easeFactor: 2.5,
  dueAt: new Date(0).toISOString(),
  lapses: 0,
  hard: false,
})

function nextInterval(interval: number) {
  return reviewIntervals.find((days) => days > interval) ?? interval * 2
}

export function reviewCard(current: ReviewProgress | undefined, rating: ReviewRating, now = new Date()): ReviewProgress {
  const previous = current ?? newReviewProgress()
  const lastReviewedAt = now.toISOString()
  const recalled = rating >= 4
  if (recalled && current && !current.hard && current.repetitions > 0 && current.interval > 0 && !isDue(current, now.getTime())) {
    return { ...current, lastReviewedAt }
  }

  const lastInterval = previous.repetitions > 0 && !previous.hard ? previous.interval : 0
  const next = nextInterval(lastInterval)
  const interval = rating === 5 ? nextInterval(next) : rating === 4 ? next : rating === 2 ? 1 : 0
  const due = new Date(now)
  if (rating === 0) due.setTime(now.getTime() + retryMinutes * 60_000)
  else due.setDate(due.getDate() + interval)

  return {
    ...previous,
    repetitions: recalled ? previous.repetitions + 1 : 0,
    interval,
    dueAt: due.toISOString(),
    lastReviewedAt,
    lapses: previous.lapses + Number(!recalled),
    hard: !recalled,
  }
}

export function reviewTimingLabel(current: ReviewProgress | undefined, next: ReviewProgress) {
  if (next.dueAt === current?.dueAt && next.repetitions === current.repetitions) {
    return nextDateFormat.format(new Date(next.dueAt))
  }
  if (next.interval === 0) return `через ${retryMinutes} мин`
  if (next.interval === 1) return 'завтра'
  const plural = dayPlural.select(next.interval)
  const unit = plural === 'one' ? 'день' : plural === 'few' ? 'дня' : 'дней'
  return `через ${next.interval} ${unit}`
}

export function isDue(progress?: ReviewProgress, now = Date.now()) {
  return !progress || Date.parse(progress.dueAt) <= now
}
