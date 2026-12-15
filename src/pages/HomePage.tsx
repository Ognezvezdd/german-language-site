import { ArrowRight, BookOpenText, Brain, CalendarCheck2, Flame, GraduationCap, RotateCcw, Sparkles, Target } from 'lucide-react'
import { useState } from 'react'
import { buildPlan, currentPlan, modes } from '../lib/plan'
import type { LearningStore } from '../hooks/useLearningStore'
import type { HomeStudyMode, PageId, PlanSize } from '../types'
import { calculateStreak, localDateKey } from '../lib/storage'
import { cardCountLabel, pendingStudyMistakes, quickStudyPlan, shortApproachSize, todayQueue } from '../lib/study'
import { grammarTopics, readingTexts } from '../data/content'
import { Badge, Button, Card, PageHeader, Progress } from '../components/ui'
import { ApproachLength } from '../components/ApproachLength'

const dayNumber = () => Math.floor(Date.now() / 86_400_000)

export function HomePage({ store, navigate, startToday }: { store: LearningStore; navigate: (page: PageId) => void; startToday: (mode?: HomeStudyMode) => void }) {
  const { state, words } = store
  const [size, setSize] = useState<PlanSize>()
  const today = localDateKey()
  const plan = size && state.dayPlan?.day !== today ? buildPlan(words, state, size) : currentPlan(words, state)
  const total = plan.entries.length
  const done = total > 0 && plan.answered >= total
  const unique = new Set(plan.entries.map(e => e.id))
  const reverse = plan.entries.filter(e => e.direction === 'ru-de').length
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - 6)
  cutoff.setHours(0,0,0,0)
  const recent = (at?: string) => Boolean(at && Date.parse(at) >= cutoff.getTime())
  const week = new Set([...Object.keys(state.review).filter(id => recent(state.review[id].lastReviewedAt)),
    ...Object.keys(state.seenAt ?? {}).filter(id => recent(state.seenAt?.[id]))])
  const spoken = Object.values(state.spokenAt ?? {}).filter(recent).length
  const extra = done ? buildPlan(words, state, 5) : undefined
  const days = Math.round((Date.parse('2027-01-15') - Date.parse(today)) / 86400000)

  function begin() {
    store.setState(prev => ({ ...prev, dayPlan: plan }))
    startToday()
  }
  const queue = todayQueue(words, state)
  const shortSize = shortApproachSize(state)
  const mistakeCount = pendingStudyMistakes(state, words).length
  const mistakeBatch = Math.min(mistakeCount, shortSize)
  const quickPlan = quickStudyPlan(queue.ids, state)
  const dueCount = queue.reviewIds.length
  const learned = Object.values(state.review).filter((item) => item.repetitions > 0).length
  const hard = Object.values(state.review).filter((item) => item.hard).length
  const streak = calculateStreak(state.activeDays)
  const dailyReading = readingTexts[dayNumber() % readingTexts.length]
  const pendingGrammar = grammarTopics.find((topic) => !state.grammar.completed.includes(topic.id)) ?? grammarTopics[0]
  const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())

  return (
    <div className="animate-slide-up">
      <PageHeader eyebrow={weekday} title="Guten Tag!" description="Выбери темп на сегодня. Пропущенные дни не увеличивают план." action={<div className="hidden items-center gap-2 rounded-full border border-line bg-card px-3 py-2 text-sm font-semibold sm:flex"><Flame size={17} className="text-accent" /> {streak} {streak === 1 ? 'день' : 'дней'}</div>} />

      <div className="grid gap-4 lg:grid-cols-[1.35fr_.65fr]">
        <Card className="relative overflow-hidden p-5 sm:p-7">
          <div className="absolute -right-16 -top-20 h-52 w-52 rounded-full bg-sage/20 blur-2xl" />
          <div className="relative">
            <Badge tone="green">{days >= 0 ? `B1 · 15 января · ${days ? `осталось ${days} дн.` : 'сегодня'}` : 'Немецкий · B1'}</Badge>
            <h2 className="mt-4 font-display text-3xl font-semibold sm:text-4xl">{done ? 'На сегодня всё!' : 'План на сегодня'}</h2>
            {state.dayPlan?.day !== today && <div className="my-4 grid grid-cols-3 gap-1.5">
              {modes.map(m => <button key={m.size} disabled={store.restoring} onClick={() => setSize(m.size)}
                aria-pressed={plan.size === m.size}
                className={`rounded-2xl border px-1 py-3 text-xs sm:text-sm ${plan.size === m.size ? 'border-sage bg-sage/30' : 'border-line hover:bg-paper'}`}>
                <strong className="block">{m.name}</strong><span className="mt-1 block text-muted">{m.time}</span>
              </button>)}
            </div>}
            <p className="my-3 text-sm leading-6 text-muted">{store.restoring ? 'Загружаем слова…' : done ? 'Все ответы сохранены. Дополнительная практика — по желанию.' :
              `Слов в плане — ${unique.size}. ${reverse ? `Обратных переводов — ${reverse}.` : 'Попробуй понять их по примеру.'}`}</p>
            {total > 0 && <><Progress value={plan.answered / total * 100} />
              <p className="mt-2 text-xs text-muted">Ответов {plan.answered} из {total} · по 5 слов за подход</p></>}
            {!done && <Button className="mt-4 w-full" disabled={store.restoring || !total} onClick={begin}>
              {plan.answered ? 'Продолжить' : total ? 'Начать тренировку' : 'Пока всё повторено'}<ArrowRight size={17} />
            </Button>}
            {extra && extra.entries.length > 0 && <Button variant="secondary" className="mt-4 w-full" onClick={() => {
              const entries = [...plan.entries, ...extra.entries.map(e => ({ ...e, block: total }))]
              store.setState(prev => ({ ...prev, dayPlan: { ...plan, entries, updatedAt: new Date().toISOString() } }))
              startToday()
            }}>Ещё один мини-план <ArrowRight size={17} /></Button>}
            <details className="mt-5 border-t border-line pt-4">
              <summary className="cursor-pointer text-sm font-semibold">Дополнительная практика</summary>
              <div className="my-3"><ApproachLength value={shortSize} onChange={store.setApproachSize} disabled={store.restoring} /></div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => startToday('quick')} disabled={store.restoring || !quickPlan.ids.length}>
                  {quickPlan.answered ? 'Продолжить' : 'Быстро'} · {cardCountLabel(quickPlan.ids.length || shortSize)}
                </Button>
                <Button variant="secondary" onClick={() => startToday('review')} disabled={store.restoring || !dueCount}>Повторить знакомое</Button>
                {mistakeCount > 0 && <Button variant="secondary" onClick={() => startToday('mistakes')} disabled={store.restoring}>
                  <RotateCcw size={16} />Разобрать ошибки · {mistakeBatch}
                </Button>}
              </div>
            </details>
          </div>
        </Card>
        <Card className="p-5 sm:p-6">
          <div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-[.15em] text-muted">За 7 дней</p><Target size={22} /></div>
          <p className="mt-4 text-3xl font-bold">{week.size}</p>
          <p className="text-sm text-muted">разных слов в работе</p>
          <p className="mt-5 text-3xl font-bold">{spoken}</p>
          <p className="text-sm text-muted">вспомнил по-немецки</p>
          <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">Считаем каждое слово один раз. Ответы с русского учитываются с момента обновления.</p>
          <Button variant="ghost" className="mt-2" onClick={() => navigate('lessons')}>Мои занятия <ArrowRight size={16}/></Button>
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Слов изучено', value: learned, icon: Sparkles, tone: 'bg-sage/35' },
          { label: 'Сложных', value: hard, icon: Brain, tone: 'bg-red-100 dark:bg-red-950/35' },
          { label: 'Тем пройдено', value: state.grammar.completed.length, icon: GraduationCap, tone: 'bg-sky-100 dark:bg-sky-950/35' },
          { label: 'Текстов прочитано', value: state.reading.completed.length, icon: BookOpenText, tone: 'bg-sun/45' },
        ].map((stat) => <Card key={stat.label} className="p-4 sm:p-5"><div className={`mb-4 grid h-9 w-9 place-items-center rounded-xl ${stat.tone}`}><stat.icon size={18} /></div><p className="text-2xl font-bold">{stat.value}</p><p className="mt-1 text-xs leading-5 text-muted">{stat.label}</p></Card>)}
      </div>

      <div className="mt-8 flex items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">По желанию</p><h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">Грамматика и чтение</h2></div><div className="hidden items-center gap-2 text-xs font-semibold text-muted sm:flex"><CalendarCheck2 size={16} /> Спокойный темп</div></div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <button onClick={() => navigate('grammar')} className="group text-left">
          <Card className="h-full p-5 transition group-hover:-translate-y-0.5 group-hover:border-muted/40 sm:p-6">
            <div className="flex items-start justify-between gap-4"><div><Badge tone="blue">{pendingGrammar.level} · грамматика</Badge><h3 className="mt-4 text-xl font-bold">{pendingGrammar.title}</h3><p className="mt-1 text-sm text-muted">{pendingGrammar.subtitle}</p></div><ArrowRight size={20} className="mt-1 text-muted transition group-hover:translate-x-1 group-hover:text-ink" /></div>
            <p className="mt-4 line-clamp-2 text-sm leading-6 text-muted">{pendingGrammar.summary}</p>
          </Card>
        </button>
        <button onClick={() => navigate('reading')} className="group text-left">
          <Card className="h-full p-5 transition group-hover:-translate-y-0.5 group-hover:border-muted/40 sm:p-6">
            <div className="flex items-start justify-between gap-4"><div><Badge tone="green">{dailyReading.level} · {dailyReading.minutes} мин</Badge><h3 className="mt-4 text-xl font-bold">{dailyReading.title}</h3><p className="mt-1 text-sm text-muted">Текст дня · {dailyReading.kicker}</p></div><ArrowRight size={20} className="mt-1 text-muted transition group-hover:translate-x-1 group-hover:text-ink" /></div>
            <p className="mt-4 line-clamp-2 text-sm leading-6 text-muted">{dailyReading.text[0]}</p>
          </Card>
        </button>
      </div>
    </div>
  )
}
