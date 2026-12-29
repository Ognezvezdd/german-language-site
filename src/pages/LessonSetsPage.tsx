import { useMemo, useState } from 'react'
import { Archive, BookOpenCheck, CalendarDays, Clock3, Layers3, Plus, Search, Sparkles, X } from 'lucide-react'
import type { LearningStore } from '../hooks/useLearningStore'
import type { LessonSet, LessonStudyScope } from '../types'
import { stages } from '../lib/plan'
import { localDateKey } from '../lib/storage'
import { lessonSessionKey, lessonWordImportance, orderLessonWords, shortApproachSize } from '../lib/study'
import { matchesLessonWord, parseLessonWordImport } from '../lib/words'
import { Badge, Button, Card, Chip, EmptyState, Field, Modal, PageHeader, Progress, inputClass, textareaClass } from '../components/ui'
import { WordImportance } from '../components/WordImportance'
import { ApproachLength } from '../components/ApproachLength'

const lessonImportExamples = [
  'der Termin, -e | встреча | сущ. | A2 | Ich habe morgen einen Termin. | Завтра у меня встреча. | 3',
  'sich verabreden | договариваться о встрече | глаг. | A2 | Wir verabreden uns für Samstag. | Мы договариваемся встретиться в субботу. | 2',
]

function newId() {
  return `lesson-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`}`
}

function priorityLabel(priorityUntil: string) {
  const hours = Math.max(0, Math.ceil((new Date(priorityUntil).getTime() - Date.now()) / 3_600_000))
  if (!hours) return 'обычный режим'
  if (hours < 24) return `приоритет ещё ${hours} ч`
  return `приоритет ещё ${Math.ceil(hours / 24)} дн.`
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date(`${value}T12:00:00`))
}

export function LessonSetsPage({ store, startStudy }: { store: LearningStore; startStudy: (setId: string, scope?: LessonStudyScope) => void }) {
  const { state, setState, words, markActive } = store
  const [createOpen, setCreateOpen] = useState(false)
  const [editSetId, setEditSetId] = useState<string>()
  const [view, setView] = useState<'active' | 'archive'>('active')
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('Занятие с репетитором')
  const [lessonDate, setLessonDate] = useState(localDateKey())
  const [importText, setImportText] = useState('')
  const [error, setError] = useState('')
  const [importError, setImportError] = useState('')

  const wordById = useMemo(() => new Map(words.map((word) => [word.id, word])), [words])
  const editSet = state.lessonSets.find((set) => set.id === editSetId)
  const [editWordIds, setEditWordIds] = useState<string[]>([])
  const orderedSets = useMemo(() => [...state.lessonSets]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [state.lessonSets])
  const visibleSets = orderedSets.filter((set) => view === 'archive' ? set.archived : !set.archived)
  const [filter, setFilter] = useState<'all' | 'duplicates' | 'unrated' | 'high'>('all')
  const repeats = useMemo(() => {
    const seen = new Set<string>()
    const repeated = new Set<string>()
    for (const set of orderedSets) for (const id of set.wordIds) {
      const key = wordById.get(id)?.lemma.trim().toLowerCase()
      if (!key) continue
      if (seen.has(key)) repeated.add(key)
      seen.add(key)
    }
    return repeated
  }, [orderedSets, wordById])
  const query = search.trim()
  const searching = Boolean(query) || filter !== 'all'
  const searchResults = useMemo(() => searching ? orderedSets.flatMap((set) => {
    const matches = orderLessonWords(set.wordIds, state)
      .flatMap((id) => wordById.get(id) ?? [])
      .filter(word => !query || matchesLessonWord(word, query))
      .filter(word => filter === 'all' || (filter === 'duplicates' ? repeats.has(word.lemma.trim().toLowerCase())
        : filter === 'high' ? lessonWordImportance(state, word.id) === 3 : !state.lessonImportance?.[word.id]))
    return matches.length ? [{ set, matches }] : []
  }) : [], [query, searching, filter, repeats, orderedSets, state, wordById])

  function editImportance(setId: string, wordIds: string[]) {
    setEditSetId(setId)
    setEditWordIds(wordIds)
  }

  function createSet() {
    const cleanTitle = title.trim()
    if (!cleanTitle || !lessonDate) {
      setError('Укажите название и дату занятия.')
      return
    }
    const setId = newId()
    const parsed = parseLessonWordImport(importText, { category: `Занятие: ${cleanTitle}`, lessonSetId: setId })
    if (!parsed.entries) {
      setImportError(parsed.error)
      return
    }
    const addedWords = parsed.entries.map(({ word }) => word)
    const now = new Date()
    const createdAt = now.toISOString()
    const lessonImportance = Object.fromEntries(parsed.entries.map(({ word, importance }) =>
      [word.id, { value: importance, updatedAt: createdAt }]))
    const priorityUntil = new Date(now.getTime() + 48 * 3_600_000)
    const lessonSet: LessonSet = {
      id: setId,
      title: cleanTitle,
      lessonDate,
      createdAt,
      priorityUntil: priorityUntil.toISOString(),
      wordIds: addedWords.map((word) => word.id),
      practiceCount: 0,
      difficultWordIds: [],
      masteredWordIds: [],
    }
    setState((current) => ({
      ...current,
      customWords: [...addedWords, ...current.customWords],
      lessonSets: [lessonSet, ...current.lessonSets],
      lessonImportance: { ...current.lessonImportance, ...lessonImportance },
    }))
    markActive()
    setCreateOpen(false)
    setImportText('')
    setError('')
    setImportError('')
    setTitle('Занятие с репетитором')
    setLessonDate(localDateKey())
    startStudy(setId)
  }

  function toggleArchive(setId: string) {
    setState((current) => ({
      ...current,
      lessonSets: current.lessonSets.map((set) => set.id === setId ? { ...set, archived: !set.archived, archiveUpdatedAt: new Date().toISOString() } : set),
    }))
  }

  function addPriorityDay(setId: string) {
    setState((current) => ({
      ...current,
      lessonSets: current.lessonSets.map((set) => {
        if (set.id !== setId) return set
        const savedUntil = new Date(set.priorityUntil).getTime()
        const extensionStart = Math.max(Date.now(), Number.isFinite(savedUntil) ? savedUntil : 0)
        return { ...set, priorityUntil: new Date(extensionStart + 24 * 3_600_000).toISOString() }
      }),
    }))
  }

  return <div className="animate-slide-up">
    <PageHeader eyebrow="Личные наборы" title="После занятия" description="Добавляй слова с уроков и тренируй их короткими подходами. Новые наборы получают приоритет на 48 часов." action={<Button aria-label="Новое занятие" disabled={store.restoring} onClick={() => setCreateOpen(true)} className="px-3.5 sm:px-4"><Plus size={18} /><span className="hidden sm:inline">Новое занятие</span></Button>} />

    <Card className="mb-5 overflow-hidden border-sage/70 bg-sage/15 p-5 sm:p-6">
      <div className="flex items-start gap-4"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-sage/45"><BookOpenCheck size={21} /></div><div><p className="font-bold">{store.restoring ? 'Загружаем занятия…' : !store.user ? 'Наборы на этом устройстве' :
        store.cloudStatus === 'loading' ? 'Синхронизация…' : store.cloudStatus === 'synced'
          ? 'Синхронизировано · ' + (store.lastChecked?.toLocaleTimeString('ru-RU') ?? '')
          : 'Синхронизация не завершена'}</p><p className="mt-1 text-sm leading-6 text-muted">Архив тоже участвует в плане. Знакомые слова ты уже видел, «Учу» — были трудности, «Закреплены» — два успешных повтора по расписанию.</p></div></div>
      {store.user && <Button variant="secondary" className="mt-3" disabled={store.restoring || store.cloudStatus === 'loading'} onClick={() => void store.syncNow()}>Синхронизировать</Button>}
    </Card>

    <div className="relative mb-4 max-w-xl">
      <Search aria-hidden="true" size={19} className="pointer-events-none absolute left-3.5 top-3.5 text-muted" />
      <input type="search" aria-label="Поиск по словам в занятиях" placeholder="Найти слово или перевод в занятиях…"
        value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} pl-11 pr-12 [&::-webkit-search-cancel-button]:hidden`} />
      {search && <button type="button" aria-label="Очистить поиск" onClick={() => setSearch('')}
        className="absolute right-0.5 top-0.5 grid h-11 w-11 place-items-center rounded-xl text-muted hover:text-ink"><X size={17} /></button>}
    </div>

    <div className="mb-4 flex flex-wrap gap-2">
      {([['all','Все'], ['duplicates','Возможные повторы'], ['unrated','Без оценки'], ['high','Высокая важность']] as const).map(([id,label]) =>
        <Chip key={id} active={filter === id} onClick={() => setFilter(id)}>{label}</Chip>)}
    </div>
    {filter === 'duplicates' && <p className="mb-3 text-sm text-muted">Совпадает написание. Сравни значения перед сменой важности. Все карточки остаются в наборах.</p>}
    {searching ? <section aria-label="Результаты поиска">
      <p role="status" className="mb-3 text-sm text-muted">
        {store.restoring ? 'Загружаем занятия…' : searchResults.length ? `Наборов со совпадениями: ${searchResults.length}` : 'Совпадений нет'}
      </p>
      {!store.restoring && (searchResults.length ? <div className="grid gap-4 lg:grid-cols-2">
        {searchResults.map(({ set, matches }) => <Card key={set.id} className="min-w-0 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-xl font-semibold [overflow-wrap:anywhere]">{set.title}</h2>
              <p className="mt-1 text-xs font-medium text-muted">{formatDate(set.lessonDate)}{set.archived ? ' · Архив' : ''}</p>
            </div>
            <Button variant="secondary" onClick={() => editImportance(set.id, matches.map(({ id }) => id))}>Важность слов</Button>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {matches.map((word) => {
              const importance = lessonWordImportance(state, word.id)
              return <li key={word.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p lang="de" className="font-semibold">{[word.article, word.lemma].filter(Boolean).join(' ')}</p>
                  <p className="text-sm text-muted">{word.translation}</p>
                </div>
                <Badge tone={importance === 3 ? 'yellow' : 'neutral'}>{state.lessonImportance?.[word.id] ? `Важность ${importance}` : 'Без оценки'}</Badge>
              </li>
            })}
          </ul>
        </Card>)}
      </div> : <EmptyState icon={<Search size={22} />} title="Слова не найдены" text="Попробуй часть немецкого слова или перевод. Поиск включает архив." />)}
    </section> : <>
    <div className="mb-4"><ApproachLength value={shortApproachSize(state)} onChange={store.setApproachSize} disabled={store.restoring} /></div>
    <div className="mb-4 flex flex-wrap gap-2"><Chip active={view === 'active'} onClick={() => setView('active')}>Активные · {state.lessonSets.filter((set) => !set.archived).length}</Chip><Chip active={view === 'archive'} onClick={() => setView('archive')}>Архив · {state.lessonSets.filter((set) => set.archived).length}</Chip></div>

    {!visibleSets.length ? <EmptyState icon={<Layers3 size={22} />} title={view === 'active' ? 'Наборов пока нет' : 'Архив пуст'} text={view === 'active' ? 'После следующего занятия вставь список слов — сайт сразу соберёт тренировку в двух направлениях.' : 'Слова архивных наборов по-прежнему появляются в очереди «Сегодня».'} action={view === 'active' ? <Button disabled={store.restoring} onClick={() => setCreateOpen(true)}><Plus size={17} />Создать первый набор</Button> : undefined} /> : <div className="grid gap-4 lg:grid-cols-2">
      {visibleSets.map((set) => {
        const orderedIds = orderLessonWords(set.wordIds, state)
        const setWords = orderedIds.flatMap((id) => wordById.get(id) ?? [])
        const session = state.lessonSessions?.[lessonSessionKey(set.id, 'all')]
        const difficultSession = state.lessonSessions?.[lessonSessionKey(set.id, 'difficult')]
        const counts = stages(set, state)
        const touched = set.wordIds.length - counts.new
        const priority = new Date(set.priorityUntil).getTime() > Date.now()
        return <Card key={set.id} className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><Badge tone={priority ? 'yellow' : 'neutral'}>{priorityLabel(set.priorityUntil)}</Badge>{!set.archived && <button type="button" onClick={() => addPriorityDay(set.id)} aria-label={`Продлить приоритет набора «${set.title}» на один день`} title="Добавить 1 день приоритета" className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[11px] font-bold text-muted transition hover:border-ink/25 hover:text-ink active:scale-95"><Plus size={13} />1 день</button>}{set.practiceCount > 0 && <Badge tone="green">подходов: {set.practiceCount}</Badge>}</div><h2 className="mt-4 font-display text-2xl font-semibold">{set.title}</h2><p className="mt-1 flex items-center gap-2 text-xs font-medium text-muted"><CalendarDays size={14} />{formatDate(set.lessonDate)} · {set.wordIds.length} слов</p></div><button onClick={() => toggleArchive(set.id)} aria-label={set.archived ? 'Вернуть из архива' : 'В архив'} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:bg-line/30 hover:text-ink"><Archive size={17} /></button></div>
          <div className="mt-5 text-xs font-semibold text-muted">
            <p className="mb-2">В работе {touched} из {set.wordIds.length}</p>
            <Progress value={100 * touched / Math.max(1,set.wordIds.length)} />
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              <span>Новые · {counts.new}</span><span>Знакомые · {counts.familiar}</span>
              <span>Учу · {counts.learning}</span><span>Закреплены · {counts.solid}</span>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">{setWords.slice(0, 5).map((word) => <span key={word.id} className="max-w-full rounded-full bg-paper px-2.5 py-1 text-xs font-medium text-muted [overflow-wrap:anywhere]">{word.article ? `${word.article} ` : ''}{word.lemma}</span>)}{setWords.length > 5 && <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-medium text-muted">+{setWords.length - 5}</span>}</div>
          {session && session.remaining.length > 0 && <p className="mt-4 text-sm text-muted">В тренировке пройдено {session.answered} из {session.answered + session.remaining.length} карточек</p>}
          {set.lastPracticedAt && <p className="mt-4 flex items-center gap-2 text-xs text-muted"><Clock3 size={14} />Последний подход: {new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(set.lastPracticedAt))}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button className="basis-full" disabled={store.restoring} onClick={() => startStudy(set.id)}><Sparkles size={17} />{session?.remaining.length ? 'Продолжить набор' : set.practiceCount ? 'Повторить набор' : 'Закрепить сейчас'}</Button>
            <Button variant="secondary" disabled={store.restoring} onClick={() => editImportance(set.id, orderedIds)}>Важность слов</Button>
            {(set.difficultWordIds.length > 0 || difficultSession?.remaining.length) && <Button variant="secondary" disabled={store.restoring} onClick={() => startStudy(set.id, 'difficult')}>{difficultSession?.remaining.length ? 'Продолжить сложные' : `Сложные · ${set.difficultWordIds.length}`}</Button>}
          </div>
        </Card>
      })}
    </div>}
    </>}

    <Modal open={Boolean(editSet)} title="Важность слов" onClose={() => setEditSetId(undefined)} wide>
      {editSet && <>
        <p className="mb-3 text-sm text-muted [overflow-wrap:anywhere]">{editSet.title}. В плане дня 3 — в обе стороны, 2 — сначала на понимание, затем в обе стороны, 1 — на понимание. Без оценки действует 2.</p>
        <ul className="divide-y divide-line">
          {editWordIds.map((id) => {
            const word = wordById.get(id)
            if (!word) return null
            const label = [word.article, word.lemma].filter(Boolean).join(' ')
            return <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <p lang="de" className="font-semibold">{label}</p>
                <p className="text-sm text-muted">{word.translation}</p>
              </div>
              <WordImportance word={label} value={state.lessonImportance?.[id]?.value} onChange={(value) => store.setWordImportance(id, value)} />
            </li>
          })}
        </ul>
        <Button className="mt-4 w-full sm:w-auto" onClick={() => setEditSetId(undefined)}>Готово</Button>
      </>}
    </Modal>

    <Modal open={createOpen} title="Новое занятие" onClose={() => setCreateOpen(false)} wide>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Название"><input className={inputClass} value={title} onChange={(event) => { setTitle(event.target.value); setError('') }} placeholder="Репетитор · Путешествия" /></Field><Field label="Дата"><input type="date" className={inputClass} value={lessonDate} onChange={(event) => setLessonDate(event.target.value)} /></Field></div>
      <div id="lesson-import-format" className="mt-5 rounded-2xl bg-paper p-4 text-xs leading-6 text-muted">
        <p className="font-semibold text-ink">Одна строка — одно слово</p>
        <code className="mt-2 block [overflow-wrap:anywhere]">слово | перевод | часть речи | уровень | пример | перевод примера | важность</code>
        <p className="mt-2">Важность обязательна. <strong>3</strong> — высокая, <strong>2</strong> — обычная, <strong>1</strong> — низкая.</p>
        <p>Формы слова можно добавить восьмым полем.</p>
        <code lang="de" className="mt-2 block [overflow-wrap:anywhere]">{lessonImportExamples[0]}</code>
      </div>
      <div className="mt-5">
        <Field label="Слова занятия">
          <textarea className={`${textareaClass} min-h-64 font-mono text-xs`} value={importText}
            onChange={(event) => { setImportText(event.target.value); setImportError('') }}
            aria-invalid={Boolean(importError)} aria-describedby={importError ? 'lesson-import-format lesson-import-error' : 'lesson-import-format'}
            placeholder={lessonImportExamples.join('\n')} />
        </Field>
      </div>
      {importError && <p id="lesson-import-error" role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/35 dark:text-red-300">{importError}</p>}
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/35 dark:text-red-300">{error}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={() => setCreateOpen(false)}>Отмена</Button><Button disabled={!title.trim() || !importText.trim()} onClick={createSet}><Sparkles size={17} />Создать и учить</Button></div>
    </Modal>
  </div>
}
