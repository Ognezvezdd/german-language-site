import { useEffect, useState } from 'react'
import type { HomeStudyMode, LessonStudyScope, PageId } from './types'
import { useLearningStore } from './hooks/useLearningStore'
import { Layout } from './components/Layout'
import { HomePage } from './pages/HomePage'
import { DictionaryPage } from './pages/DictionaryPage'
import { StudyPage } from './pages/StudyPage'
import { GrammarPage } from './pages/GrammarPage'
import { ReadingPage } from './pages/ReadingPage'
import { AccountPage } from './pages/AccountPage'
import { LessonSetsPage } from './pages/LessonSetsPage'

const validPages: PageId[] = ['home', 'words', 'lessons', 'study', 'grammar', 'reading', 'account']

function routeFromHash(hash: string) {
  const [value, mode, setId, scope] = hash.replace('#/', '').split('/')
  const page = validPages.includes(value as PageId) ? value as PageId : 'home'
  const homeMode: HomeStudyMode | undefined = page === 'study' && (mode === 'today' || mode === 'quick' || mode === 'review' || mode === 'mistakes') ? mode : undefined
  return {
    page,
    homeMode,
    lessonSetId: page === 'study' && mode === 'lesson' ? setId : undefined,
    lessonScope: (scope === 'difficult' ? 'difficult' : 'all') as LessonStudyScope,
  }
}

function useLocationHash() {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const update = () => setHash(window.location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  function navigate(nextHash: string) {
    if (window.location.hash !== nextHash) window.history.pushState(null, '', nextHash)
    setHash(nextHash)
    window.scrollTo(0, 0)
  }

  return [hash, navigate] as const
}

export default function App() {
  const store = useLearningStore()
  const [hash, setHash] = useLocationHash()
  const { page, homeMode, lessonSetId, lessonScope } = routeFromHash(hash)
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = store.state.theme === 'dark' || (store.state.theme === 'system' && systemDark)

  function startLessonStudy(setId: string, scope: LessonStudyScope = 'all') {
    setHash(`#/study/lesson/${setId}/${scope}`)
  }

  const setPage = (next: PageId) => setHash(`#/${next}`)
  const startToday = (mode: HomeStudyMode = 'today') => setHash(`#/study/${mode}`)
  function toggleTheme() {
    store.setState((current) => ({ ...current, theme: dark ? 'light' : 'dark' }))
  }

  return <Layout page={page} setPage={setPage} dark={dark} toggleTheme={toggleTheme} userName={store.user?.name || store.user?.email}>
    {store.cacheError && <p role="alert" className="mb-4 text-sm text-accent">Браузер не сохранил локальную копию. Скачай прогресс в аккаунте перед закрытием вкладки.</p>}
    {store.appwriteConfigured && !store.restoring && (store.cloudStatus === 'error' || !store.user || store.guestCopy) &&
      <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-sun/20 px-4 py-3 text-sm">
        <span className="min-w-0 flex-1 basis-48">{store.syncError || (store.guestCopy
          ? 'На устройстве есть гостевой прогресс. Проверь его в аккаунте.'
          : 'Прогресс только на этом устройстве. Для синхронизации войди в тот же аккаунт.')}</span>
        {page !== 'account' && <button className="min-h-10 font-bold underline" onClick={() => setPage('account')}>Аккаунт</button>}
        {store.cloudStatus === 'error' && <button className="min-h-10 font-bold underline" onClick={() => void store.syncNow()}>Повторить</button>}
      </div>}
    {page === 'home' && <HomePage store={store} navigate={setPage} startToday={startToday} />}
    {page === 'words' && <DictionaryPage store={store} navigate={setPage} />}
    {page === 'lessons' && <LessonSetsPage store={store} startStudy={startLessonStudy} />}
    {page === 'study' && (store.restoring
      ? <p role="status" className="text-sm text-muted">Загружаем прогресс…</p>
      : <StudyPage key={hash + store.studyRevision} store={store} homeMode={homeMode} lessonSetId={lessonSetId} lessonScope={lessonScope} startToday={startToday} openLessonSets={() => setPage('lessons')} openHome={() => setPage('home')} />)}
    {page === 'grammar' && <GrammarPage store={store} />}
    {page === 'reading' && <ReadingPage store={store} />}
    {page === 'account' && <AccountPage store={store} />}
  </Layout>
}
