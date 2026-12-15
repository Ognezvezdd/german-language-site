import { useMemo, useState } from 'react'
import { CheckCircle2, Layers3, RotateCcw, Speaker, Sparkles } from 'lucide-react'
import type { LearningStore } from '../hooks/useLearningStore'
import type { DailyStudyMode, HomeStudyMode, LearningState, LessonSet, LessonStudyScope, StudyEntry, Word } from '../types'
import { isDue, reviewCard, reviewTimingLabel, type ReviewRating } from '../lib/review'
import { dailyStudyIds, lessonIdByWord, lessonSessionKey, lessonWordImportance, orderLessons, orderLessonWords, pendingStudyMistakes, quickStudyPlan, recordLessonResult, recordMistake, shortApproachSize, todayQueue, updateStudyMistakes } from '../lib/study'
import { blocks, currentPlan, recordPractice } from '../lib/plan'
import { localDateKey } from '../lib/storage'
import { Badge, Button, Card, Chip, EmptyState, PageHeader, Progress } from '../components/ui'

type Mode = HomeStudyMode | 'due' | 'new' | 'hard' | 'lesson'
const entryFor = (id: string): StudyEntry => ({ id, direction: 'de-ru' })
const ratings: { value: ReviewRating; label: string; color: string }[] = [
  { value: 0, label: 'Забыл', color: 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/35 dark:text-red-300' },
  { value: 2, label: 'С трудом', color: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/35 dark:text-amber-300' },
  { value: 4, label: 'Знаю', color: 'border-sage bg-sage/20 text-ink hover:bg-sage/35' },
  { value: 5, label: 'Легко', color: 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/35 dark:text-sky-300' },
]

function isDailyMode(mode: Mode): mode is DailyStudyMode {
  return mode === 'today' || mode === 'quick' || mode === 'review'
}

function speak(text: string) {
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'de-DE'
  utterance.rate = .84
  speechSynthesis.speak(utterance)
}

function cardLabel(word: Word) {
  return <>{word.article && <><span className="text-accent">{word.article}</span>{' '}</>}{word.lemma}{word.plural && <span className="text-muted">, {word.plural}</span>}</>
}

export function StudyPage({ store, homeMode, lessonSetId, lessonScope, startToday, openLessonSets, openHome }: {
  store: LearningStore
  homeMode?: HomeStudyMode
  lessonSetId?: string
  lessonScope: LessonStudyScope
  startToday: () => void
  openLessonSets: () => void
  openHome: () => void
}) {
  const { words, state, setState, markActive } = store
  const lessonSet = state.lessonSets.find((set) => set.id === lessonSetId)
  const lessonByWord = useMemo(() => lessonIdByWord(state.lessonSets), [state.lessonSets])
  const dueCount = words.filter((word) => state.review[word.id] && isDue(state.review[word.id])).length
  const newCount = words.filter((word) => !state.review[word.id]).length
  const hardCount = words.filter((word) => state.review[word.id]?.hard).length
  const initialMode: Mode = lessonSetId ? 'lesson' : homeMode ?? (dueCount ? 'due' : 'new')
  const sessionKey = lessonSet ? lessonSessionKey(lessonSet.id, lessonScope) : undefined
  const [mode, setMode] = useState<Mode>(initialMode)
  const [approachSize, setApproachSize] = useState(() => shortApproachSize(state))
  const savedSession = sessionKey ? state.lessonSessions?.[sessionKey] : undefined
  const savedAnswered = savedSession?.remaining.length ? savedSession.answered : 0
  const [approach, setApproach] = useState(() => startApproach(initialMode))
  const { deck, answeredBefore } = approach
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [misses, setMisses] = useState(0)
  const [mistakes, setMistakes] = useState<StudyEntry[]>([])
  const [mistakePass, setMistakePass] = useState<{ deck: StudyEntry[]; index: number } | null>(null)

  function startApproach(next: Mode) {
    const now = Date.now()
    const day = localDateKey(new Date(now))
    if (next === 'today') {
      const plan = currentPlan(words, state, new Date(now))
      return { plan, deck: plan.entries.slice(plan.answered), answeredBefore: plan.answered, day }
    }
    if (next === 'quick') {
      const { ids, answered } = quickStudyPlan(todayQueue(words, state, now).ids, state, day)
      return { deck: ids.map(entryFor), answeredBefore: answered, day }
    }
    return {
      deck: makeDeck(next, words, state, lessonSet, lessonScope),
      answeredBefore: next === 'lesson' ? savedAnswered : 0,
      day,
    }
  }

  function chooseMode(next: Mode) {
    if (next === 'lesson' && !lessonSet) {
      openLessonSets()
      return
    }
    if (next === 'today' && homeMode !== 'today') {
      startToday()
      return
    }
    setMode(next)
    setApproachSize(shortApproachSize(state))
    setApproach(startApproach(next))
    setIndex(0)
    setRevealed(false)
    setMisses(0)
    setMistakes([])
    setMistakePass(null)
    window.scrollTo(0, 0)
  }

  const currentEntry = mistakePass ? mistakePass.deck[mistakePass.index] : deck[index]
  const current = words.find((word) => word.id === currentEntry?.id)
  const complete = deck.length > 0 && index >= deck.length
  const planned = mode === 'today'
  const firstBlock = deck[0]?.block
  const boundary = firstBlock === undefined ? approachSize : deck.filter(entry => entry.block === firstBlock).length
  const paused = !complete && (planned && index >= boundary || mode === 'lesson' && index >= approachSize)
  const lessonMode = mode === 'lesson'
  const daily = isDailyMode(mode)
  const reviewingMistakes = mode === 'mistakes' || Boolean(mistakePass)
  const quickOffset = planned || mode === 'quick' ? answeredBefore : 0
  const displayIndex = mistakePass?.index ?? quickOffset + index
  const displayTotal = mistakePass?.deck.length ?? (lessonMode ? Math.min(approachSize, deck.length) : quickOffset + deck.length)
  const progress = displayTotal ? displayIndex / displayTotal * 100 : 0
  const reverse = currentEntry?.direction === 'ru-de'
  const updatesSchedule = !currentEntry?.practiceOnly && (!lessonMode || reverse)
  const currentReview = current && state.review[current.id]
  const scheduledReview = daily && Boolean(current && state.review[current.id]?.lastReviewedAt)
  const sourceSet = state.lessonSets.find((set) => set.id === lessonByWord.get(current?.id ?? ''))
  const pendingCount = mode === 'mistakes' ? pendingStudyMistakes(state, words).length : 0
  const canContinue = planned ? paused : mode === 'mistakes' ? pendingCount > 0 : !daily || (complete && dailyStudyIds(mode, words, state).length > 0)

  function startMistakePass() {
    setMistakePass({ deck: mistakes, index: 0 })
    setRevealed(false)
    window.scrollTo(0, 0)
  }

  function rate(quality: ReviewRating) {
    if (!current || !currentEntry) return
    const now = new Date()
    const updatedAt = now.toISOString()
    const mistakeEntry = updatesSchedule ? currentEntry : { ...currentEntry, practiceOnly: true }
    if (mode !== 'mistakes') setMistakes((previous) => recordMistake(previous, mistakeEntry, quality))
    if (reviewingMistakes) {
      setState((previous) => {
        const studyMistakes = updateStudyMistakes(previous, mistakeEntry, quality, updatedAt)
        const review = updatesSchedule ? reviewCard(previous.review[current.id], quality, now) : undefined
        if (!review) return { ...previous, ...recordPractice(previous, currentEntry, quality, updatedAt), studyMistakes }
        return {
          ...previous,
          ...recordPractice(previous, currentEntry, quality, updatedAt),
          studyMistakes,
          review: { ...previous.review, [current.id]: review },
          lessonSets: sourceSet ? previous.lessonSets.map((set) => set.id === sourceSet.id
            ? { ...recordLessonResult(set, current.id, quality), lastPracticedAt: updatedAt }
            : set) : previous.lessonSets,
        }
      })
      if (mistakePass) {
        const next = mistakePass.index + 1
        setMistakePass(next < mistakePass.deck.length ? { ...mistakePass, index: next } : null)
      } else {
        if (quality < 3) setMisses((previous) => previous + 1)
        setIndex((value) => value + 1)
      }
      markActive()
      setRevealed(false)
      window.scrollTo(0, 0)
      return
    }
    const repeat = lessonMode && reverse && quality < 3 && !currentEntry.retry
    const nextDeck: StudyEntry[] = repeat ? [...deck, { ...currentEntry, block: undefined, retry: true }] : deck
    const remaining = nextDeck.slice(index + 1)
    if (repeat) setApproach((previous) => ({ ...previous, deck: nextDeck }))
    setState((previous) => {
      const review = updatesSchedule ? reviewCard(previous.review[current.id], quality, now) : undefined
      let lessonSessions = previous.lessonSessions
      if (lessonMode && sessionKey) {
        lessonSessions = {
          ...previous.lessonSessions,
          [sessionKey]: {
            remaining,
            answered: answeredBefore + index + 1,
            updatedAt,
          },
        }
      }
      const setId = lessonMode ? lessonSetId : sourceSet?.id
      return {
        ...previous,
        ...recordPractice(previous, currentEntry, quality, updatedAt),
        dayPlan: planned && approach.plan ? {
          ...approach.plan, answered: answeredBefore + index + 1, updatedAt,
        } : previous.dayPlan,
        review: review ? { ...previous.review, [current.id]: review } : previous.review,
        studyMistakes: updateStudyMistakes(previous, mistakeEntry, quality, updatedAt),
        lessonSessions,
        quickSession: mode === 'quick' ? {
          day: approach.day,
          size: approachSize,
          remaining,
          answered: answeredBefore + index + 1,
          updatedAt,
        } : previous.quickSession,
        lessonSets: setId ? previous.lessonSets.map((set) => {
          if (set.id !== setId) return set
          const result = review ? recordLessonResult(set, current.id, quality) : set
          return {
            ...result,
            lastPracticedAt: updatedAt,
            practiceCount: set.practiceCount + Number(lessonMode && remaining.length === 0),
          }
        }) : previous.lessonSets,
      }
    })
    markActive()
    if (quality < 3) setMisses((previous) => previous + 1)
    setIndex((value) => value + 1)
    setRevealed(false)
    window.scrollTo(0, 0)
  }

  const pageTitle = reviewingMistakes ? 'Работа над ошибками'
    : mode === 'review' ? 'Повторить знакомое'
    : mode === 'quick' ? 'Быстрый подход'
    : mode === 'today' ? 'Карточки на сегодня'
    : lessonMode && lessonSet ? lessonSet.title : 'Карточки'
  const pageDescription = reviewingMistakes ? 'Сложные ответы останутся в списке. Срок следующего повтора указан на кнопке.'
    : planned ? 'Сначала пойми пример. На обратной карточке скажи фразу по-немецки вслух.'
    : lessonMode ? 'Сначала пойми слова, затем вспомни их по-немецки. Повтор назначается во втором круге.'
    : mode === 'review' ? 'Слова, которые уже пора повторить. Сначала идут слова из занятий.'
    : 'Открой ответ и оцени, насколько легко вспомнилось слово.'

  return <div className="animate-slide-up">
    <PageHeader
      eyebrow={reviewingMistakes ? 'Дополнительная практика' : lessonMode ? 'Закрепление после занятия' : 'Интервальные повторения'}
      title={pageTitle}
      description={pageDescription}
      action={mistakePass
        ? <Button variant="secondary" onClick={() => { setMistakePass(null); setRevealed(false); window.scrollTo(0, 0) }}>К итогу</Button>
        : planned && !complete && !paused ? <Button variant="ghost" onClick={openHome}>Продолжить позже</Button>
        : mode === 'mistakes' ? <Button variant="secondary" onClick={openHome}>На главную</Button>
        : lessonMode ? <Button variant="secondary" onClick={openLessonSets} aria-label="Все наборы"><Layers3 size={17} /><span className="hidden sm:inline">Все наборы</span></Button> : undefined}
    />
    {!reviewingMistakes && !planned && <div className="scrollbar-none -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      <Chip active={false} onClick={() => chooseMode('today')}>Сегодня</Chip>
      <Chip active={mode === 'due'} onClick={() => chooseMode('due')}>К повторению · {dueCount}</Chip>
      <Chip active={mode === 'new'} onClick={() => chooseMode('new')}>Новые · {newCount}</Chip>
      <Chip active={mode === 'hard'} onClick={() => chooseMode('hard')}>Сложные · {hardCount}</Chip>
      <Chip active={mode === 'lesson'} onClick={() => chooseMode('lesson')}>После занятия</Chip>
    </div>}

    {planned && !deck.length && answeredBefore > 0 ? <Card className="p-6 text-center">
      <h2 className="mb-4 font-display text-2xl">План на сегодня выполнен</h2>
      <Button onClick={openHome}>На главную</Button>
    </Card> : !deck.length ? <EmptyState
      icon={mode === 'lesson' ? <Layers3 size={22} /> : <CheckCircle2 size={22} />}
      title={mode === 'mistakes' ? 'Ошибок для разбора нет' : mode === 'review' ? 'Все знакомые слова повторены' : mode === 'hard' ? 'Сложных слов пока нет' : mode === 'lesson' ? 'Нет карточек для тренировки' : mode === 'new' ? 'Новые слова закончились' : 'Готовых карточек пока нет'}
      text={mode === 'mistakes' ? 'Здесь появятся карточки с ответами «Забыл» и «С трудом».'
        : mode === 'lesson' ? 'Открой список наборов, чтобы выбрать, что повторить.' : 'Новые слова и карточки с подошедшим сроком появятся в очереди «Сегодня».'}
      action={mode === 'lesson' ? <Button onClick={openLessonSets}>К наборам</Button> : <Button onClick={openHome}>На главную</Button>}
    /> : !mistakePass && (complete || paused) ? <Card className="mx-auto max-w-2xl p-7 text-center sm:p-10">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-sage/40"><Sparkles size={28} /></div>
      <h2 className="mt-5 font-display text-3xl font-semibold">{planned && complete ? 'План на сегодня выполнен' : 'Подход завершён'}</h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-muted">
        {mode === 'mistakes'
          ? `Разобрано: ${index - misses} из ${index}. ${pendingCount ? `Ошибок в списке: ${pendingCount}.` : 'Все ошибки разобраны.'}`
          : planned ? paused ? `Сохранено ответов: ${displayIndex} из ${displayTotal}. Можно продолжить позже.` : 'На сегодня достаточно. Завтра будет новый короткий план.'
          : paused
          ? `Ответы сохранены. В наборе осталось карточек: ${deck.length - index}.`
          : lessonMode
          ? `Пройдено карточек: ${answeredBefore + deck.length}. Сложных слов в наборе: ${lessonSet?.difficultWordIds.length ?? 0}.`
          : `Ответы сохранены: ${quickOffset + index} из ${quickOffset + deck.length}.`}
      </p>
      {store.user && store.cloudStatus === 'error' && <div className="mx-auto mt-4 flex max-w-md flex-wrap items-center justify-center gap-2 text-sm text-muted" role="status">
        <span>Ответы сохранены на этом устройстве. Синхронизация не завершилась.</span>
        <Button variant="secondary" onClick={() => void store.syncNow()}>Повторить синхронизацию</Button>
      </div>}
      {mode !== 'mistakes' && misses > 0 && mistakes.length === 0 && <p className="mt-2 text-sm text-muted">Все ошибки этого подхода разобраны.</p>}
      <div className="mt-7 flex flex-col flex-wrap justify-center gap-2 sm:flex-row">
        {mistakes.length > 0 && <Button onClick={startMistakePass}>Повторить ошибки · {mistakes.length}</Button>}
        {canContinue && <Button variant="secondary" onClick={() => chooseMode(mode)}><RotateCcw size={17} />{paused ? 'Следующая порция' : 'Ещё один подход'}</Button>}

        {mode === 'lesson' && <Button onClick={openLessonSets}>К наборам</Button>}
        {daily && <Button variant={planned && complete ? 'primary' : 'ghost'} onClick={openHome}>На главную</Button>}
      </div>
    </Card> : !current ? <EmptyState icon={<Layers3 />} title="Карточка недоступна" text="Проверь синхронизацию в аккаунте. Ответы сохранены." action={<Button onClick={openHome}>На главную</Button>} /> : <div className="mx-auto max-w-3xl">
      <div className="mb-3 flex items-center justify-between gap-2 px-1 text-xs font-semibold text-muted">
        <span className="shrink-0">{displayIndex + 1} из {displayTotal}</span>
        <span className="min-w-0 text-right [overflow-wrap:anywhere]">
          {reviewingMistakes ? sourceSet?.title ?? 'Повтор ошибки'
            : lessonMode
            ? currentEntry.retry ? 'Повтор ошибки' : reverse ? 'Круг 2 · вспомнить' : 'Круг 1 · понять'
            : daily ? [sourceSet?.title ?? (current.custom ? 'Добавленные слова' : 'Частотный словарь'), scheduledReview ? 'Повтор по плану' : 'Новое слово'].join(' · ')
            : mode === 'due' ? 'Повторение' : mode === 'hard' ? 'Сложные слова' : 'Новые слова'}
        </span>
      </div>
      <Progress value={progress} className="mb-4" />
      <Card className="min-h-[480px] overflow-hidden p-5 sm:min-h-[520px] sm:p-8">
        <div key={`${current.id}-${currentEntry.direction}-${displayIndex}`} className="flex min-h-[430px] flex-col animate-card-in sm:min-h-[456px]">
          <div className="flex items-center justify-between gap-3 [overflow-wrap:anywhere]"><div className="flex min-w-0 flex-wrap gap-2"><Badge tone="blue">{current.level}</Badge><Badge>{current.partOfSpeech}</Badge>{(lessonMode || planned || reviewingMistakes) && <Badge tone="yellow">{reverse ? 'RU → DE' : 'DE → RU'}</Badge>}</div>{(!reverse || revealed) && <button onClick={() => speak(current.lemma)} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line text-muted hover:text-ink" aria-label="Озвучить"><Speaker size={19} /></button>}</div>
          <div className={`flex flex-1 flex-col justify-center ${revealed ? 'py-6' : 'py-10'}`}>
            <h2 lang={reverse ? 'ru' : 'de'} className={`hyphens-auto text-center font-semibold tracking-[-.025em] [overflow-wrap:anywhere] ${reverse ? 'text-3xl sm:text-4xl' : 'font-display text-[clamp(2rem,10vw,3rem)] sm:text-6xl'}`}>{reverse ? current.translation : cardLabel(current)}</h2>
            <div className="mt-7 rounded-2xl bg-paper p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div className="min-w-0 [overflow-wrap:anywhere]"><p lang={reverse ? 'ru' : 'de'} className={reverse ? 'text-base leading-7 text-muted' : 'font-display text-xl leading-relaxed sm:text-2xl'}>{reverse ? current.exampleTranslation : current.example}</p>{revealed && <p lang={reverse ? 'de' : 'ru'} className="mt-2 animate-slide-up text-sm leading-6 text-muted">{reverse ? current.example : current.exampleTranslation}</p>}</div>{(!reverse || revealed) && <button onClick={() => speak(current.example)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:text-ink" aria-label="Озвучить пример"><Speaker size={17} /></button>}</div></div>
            {!revealed && <p className="mt-5 text-center text-sm text-muted">{reverse ? 'Скажи по-немецки вслух' : 'Попробуй понять слово по контексту'}</p>}
            {revealed && <div className="mt-8 animate-slide-up [overflow-wrap:anywhere]"><div className="h-px bg-line" /><div lang={reverse ? 'de' : 'ru'} className="mt-7 hyphens-auto text-center text-2xl font-bold sm:text-3xl">{reverse ? cardLabel(current) : current.translation}</div>{current.forms && <p className="mt-5 text-center text-sm text-muted"><span className="mr-2 font-semibold uppercase tracking-wide">Формы</span>{current.forms}</p>}</div>}
          </div>
          {!revealed ? <Button onClick={() => setRevealed(true)} className="w-full py-3.5">Показать ответ</Button> : <div><p className="mb-2 text-center text-xs font-medium text-muted">Насколько легко вспомнилось?</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ratings.map(({ value, label, color }) => <button key={value} onClick={() => rate(value)}
              className={`rounded-2xl border px-2 py-3 text-sm font-semibold transition ${color}`}>
              <span className="block">{label}</span>
              {updatesSchedule && <span className="mt-1 block text-xs font-medium opacity-70">
                {reviewTimingLabel(currentReview, reviewCard(currentReview, value))}
              </span>}
            </button>)}
          </div></div>}
        </div>
      </Card>
    </div>}
  </div>
}

function lessonDeck(set: LessonSet, scope: LessonStudyScope, state: LearningState, available: Set<string>): StudyEntry[] {
  const saved = state.lessonSessions?.[lessonSessionKey(set.id, scope)]
  if (saved?.remaining.length) {
    if (saved.remaining.some(e => e.block !== undefined)) return saved.remaining.filter(e => available.has(e.id))
    return saved.remaining.filter(({ id }) => available.has(id)).sort((a, b) =>
      Number(Boolean(a.retry)) - Number(Boolean(b.retry))
      || Number(a.direction === 'ru-de') - Number(b.direction === 'ru-de')
      || lessonWordImportance(state, b.id) - lessonWordImportance(state, a.id))
  }
  const ids = scope === 'difficult' ? set.difficultWordIds : set.wordIds
  const ordered = orderLessonWords(ids, state, set.difficultWordIds).filter((id) => available.has(id))
  return blocks(ordered, () => true, 5)
}

function makeDeck(mode: Mode, words: Word[], state: LearningState, lessonSet: LessonSet | undefined, scope: LessonStudyScope): StudyEntry[] {
  if (mode === 'lesson') return lessonSet ? lessonDeck(lessonSet, scope, state, new Set(words.map((word) => word.id))) : []
  if (mode === 'mistakes') return pendingStudyMistakes(state, words).slice(0, shortApproachSize(state))
  if (isDailyMode(mode)) return dailyStudyIds(mode, words, state).map(entryFor)
  const { review } = state
  const lessonOrder = new Map(orderLessons(state.lessonSets).flatMap((set) => orderLessonWords(set.wordIds, state)).map((id, index) => [id, index]))
  const compareLessons = (a: Word, b: Word) => (lessonOrder.get(a.id) ?? Infinity) - (lessonOrder.get(b.id) ?? Infinity)
  if (mode === 'due') return words.filter((word) => review[word.id] && isDue(review[word.id])).sort((a, b) => compareLessons(a, b) || Date.parse(review[a.id].dueAt) - Date.parse(review[b.id].dueAt)).slice(0, 30).map(({ id }) => entryFor(id))
  if (mode === 'hard') return words.filter((word) => review[word.id]?.hard).sort((a, b) => compareLessons(a, b) || review[b.id].lapses - review[a.id].lapses).slice(0, 30).map(({ id }) => entryFor(id))
  return words.filter((word) => !review[word.id]).sort((a, b) => compareLessons(a, b) || a.rank - b.rank).slice(0, state.dailyGoal).map(({ id }) => entryFor(id))
}
