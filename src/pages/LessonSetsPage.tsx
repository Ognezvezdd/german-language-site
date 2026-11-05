import { useMemo, useState } from 'react'
import { Archive, BookOpenCheck, CalendarDays, Clock3, Layers3, Plus, Sparkles } from 'lucide-react'
import type { LearningStore } from '../hooks/useLearningStore'
import type { LessonSet, LessonStudyScope } from '../types'
import { localDateKey } from '../lib/storage'
import { parseWordImport } from '../lib/words'
import { Badge, Button, Card, Chip, EmptyState, Field, Modal, PageHeader, Progress, inputClass, textareaClass } from '../components/ui'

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
  const [view, setView] = useState<'active' | 'archive'>('active')
  const [title, setTitle] = useState('Занятие с репетитором')
  const [lessonDate, setLessonDate] = useState(localDateKey())
  const [importText, setImportText] = useState('')
  const [error, setError] = useState('')

  const wordById = useMemo(() => new Map(words.map((word) => [word.id, word])), [words])
  const visibleSets = useMemo(() => state.lessonSets
    .filter((set) => view === 'archive' ? set.archived : !set.archived)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()), [state.lessonSets, view])

  function createSet() {
    const cleanTitle = title.trim()
    if (!cleanTitle || !lessonDate) {
      setError('Укажите название и дату занятия.')
      return
    }
    const setId = newId()
    const parsed = parseWordImport(importText, { category: `Занятие: ${cleanTitle}`, lessonSetId: setId })
    if (!parsed.words.length) {
      setError('Добавьте хотя бы одно слово с переводом, примером и переводом примера.')
      return
    }
    const now = new Date()
    const priorityUntil = new Date(now.getTime() + 48 * 3_600_000)
    const lessonSet: LessonSet = {
      id: setId,
      title: cleanTitle,
      lessonDate,
      createdAt: now.toISOString(),
      priorityUntil: priorityUntil.toISOString(),
      wordIds: parsed.words.map((word) => word.id),
      practiceCount: 0,
      difficultWordIds: [],
      masteredWordIds: [],
    }
    setState((current) => ({
      ...current,
      customWords: [...parsed.words, ...current.customWords],
      lessonSets: [lessonSet, ...current.lessonSets],
    }))
    markActive()
    setCreateOpen(false)
    setImportText('')
    setError('')
    setTitle('Занятие с репетитором')
    setLessonDate(localDateKey())
    startStudy(setId)
  }

  function toggleArchive(setId: string) {
    setState((current) => ({
      ...current,
      lessonSets: current.lessonSets.map((set) => set.id === setId ? { ...set, archived: !set.archived } : set),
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
    <PageHeader eyebrow="Личные наборы" title="После занятия" description="Собирай слова с репетитора в отдельные наборы, закрепляй их сразу и повторяй чаще в первые 48 часов." action={<Button aria-label="Новое занятие" onClick={() => setCreateOpen(true)} className="px-3.5 sm:px-4"><Plus size={18} /><span className="hidden sm:inline">Новое занятие</span></Button>} />

    <Card className="mb-5 overflow-hidden border-sage/70 bg-sage/15 p-5 sm:p-6">
      <div className="flex items-start gap-4"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-sage/45"><BookOpenCheck size={21} /></div><div><p className="font-bold">Наборы остаются личными</p><p className="mt-1 text-sm leading-6 text-muted">Они синхронизируются с твоим аккаунтом, но не публикуются в общий словарь. После двух быстрых кругов слова переходят в обычный SM-2.</p></div></div>
    </Card>

    <div className="mb-4 flex gap-2"><Chip active={view === 'active'} onClick={() => setView('active')}>Активные · {state.lessonSets.filter((set) => !set.archived).length}</Chip><Chip active={view === 'archive'} onClick={() => setView('archive')}>Архив · {state.lessonSets.filter((set) => set.archived).length}</Chip></div>

    {!visibleSets.length ? <EmptyState icon={<Layers3 size={22} />} title={view === 'active' ? 'Наборов пока нет' : 'Архив пуст'} text={view === 'active' ? 'После следующего занятия вставь список слов — сайт сразу соберёт тренировку в двух направлениях.' : 'Завершённые наборы можно отправить сюда, не удаляя слова и прогресс.'} action={view === 'active' ? <Button onClick={() => setCreateOpen(true)}><Plus size={17} />Создать первый набор</Button> : undefined} /> : <div className="grid gap-4 lg:grid-cols-2">
      {visibleSets.map((set) => {
        const setWords = set.wordIds.map((id) => wordById.get(id)).filter(Boolean)
        const progress = set.wordIds.length ? Math.round((set.masteredWordIds.length / set.wordIds.length) * 100) : 0
        const priority = new Date(set.priorityUntil).getTime() > Date.now()
        return <Card key={set.id} className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><Badge tone={priority ? 'yellow' : 'neutral'}>{priorityLabel(set.priorityUntil)}</Badge>{!set.archived && <button type="button" onClick={() => addPriorityDay(set.id)} aria-label={`Продлить приоритет набора «${set.title}» на один день`} title="Добавить 1 день приоритета" className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[11px] font-bold text-muted transition hover:border-ink/25 hover:text-ink active:scale-95"><Plus size={13} />1 день</button>}{set.practiceCount > 0 && <Badge tone="green">подходов: {set.practiceCount}</Badge>}</div><h2 className="mt-4 font-display text-2xl font-semibold">{set.title}</h2><p className="mt-1 flex items-center gap-2 text-xs font-medium text-muted"><CalendarDays size={14} />{formatDate(set.lessonDate)} · {set.wordIds.length} слов</p></div><button onClick={() => toggleArchive(set.id)} aria-label={set.archived ? 'Вернуть из архива' : 'В архив'} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:bg-line/30 hover:text-ink"><Archive size={17} /></button></div>
          <div className="mt-5"><div className="mb-2 flex justify-between text-xs font-semibold text-muted"><span>Закреплено {set.masteredWordIds.length} из {set.wordIds.length}</span><span>{progress}%</span></div><Progress value={progress} /></div>
          <div className="mt-4 flex flex-wrap gap-1.5">{setWords.slice(0, 5).map((word) => <span key={word!.id} className="rounded-full bg-paper px-2.5 py-1 text-xs font-medium text-muted">{word!.article ? `${word!.article} ` : ''}{word!.lemma}</span>)}{setWords.length > 5 && <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-medium text-muted">+{setWords.length - 5}</span>}</div>
          {set.lastPracticedAt && <p className="mt-4 flex items-center gap-2 text-xs text-muted"><Clock3 size={14} />Последний подход: {new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(set.lastPracticedAt))}</p>}
          {!set.archived && <div className="mt-5 flex flex-col gap-2 sm:flex-row"><Button className="flex-1" onClick={() => startStudy(set.id)}><Sparkles size={17} />{set.practiceCount ? 'Повторить набор' : 'Закрепить сейчас'}</Button>{set.difficultWordIds.length > 0 && <Button variant="secondary" onClick={() => startStudy(set.id, 'difficult')}>Сложные · {set.difficultWordIds.length}</Button>}</div>}
        </Card>
      })}
    </div>}

    <Modal open={createOpen} title="Новое занятие" onClose={() => setCreateOpen(false)} wide>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Название"><input className={inputClass} value={title} onChange={(event) => { setTitle(event.target.value); setError('') }} placeholder="Репетитор · Путешествия" /></Field><Field label="Дата"><input type="date" className={inputClass} value={lessonDate} onChange={(event) => setLessonDate(event.target.value)} /></Field></div>
      <div className="mt-5 rounded-2xl bg-paper p-4 text-xs leading-6 text-muted"><p className="font-semibold text-ink">Формат такой же, как в словаре</p><code className="mt-2 block overflow-x-auto whitespace-nowrap text-[11px]">der Termin, -e | встреча | сущ. | A2 | Ich habe morgen einen Termin. | Завтра у меня встреча.</code><p className="mt-2">Каждая строка должна содержать слово, перевод, пример и перевод примера.</p></div>
      <div className="mt-5"><Field label="Слова занятия"><textarea className={`${textareaClass} min-h-64 font-mono text-xs`} value={importText} onChange={(event) => { setImportText(event.target.value); setError('') }} placeholder={'der Termin, -e | встреча | сущ. | A2 | Ich habe morgen einen Termin. | Завтра у меня встреча.\nsich verabreden | договариваться о встрече | глаг. | A2 | Wir verabreden uns für Samstag. | Мы договариваемся встретиться в субботу.'} /></Field></div>
      {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/35 dark:text-red-300">{error}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={() => setCreateOpen(false)}>Отмена</Button><Button disabled={!title.trim() || !importText.trim()} onClick={createSet}><Sparkles size={17} />Создать и учить</Button></div>
    </Modal>
  </div>
}
