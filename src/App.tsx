import { useEffect, useState } from 'react'
import type { LessonStudyScope, PageId } from './types'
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

function pageFromHash(): PageId {
  const value = window.location.hash.replace('#/', '') as PageId
  return validPages.includes(value) ? value : 'home'
}

export default function App() {
  const store = useLearningStore()
  const [page, setPageState] = useState<PageId>(pageFromHash)
  const [lessonSetId, setLessonSetId] = useState<string | null>(null)
  const [lessonScope, setLessonScope] = useState<LessonStudyScope>('all')
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = store.state.theme === 'dark' || (store.state.theme === 'system' && systemDark)

  useEffect(() => {
    const update = () => setPageState(pageFromHash())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  function setPage(next: PageId) {
    if (next === 'study') {
      setLessonSetId(null)
      setLessonScope('all')
    }
    if (page !== next) window.history.pushState(null, '', `#/${next}`)
    setPageState(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function startLessonStudy(setId: string, scope: LessonStudyScope = 'all') {
    setLessonSetId(setId)
    setLessonScope(scope)
    if (page !== 'study') window.history.pushState(null, '', '#/study')
    setPageState('study')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function toggleTheme() {
    store.setState((current) => ({ ...current, theme: dark ? 'light' : 'dark' }))
  }

  return <Layout page={page} setPage={setPage} dark={dark} toggleTheme={toggleTheme} userName={store.user?.name || store.user?.email}>
    {page === 'home' && <HomePage store={store} navigate={setPage} startLessonStudy={startLessonStudy} />}
    {page === 'words' && <DictionaryPage store={store} navigate={setPage} />}
    {page === 'lessons' && <LessonSetsPage store={store} startStudy={startLessonStudy} />}
    {page === 'study' && <StudyPage store={store} lessonSetId={lessonSetId} lessonScope={lessonScope} openLessonSets={() => setPage('lessons')} />}
    {page === 'grammar' && <GrammarPage store={store} />}
    {page === 'reading' && <ReadingPage store={store} />}
    {page === 'account' && <AccountPage store={store} />}
  </Layout>
}
