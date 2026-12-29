export type Level = 'A1' | 'A2' | 'B1'
export type PageId = 'home' | 'words' | 'lessons' | 'study' | 'grammar' | 'reading' | 'account'
export type LessonStudyScope = 'all' | 'difficult'
export type LessonImportance = 1 | 2 | 3
export type DailyStudyMode = 'today' | 'quick' | 'review'
export type HomeStudyMode = DailyStudyMode | 'mistakes'
export type ApproachSize = 5 | 8 | 12

export type StudyEntry = { id: string; direction: 'de-ru' | 'ru-de'; block?: number; retry?: boolean; practiceOnly?: boolean }

export type StudyMistake = Pick<StudyEntry, 'id' | 'direction' | 'practiceOnly'> & {
  pending: boolean
  updatedAt: string
}

export type LessonSession = {
  remaining: StudyEntry[]
  answered: number
  updatedAt: string
}

export type QuickStudySession = LessonSession & {
  day: string
  size: ApproachSize
}

export type Word = {
  id: string
  rank: number
  raw: string
  lemma: string
  article?: 'der' | 'die' | 'das'
  plural?: string
  partOfSpeech: string
  translation: string
  level: Level
  category: string
  example: string
  exampleTranslation: string
  forms?: string
  custom?: boolean
  lessonSetId?: string
}

export type LessonSet = {
  id: string
  title: string
  lessonDate: string
  createdAt: string
  priorityUntil: string
  wordIds: string[]
  practiceCount: number
  difficultWordIds: string[]
  masteredWordIds: string[]
  lastPracticedAt?: string
  archived?: boolean
  archiveUpdatedAt?: string
}

export type ReviewProgress = {
  repetitions: number
  interval: number
  easeFactor: number
  dueAt: string
  lastReviewedAt?: string
  lapses: number
  hard: boolean
}

export type GrammarProgress = {
  completed: string[]
  mistakes: Record<string, number>
}

export type ReadingProgress = {
  completed: string[]
  answers: Record<string, number>
  savedWords: string[]
}

export type LearningState = {
  version: 1
  review: Record<string, ReviewProgress>
  customWords: Word[]
  lessonSets: LessonSet[]
  lessonImportance?: Partial<Record<string, { value: LessonImportance; updatedAt: string }>>
  lessonSessions?: Partial<Record<string, LessonSession>>
  dayPlan?: DayPlan
  spokenAt?: Record<string, string>
  seenAt?: Record<string, string>
  quickSession?: QuickStudySession
  studyMistakes?: Partial<Record<string, StudyMistake>>
  approachSize?: { value: ApproachSize; updatedAt: string }
  grammar: GrammarProgress
  reading: ReadingProgress
  activeDays: string[]
  dailyGoal: number
  theme: 'light' | 'dark' | 'system'
  lastSyncedAt?: string
}

export type GrammarExercise = {
  id: string
  prompt: string
  options: string[]
  answer: number
  explanation: string
}

export type GrammarTable = {
  title?: string
  headers: string[]
  rows: string[][]
  note?: string
}

export type GrammarTopic = {
  id: string
  level: Level
  title: string
  subtitle: string
  summary: string
  formula?: string
  rules: string[]
  tips?: string[]
  tables?: GrammarTable[]
  examples: { de: string; ru: string }[]
  exercises: GrammarExercise[]
}

export type ReadingText = {
  id: string
  level: Level
  title: string
  kicker: string
  minutes: number
  text: string[]
  glossary: { word: string; translation: string }[]
  questions: { prompt: string; options: string[]; answer: number }[]
}

export type PlanSize = 5 | 10 | 20
export type DayPlan = {
  day: string
  size: PlanSize
  entries: StudyEntry[]
  answered: number
  updatedAt: string
}
