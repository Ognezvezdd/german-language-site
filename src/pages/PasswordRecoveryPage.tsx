import { useState, type FormEvent } from 'react'
import { Button, Card, Field, PageHeader, inputClass } from '../components/ui'
import { appwriteConfigured, completePasswordRecovery, passwordRecoveryError } from '../lib/appwrite'

export type PasswordRecovery = { userId: string; secret: string }

export function PasswordRecoveryPage({ recovery, onBack }: {
  recovery: PasswordRecovery | null
  onBack: () => void
}) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const ready = appwriteConfigured && recovery !== null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || busy) return
    if (password !== confirmation) {
      setError('Пароли не совпадают.')
      return
    }

    setBusy(true)
    setError('')
    try {
      await completePasswordRecovery(recovery.userId, recovery.secret, password)
      setPassword('')
      setConfirmation('')
      setSaved(true)
    } catch (failure) {
      setError(passwordRecoveryError(failure, true))
    } finally {
      setBusy(false)
    }
  }

  return <section className="mx-auto max-w-lg animate-slide-up">
    <PageHeader title="Новый пароль" />
    <Card className="p-5 sm:p-6">
      {saved ? (
        <p role="status" className="text-sm leading-6">Пароль обновлён. Теперь можно войти с новым паролем.</p>
      ) : ready ? (
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <Field label="Новый пароль" hint="Не менее 8 символов.">
            <input className={inputClass} type="password" autoComplete="new-password" minLength={8} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} required />
          </Field>
          <Field label="Повтори новый пароль">
            <input className={inputClass} type="password" autoComplete="new-password" minLength={8} maxLength={256} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />
          </Field>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/35 dark:text-red-300">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy || password.length < 8 || confirmation.length < 8}>
            {busy ? 'Сохраняем…' : 'Сохранить новый пароль'}
          </Button>
        </form>
      ) : (
        <p role="alert" className="text-sm leading-6">Не удалось открыть ссылку. Запроси новое письмо на странице входа.</p>
      )}
      <Button variant={saved ? 'primary' : 'ghost'} className="mt-4" onClick={onBack} disabled={busy}>Перейти ко входу</Button>
    </Card>
  </section>
}
