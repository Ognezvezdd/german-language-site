import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Models } from 'appwrite'
import type { ApproachSize, LearningState, LessonImportance, Word } from '../types'
import { baseWords } from '../data/words.generated'
import { appwriteConfigured, getCurrentUser, loadCloudState, loadSharedWords, publishSharedWords, saveCloudState } from '../lib/appwrite'
import { emptyState, loadAccountCache, loadLocalState, localDateKey, saveAccountCache, saveLocalState } from '../lib/storage'
import { mergePendingStudyState, restoreSavedReviews } from '../lib/mergeStudyState'
import { shortApproachSize } from '../lib/study'

export function useLearningStore() {
  const [state, setState] = useState<LearningState>(loadLocalState)
  const [user, setUser] = useState<Models.User<Models.Preferences> | null>(null)
  const [sharedWords, setSharedWords] = useState<Word[]>([])
  const [cloudStatus, setCloudStatus] = useState<'local' | 'loading' | 'synced' | 'error'>('local')
  const [restoring, setRestoring] = useState(appwriteConfigured)
  const [cloudReady, setCloudReady] = useState(false)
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
      if ((current.lessonImportance?.[id]?.value ?? 2) === value) return current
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

  const replaceFromCloud = useCallback(async (nextUser: Models.User<Models.Preferences>) => {
    setCloudStatus('loading')
    try {
      const cloud = await loadCloudState(nextUser.$id)
      const cache = loadAccountCache()
      cloudVersion.current = cloud?.lastSyncedAt
      if (cloud) {
        lastSynced.current = cloud
        if (cache?.userId === nextUser.$id) {
          setState((local) => cache.pending
            ? mergePendingStudyState(cloud, { ...local, lastSyncedAt: cache.cloudVersion })
            : restoreSavedReviews(cloud, local))
        } else {
          setState(cloud)
        }
      } else if (cache && cache.userId !== nextUser.$id) {
        setState(emptyState())
      }
      setCloudReady(true)
      setCloudStatus('synced')
      setSharedWords(await loadSharedWords().catch(() => []))
    } catch {
      setCloudStatus('error')
    }
  }, [])

  const refreshUser = useCallback(async () => {
    setRestoring(true)
    setCloudReady(false)
    ++saveRequest.current
    await saveQueue.current
    const currentUser = await getCurrentUser()
    setUser(currentUser)
    lastSynced.current = null
    const cache = loadAccountCache()
    cloudVersion.current = cache?.userId === currentUser?.$id ? cache?.cloudVersion : undefined
    if (currentUser) await replaceFromCloud(currentUser)
    else setCloudStatus('local')
    setRestoring(false)
    return currentUser
  }, [replaceFromCloud])

  useEffect(() => {
    if (!appwriteConfigured || hydrated.current) return
    hydrated.current = true
    void refreshUser()
  }, [refreshUser])

  useLayoutEffect(() => {
    saveLocalState(state)
    if (user && !restoring) {
      const cache = loadAccountCache()
      if (cloudReady || cache?.userId === user.$id) {
        saveAccountCache(user.$id, lastSynced.current !== state, cloudVersion.current)
      }
    }
  }, [state, user, restoring, cloudReady])

  useEffect(() => {
    const root = document.documentElement
    const dark = state.theme === 'dark' || (state.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    root.classList.toggle('dark', dark)
    const themeColor = document.querySelector('meta[name="theme-color"]')
    themeColor?.setAttribute('content', dark ? '#171917' : '#f5f2eb')
  }, [state.theme])

  const enqueueSave = useCallback((userId: string, snapshot: LearningState) => {
    const request = ++saveRequest.current
    setCloudStatus('loading')
    saveQueue.current = saveQueue.current.then(async () => {
      if (request !== saveRequest.current) return
      try {
        const cloud = await loadCloudState(userId)
        if (request !== saveRequest.current) return
        const stateToSave = cloud && cloud.lastSyncedAt !== cloudVersion.current
          ? mergePendingStudyState(cloud, { ...snapshot, lastSyncedAt: cloudVersion.current })
          : snapshot
        const updatedAt = await saveCloudState(userId, stateToSave)
        lastSynced.current = stateToSave
        if (request === saveRequest.current) {
          cloudVersion.current = updatedAt
          if (stateToSave !== snapshot) setState((current) => current === snapshot ? stateToSave : current)
          saveAccountCache(userId, false, updatedAt)
          setCloudStatus('synced')
        } else if (stateToSave === snapshot) {
          cloudVersion.current = updatedAt
          saveAccountCache(userId, true, updatedAt)
        }
      } catch {
        if (request === saveRequest.current) setCloudStatus('error')
      }
    })
    return saveQueue.current
  }, [])

  useLayoutEffect(() => {
    if (!user || restoring || !cloudReady || lastSynced.current === state) return
    void enqueueSave(user.$id, state)
  }, [state, user, restoring, cloudReady, enqueueSave])

  const syncNow = useCallback(async () => {
    if (!user || restoring) return
    if (!cloudReady) {
      await refreshUser()
      return
    }
    await enqueueSave(user.$id, state)
  }, [state, user, restoring, cloudReady, enqueueSave, refreshUser])

  useEffect(() => {
    if (!user || cloudStatus !== 'error') return
    const retry = () => { void syncNow() }
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [user, cloudStatus, syncNow])

  const publishWords = useCallback(async (nextWords: Word[]) => {
    if (!user || !nextWords.length) return 0
    setCloudStatus('loading')
    try {
      await publishSharedWords(user.$id, nextWords)
      setSharedWords((current) => {
        const merged = new Map(current.map((word) => [word.id, word]))
        nextWords.forEach((word) => merged.set(word.id, word))
        return [...merged.values()]
      })
      setCloudStatus('synced')
      return nextWords.length
    } catch (error) {
      setCloudStatus('error')
      throw error
    }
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
    setUser,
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
