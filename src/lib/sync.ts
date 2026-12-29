import type { LearningState } from '../types'
import { mergePendingStudyState, restoreSavedReviews } from './mergeStudyState'

type SyncIO = {
  read: () => Promise<LearningState | null>
  write: (state: LearningState) => Promise<string>
  cancelled: () => boolean
}

// Appwrite holds one document per account. Re-read after writing so a
// concurrent save cannot be acknowledged as our own. Subsequent pulls
// also reconcile confirmed local data with the remote copy.
export async function reconcile(snapshot: LearningState, pending: boolean, io: SyncIO) {
  let remote = await io.read()
  let local = snapshot
  for (let attempt = 0; attempt < 3; attempt++) {
    if (io.cancelled()) return
    const merged = !remote ? local : pending
      ? mergePendingStudyState(remote, local)
      : restoreSavedReviews(remote, local)
    if (merged === remote) return remote
    try {
      await io.write(merged)
    } catch (error) {
      if ((error as {code?: number})?.code !== 409) throw error
    }
    if (io.cancelled()) return
    remote = await io.read()
    if (!remote) throw new Error('Missing saved document')
    local = merged
    if (restoreSavedReviews(remote, local) === remote) return remote
  }
  throw new Error('Concurrent writes')
}

export function syncErrorMessage(error: unknown) {
  const code = (error as {code?: number})?.code
  if (code === 401) return 'Сессия истекла. Войди снова в тот же аккаунт.'
  if (code === 403) return 'Appwrite отклонил доступ к прогрессу. Проверь аккаунт.'
  if (code === 429) return 'Слишком много запросов. Повторим синхронизацию автоматически.'
  if (code === 413 || code === 400) return 'Appwrite отклонил данные. Скачай копию прогресса в аккаунте.'
  return 'Не удалось синхронизировать прогресс. Проверь подключение и повтори попытку.'
}
