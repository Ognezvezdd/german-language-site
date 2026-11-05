import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Layers3, RotateCcw, Speaker, Sparkles } from 'lucide-react'
import type { LearningStore } from '../hooks/useLearningStore'
import type { LessonSet, LessonStudyScope, Word } from '../types'
import { isDue, reviewCard, reviewLessonCard } from '../lib/sm2'
import { Badge, Button, Card, Chip, EmptyState, PageHeader, Progress } from '../components/ui'

type Mode = 'due' | 'new' | 'hard' | 'lesson'
type Direction = 'de-ru' | 'ru-de'
type StudyEntry = { id: string; direction: Direction; retry?: boolean }

function speak(text: string) {
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'de-DE'
  utterance.rate = .84
  speechSynthesis.speak(utterance)
}

function cardLabel(word: Word) {
  return <>{word.article && <span className="mr-2 text-accent">{word.article}</span>}{word.lemma}{word.plural && <span className="ml-2 text-muted">, {word.plural}</span>}</>
}

export function StudyPage({ store, lessonSetId, lessonScope = 'all', openLessonSets }: { store: LearningStore; lessonSetId?: string | null; lessonScope?: LessonStudyScope; openLessonSets: () => void }) {
  const { words, state, setState, markActive } = store
  const lessonSet = state.lessonSets.find((set) => set.id === lessonSetId)
  const dueCount = useMemo(() => words.filter((word) => state.review[word.id] && isDue(state.review[word.id])).length, [words, state.review])
  const newCount = useMemo(() => words.filter((word) => !state.review[word.id]).length, [words, state.review])
  const hardCount = useMemo(() => words.filter((word) => state.review[word.id]?.hard).length, [words, state.review])
  const lessonWordCount = useMemo(() => state.lessonSets.filter((set) => !set.archived).reduce((total, set) => total + set.wordIds.length, 0), [state.lessonSets])
  const initialMode: Mode = lessonSet ? 'lesson' : dueCount ? 'due' : 'new'
  const [mode, setMode] = useState<Mode>(initialMode)
  const [deck, setDeck] = useState<StudyEntry[]>(() => makeDeck(initialMode, words, state.review, state.lessonSets, lessonSet, lessonScope))
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [results, setResults] = useState({ again: 0, learned: 0 })
  const [difficultIds, setDifficultIds] = useState<string[]>([])
  const [requeuedIds, setRequeuedIds] = useState<string[]>([])

  useEffect(() => {
    const nextMode: Mode = lessonSetId && lessonSet ? 'lesson' : dueCount ? 'due' : 'new'
    setMode(nextMode)
    setDeck(makeDeck(nextMode, words, state.review, state.lessonSets, lessonSet, lessonScope))
    setIndex(0)
    setRevealed(false)
    setResults({ again: 0, learned: 0 })
    setDifficultIds([])
    setRequeuedIds([])
  }, [lessonSetId, lessonScope])

  function chooseMode(next: Mode) {
    if (next === 'lesson' && !lessonSet) {
      openLessonSets()
      return
    }
    setMode(next)
    setDeck(makeDeck(next, words, state.review, state.lessonSets, lessonSet, lessonScope))
    setIndex(0)
    setRevealed(false)
    setResults({ again: 0, learned: 0 })
    setDifficultIds([])
    setRequeuedIds([])
  }

  const currentEntry = deck[index]
  const current = words.find((word) => word.id === currentEntry?.id)
  const complete = deck.length > 0 && index >= deck.length
  const progress = deck.length ? (index / deck.length) * 100 : 0
  const reverse = mode === 'lesson' && currentEntry?.direction === 'ru-de'

  function rate(quality: number) {
    if (!current || !currentEntry) return
    let nextDeck = deck
    const nextDifficult = new Set(difficultIds)
    const nextRequeued = new Set(requeuedIds)
    if (quality < 3) nextDifficult.add(current.id)
    else if (currentEntry.retry) nextDifficult.delete(current.id)

    if (mode === 'lesson' && currentEntry.direction === 'ru-de' && quality < 3 && !currentEntry.retry && !nextRequeued.has(current.id)) {
      nextDeck = [...deck, { id: current.id, direction: 'ru-de', retry: true }]
      nextRequeued.add(current.id)
      setDeck(nextDeck)
    }

    const finishing = index + 1 >= nextDeck.length
    const finalRound = currentEntry.direction === 'ru-de'
    setState((previous) => ({
      ...previous,
      review: { ...previous.review, [current.id]: mode === 'lesson' ? reviewLessonCard(previous.review[current.id], quality, finalRound) : reviewCard(previous.review[current.id], quality) },
      lessonSets: mode === 'lesson' && lessonSet && finishing ? previous.lessonSets.map((set) => set.id === lessonSet.id ? {
        ...set,
        practiceCount: set.practiceCount + 1,
        lastPracticedAt: new Date().toISOString(),
        difficultWordIds: [...nextDifficult],
        masteredWordIds: set.wordIds.filter((id) => !nextDifficult.has(id)),
      } : set) : previous.lessonSets,
    }))
    markActive()
    setDifficultIds([...nextDifficult])
    setRequeuedIds([...nextRequeued])
    setResults((previous) => ({ again: previous.again + (quality < 3 ? 1 : 0), learned: previous.learned + (quality >= 3 ? 1 : 0) }))
    setIndex((value) => value + 1)
    setRevealed(false)
  }

  const pageTitle = mode === 'lesson' && lessonSet ? lessonSet.title : 'Карточки'
  const pageDescription = mode === 'lesson' ? 'Два быстрых круга: сначала немецкий → русский, затем русский → немецкий. Ошибки вернутся в конце.' : 'Вспомни значение, открой ответ и честно оцени сложность.'

  return <div className="animate-slide-up">
    <PageHeader eyebrow={mode === 'lesson' ? 'Закрепление после занятия' : 'Интервальные повторения · SM-2'} title={pageTitle} description={pageDescription} action={mode === 'lesson' ? <Button variant="secondary" onClick={openLessonSets}><Layers3 size={17} /><span className="hidden sm:inline">Все наборы</span></Button> : undefined} />
    <div className="scrollbar-none -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      <Chip active={mode === 'due'} onClick={() => chooseMode('due')}>На сегодня · {dueCount}</Chip>
      <Chip active={mode === 'new'} onClick={() => chooseMode('new')}>Новые · {newCount}</Chip>
      <Chip active={mode === 'hard'} onClick={() => chooseMode('hard')}>Сложные · {hardCount}</Chip>
      <Chip active={mode === 'lesson'} onClick={() => chooseMode('lesson')}>После занятия · {lessonWordCount}</Chip>
    </div>

    {!deck.length ? <EmptyState icon={mode === 'lesson' ? <Layers3 size={22} /> : <CheckCircle2 size={22} />} title={mode === 'due' ? 'На сегодня всё' : mode === 'hard' ? 'Сложных слов пока нет' : mode === 'lesson' ? 'Выбери набор занятия' : 'Новые слова закончились'} text={mode === 'due' ? 'Повторения появятся здесь в нужный день. Можно пока взять несколько новых слов.' : mode === 'lesson' ? 'Создай набор после репетитора или открой уже сохранённый — слова останутся личными.' : 'Слова попадут сюда автоматически после занятий.'} action={mode === 'lesson' ? <Button onClick={openLessonSets}>Открыть наборы</Button> : mode !== 'new' ? <Button onClick={() => chooseMode('new')}>Учить новые слова</Button> : undefined} /> : complete ? <Card className="mx-auto max-w-2xl p-7 text-center sm:p-10">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-sage/40"><Sparkles size={28} /></div>
      <h2 className="mt-5 font-display text-3xl font-semibold">{mode === 'lesson' ? 'Набор закреплён' : 'Занятие завершено'}</h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-muted">{mode === 'lesson' ? `Пройдено ${deck.length} карточек в двух направлениях. Ошибок в конце: ${difficultIds.length}. Следующее повторение уже добавлено в общий план.` : `Повторено ${deck.length} слов. Уверенно: ${results.learned}, требуют внимания: ${results.again}.`}</p>
      <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row"><Button variant="secondary" onClick={() => chooseMode(mode)}><RotateCcw size={17} />Ещё один подход</Button>{mode === 'lesson' && <Button onClick={openLessonSets}>К наборам</Button>}</div>
    </Card> : current && <div className="mx-auto max-w-3xl">
      <div className="mb-3 flex items-center justify-between px-1 text-xs font-semibold text-muted"><span>{index + 1} из {deck.length}</span><span>{mode === 'lesson' ? currentEntry.retry ? 'Повтор ошибки' : currentEntry.direction === 'de-ru' ? 'Круг 1 · понять' : 'Круг 2 · вспомнить' : mode === 'due' ? 'Повторение' : mode === 'hard' ? 'Сложные слова' : 'Новые слова'}</span></div>
      <Progress value={progress} className="mb-4" />
      <Card className="min-h-[480px] overflow-hidden p-5 sm:min-h-[520px] sm:p-8">
        <div key={`${current.id}-${currentEntry.direction}-${index}`} className="flex min-h-[430px] flex-col animate-card-in sm:min-h-[456px]">
          <div className="flex items-center justify-between gap-3"><div className="flex flex-wrap gap-2"><Badge tone="blue">{current.level}</Badge><Badge>{current.partOfSpeech}</Badge>{mode === 'lesson' && <Badge tone="yellow">{reverse ? 'RU → DE' : 'DE → RU'}</Badge>}</div>{(!reverse || revealed) && <button onClick={() => speak(current.lemma)} className="grid h-11 w-11 place-items-center rounded-2xl border border-line text-muted hover:text-ink" aria-label="Озвучить"><Speaker size={19} /></button>}</div>
          <div className={`flex flex-1 flex-col justify-center ${revealed ? 'py-6' : 'py-10'}`}>
            <h2 className={`text-center font-semibold tracking-[-.025em] ${reverse ? 'text-3xl sm:text-4xl' : 'font-display text-5xl sm:text-6xl'}`}>{reverse ? current.translation : cardLabel(current)}</h2>
            <div className="mt-7 rounded-2xl bg-paper p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className={`${reverse ? 'text-base leading-7 text-muted' : 'font-display text-xl leading-relaxed sm:text-2xl'}`}>{reverse ? current.exampleTranslation : current.example}</p>{revealed && <p className="mt-2 animate-slide-up text-sm leading-6 text-muted">{reverse ? current.example : current.exampleTranslation}</p>}</div>{(!reverse || revealed) && <button onClick={() => speak(current.example)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:text-ink" aria-label="Озвучить пример"><Speaker size={17} /></button>}</div></div>
            {!revealed && <p className="mt-5 text-center text-sm text-muted">{reverse ? 'Вспомни немецкое слово или выражение' : 'Попробуй понять слово по контексту'}</p>}
            {revealed && <div className="mt-8 animate-slide-up"><div className="h-px bg-line" /><div className="mt-7 text-center text-2xl font-bold sm:text-3xl">{reverse ? cardLabel(current) : current.translation}</div>{current.forms && <p className="mt-5 text-center text-sm text-muted"><span className="mr-2 font-semibold uppercase tracking-wide">Формы</span>{current.forms}</p>}</div>}
          </div>
          {!revealed ? <Button onClick={() => setRevealed(true)} className="w-full py-3.5">Показать ответ</Button> : <div><p className="mb-2 text-center text-xs font-medium text-muted">Насколько легко вспомнилось?</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button onClick={() => rate(0)} className="rounded-2xl border border-red-200 bg-red-50 px-2 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-100 dark:border-red-900 dark:bg-red-950/35 dark:text-red-300"><span className="block">Снова</span><span className="mt-1 block text-[10px] font-medium opacity-70">через 10 мин</span></button>
            <button onClick={() => rate(2)} className="rounded-2xl border border-amber-200 bg-amber-50 px-2 py-3 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/35 dark:text-amber-300"><span className="block">Сложно</span><span className="mt-1 block text-[10px] font-medium opacity-70">нужно повторить</span></button>
            <button onClick={() => rate(4)} className="rounded-2xl border border-sage bg-sage/20 px-2 py-3 text-sm font-semibold text-ink transition hover:bg-sage/35"><span className="block">Хорошо</span><span className="mt-1 block text-[10px] font-medium opacity-60">{mode === 'lesson' ? reverse ? 'завтра' : 'через 4 часа' : 'по плану'}</span></button>
            <button onClick={() => rate(5)} className="rounded-2xl border border-sky-200 bg-sky-50 px-2 py-3 text-sm font-semibold text-sky-800 transition hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/35 dark:text-sky-300"><span className="block">Легко</span><span className="mt-1 block text-[10px] font-medium opacity-70">уверенно</span></button>
          </div></div>}
        </div>
      </Card>
    </div>}
  </div>
}

function priorityIds(sets: LessonSet[]) {
  const now = Date.now()
  return new Set(sets.filter((set) => !set.archived && new Date(set.priorityUntil).getTime() > now).flatMap((set) => set.wordIds))
}

function lessonDeck(set: LessonSet, scope: LessonStudyScope) {
  const base = scope === 'difficult' ? set.difficultWordIds : set.wordIds
  const difficult = new Set(set.difficultWordIds)
  const ordered = [...base].sort((a, b) => Number(difficult.has(b)) - Number(difficult.has(a)))
  return [...ordered.map((id) => ({ id, direction: 'de-ru' as const })), ...ordered.map((id) => ({ id, direction: 'ru-de' as const }))]
}

function makeDeck(mode: Mode, words: Word[], review: LearningStore['state']['review'], lessonSets: LessonSet[], lessonSet?: LessonSet, scope: LessonStudyScope = 'all'): StudyEntry[] {
  if (mode === 'lesson') return lessonSet ? lessonDeck(lessonSet, scope) : []
  const priority = priorityIds(lessonSets)
  const asEntries = (ids: string[]) => ids.map((id) => ({ id, direction: 'de-ru' as const }))
  if (mode === 'due') return asEntries(words.filter((word) => review[word.id] && isDue(review[word.id])).sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)) || new Date(review[a.id].dueAt).getTime() - new Date(review[b.id].dueAt).getTime()).slice(0, 30).map((word) => word.id))
  if (mode === 'hard') return asEntries(words.filter((word) => review[word.id]?.hard).sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)) || review[b.id].lapses - review[a.id].lapses).slice(0, 30).map((word) => word.id))
  return asEntries(words.filter((word) => !review[word.id]).sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)) || a.rank - b.rank).slice(0, 15).map((word) => word.id))
}
