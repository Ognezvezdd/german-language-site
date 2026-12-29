import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Models } from 'appwrite'
import type { ApproachSize, LearningState, LessonImportance, Word } from '../types'
import { baseWords } from '../data/words.generated'
import { cloudVersionMatches, appwriteConfigured, getCurrentUser, loadCloudState, loadSharedWords, publishSharedWords, saveCloudState } from '../lib/appwrite'
import { clearAccountCache, loadPersonalCopy, savePersonalCopy, emptyState, loadAccountCache, loadLocalState, localDateKey, saveAccountCache, saveLocalState } from '../lib/storage'
import { mergePendingStudyState, restoreSavedReviews } from '../lib/mergeStudyState'
import { reconcile, syncErrorMessage } from '../lib/sync'
import { shortApproachSize } from '../lib/study'

export function useLearningStore() {
  const [state, setState] = useState<LearningState>(loadLocalState)
  const [user, setUser] = useState<Models.User<Models.Preferences> | null>(null)
  const [sharedWords, setSharedWords] = useState<Word[]>([])
  const [cloudStatus, setCloudStatus] = useState<'local' | 'loading' | 'synced' | 'error'>('local')
  const [restoring, setRestoring] = useState(appwriteConfigured)
  const [cacheError, setCacheError] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [guestCopy, setGuestCopy] = useState<LearningState | null>(null)
  const [lastChecked, setLastChecked] = useState<Date>()
  const latest = useRef(state)
  const activeUser = useRef<string>()
  const syncing = useRef(false)
  const [studyRevision, setStudyRevision] = useState(0)
  const hydrated = useRef(false)
  const lastSynced = useRef<LearningState | null>(null)
  const cloudVersion = useRef<string>()
  const saveQueue = useRef(Promise.resolve())
  const saveRequest = useRef(0)

  const words = useMemo(() => {
    const byId = new Map<string, Word>()
    ;[...baseWords, ...sharedWords, ...state.customWords].forEach((word) => byId.set(word.id, word))
    return [...byId.values()]
  }, [sharedWords, state.customWords])

  const markActive = useCallback(() => {
    setState((current) => {
      const today = localDateKey()
      if (current.activeDays.includes(today)) return current
      return { ...current, activeDays: [...current.activeDays, today] }
    })
  }, [])

  const setWordImportance = useCallback((id: string, value: LessonImportance) => {
    const updatedAt = new Date().toISOString()
    setState((current) => {
      if (current.lessonImportance?.[id]?.value === value) return current
      return { ...current, lessonImportance: { ...current.lessonImportance, [id]: { value, updatedAt } } }
    })
  }, [])

  const setApproachSize = useCallback((value: ApproachSize) => {
    const updatedAt = new Date().toISOString()
    setState((current) => shortApproachSize(current) === value ? current : {
      ...current,
      approachSize: { value, updatedAt },
    })
  }, [])

  const reportFailure = useCallback((error: unknown) => {
    setSyncError(syncErrorMessage(error))
    setCloudStatus('error')
    if ((error as {code?: number})?.code === 401) {
      activeUser.current = undefined
      setUser(null)
    }
  }, [])

  const refreshUser = useCallback(async (signedOut = false) => {
    setRestoring(true)
    setCloudStatus('loading')
    setSyncError('')
    setLastChecked(undefined)
    setGuestCopy(null)
    const request = ++saveRequest.current
    activeUser.current = undefined
    syncing.current = false
    await saveQueue.current
    try {
      const currentUser = await getCurrentUser()
      if (request !== saveRequest.current) return
      const cache = loadAccountCache()
      setUser(currentUser)
      lastSynced.current = null
      if (!currentUser) {
        if (signedOut && cache) {
          savePersonalCopy(cache.userId, latest.current)
          clearAccountCache()
          setState(emptyState())
        }
        setCloudStatus('local')
        return
      }
      const id = currentUser.$id
      const sameOwner = cache?.userId === id
      const switching = cache && !sameOwner
      if (switching) {
        // Never send a previous account's unsent work to the new account.
        savePersonalCopy(cache.userId, latest.current)
        const previous = loadPersonalCopy(id) ?? emptyState()
        saveLocalState(previous)
        saveAccountCache(id, true)
        setState(previous)
      }
      const cloud = await loadCloudState(id)
      if (request !== saveRequest.current) return
      const personal = sameOwner ? latest.current : loadPersonalCopy(id)
      if (!sameOwner && !switching && (latest.current.lessonSets.length || latest.current.customWords.length || Object.keys(latest.current.review).length)) {
        // Keep unowned guest data available for explicit recovery.
        savePersonalCopy('guest:' + id, latest.current)
      }
      const guest = loadPersonalCopy('guest:' + id)
      if (guest && (!cloud || restoreSavedReviews(cloud, guest) !== cloud)) setGuestCopy(guest)
      const next = !cloud ? personal ?? emptyState() : !personal ? cloud : sameOwner && cache.pending
        ? mergePendingStudyState(cloud, { ...personal, lastSyncedAt: cache.cloudVersion })
        : restoreSavedReviews(cloud, personal)
      cloudVersion.current = cloud?.lastSyncedAt
      lastSynced.current = cloud
      activeUser.current = id
      setState(next)
      if (next === cloud) {
        setCloudStatus('synced')
        setLastChecked(new Date())
      }
      void loadSharedWords().then(words => {
        if (activeUser.current === id) setSharedWords(words)
      }).catch(() => {})
    } catch (error) {
      if (request === saveRequest.current) reportFailure(error)
    } finally {
      if (request === saveRequest.current) setRestoring(false)
    }
  }, [reportFailure])

  useEffect(() => {
    if (!appwriteConfigured || hydrated.current) return
    hydrated.current = true
    void refreshUser()
  }, [refreshUser])

  useLayoutEffect(() => {
    latest.current = state
    if (restoring) return
    try {
      saveLocalState(state)
      if (user && activeUser.current === user.$id) {
        saveAccountCache(user.$id, lastSynced.current !== state, cloudVersion.current)
      }
      setCacheError(false)
    } catch {
      setCacheError(true)
    }
  }, [state, user, restoring])

  useEffect(() => {
    const root = document.documentElement
    const dark = state.theme === 'dark' || (state.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    root.classList.toggle('dark', dark)
    const themeColor = document.querySelector('meta[name="theme-color"]')
    themeColor?.setAttribute('content', dark ? '#171917' : '#f5f2eb')
  }, [state.theme])

  const enqueueSync = useCallback((userId: string, snapshot: LearningState, background = false) => {
    const request = ++saveRequest.current
    syncing.current = true
    if (!background) setCloudStatus('loading')
    const cancelled = () => request !== saveRequest.current || activeUser.current !== userId
    saveQueue.current = saveQueue.current.then(async () => {
      if (cancelled()) return
      try {
        const pending = snapshot !== lastSynced.current
        if (background && !pending && cloudVersion.current &&
          await cloudVersionMatches(userId, cloudVersion.current)) {
          if (!cancelled()) {
            setLastChecked(new Date())
            setSyncError('')
            setCloudStatus('synced')
          }
          return
        }
        if (cancelled()) return
        const result = await reconcile({ ...snapshot, lastSyncedAt: cloudVersion.current }, pending, {
          read: () => loadCloudState(userId),
          write: next => saveCloudState(userId, next),
          cancelled,
        })
        if (!result || cancelled() || latest.current !== snapshot) return
        const changed = JSON.stringify({ ...snapshot, lastSyncedAt: result.lastSyncedAt }) !== JSON.stringify(result)
        cloudVersion.current = result.lastSyncedAt
        lastSynced.current = changed ? result : snapshot
        if (changed) {
          setState(current => current === snapshot ? result : current)
          // StudyPage holds a fixed deck. Rebuild it when another device
          // advanced a saved session, never on our own acknowledgement.
          if (result.dayPlan?.updatedAt !== snapshot.dayPlan?.updatedAt ||
              result.quickSession?.updatedAt !== snapshot.quickSession?.updatedAt ||
              JSON.stringify(result.lessonSessions) !== JSON.stringify(snapshot.lessonSessions)) {
            setStudyRevision(n => n + 1)
          }
        }
        saveAccountCache(userId, false, result.lastSyncedAt)
        setLastChecked(new Date())
        setSyncError('')
        setCloudStatus('synced')
      } catch (error) {
        if (!cancelled()) reportFailure(error)
      }
    }).finally(() => {
      if (request === saveRequest.current) syncing.current = false
    })
    return saveQueue.current
  }, [reportFailure])

  useLayoutEffect(() => {
    if (!user || restoring || activeUser.current !== user.$id || lastSynced.current === state) return
    void enqueueSync(user.$id, state)
  }, [state, user, restoring, enqueueSync])

  const syncNow = useCallback(async (background = false) => {
    if (restoring || syncing.current) return
    if (!user || activeUser.current !== user.$id) {
      await refreshUser()
      return
    }
    await enqueueSync(user.$id, latest.current, background)
  }, [user, restoring, enqueueSync, refreshUser])

  useEffect(() => {
    if (!appwriteConfigured || restoring || (!user && cloudStatus !== 'error')) return
    const check = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncNow(true)
    }
    window.addEventListener('online', check)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
    const timer = window.setInterval(check, cloudStatus === 'error' ? 60000 : 30000)
    return () => {
      window.removeEventListener('online', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', check)
      window.clearInterval(timer)
    }
  }, [user, cloudStatus, restoring, syncNow])

  const mergeGuest = useCallback(() => {
    if (!guestCopy || !user || restoring || activeUser.current !== user.$id) return
    setState(current => restoreSavedReviews(current, guestCopy))
    setGuestCopy(null)
  }, [guestCopy, user, restoring])

  const publishWords = useCallback(async (nextWords: Word[]) => {
    if (!user || !nextWords.length) return 0
    await publishSharedWords(user.$id, nextWords)
    setSharedWords((current) => {
      const merged = new Map(current.map((word) => [word.id, word]))
      nextWords.forEach((word) => merged.set(word.id, word))
      return [...merged.values()]
    })
    return nextWords.length
  }, [user])

  const pendingSharedWords = useMemo(() => {
    const sharedIds = new Set(sharedWords.map((word) => word.id))
    return state.customWords.filter((word) => word.category === 'Мои слова' && !sharedIds.has(word.id))
  }, [sharedWords, state.customWords])

  return {
    state,
    setState,
    words,
    user,
    cacheError,
    guestCopy,
    mergeGuest,
    syncError,
    lastChecked,
    studyRevision,
    cloudStatus,
    restoring,
    setWordImportance,
    setApproachSize,
    markActive,
    refreshUser,
    syncNow,
    publishWords,
    pendingSharedWords,
    appwriteConfigured,
  }
}

export type LearningStore = ReturnType<typeof useLearningStore>
