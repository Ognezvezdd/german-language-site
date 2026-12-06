import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { PasswordRecoveryPage, type PasswordRecovery } from './pages/PasswordRecoveryPage'
import './index.css'

function getPasswordRecovery(): { recovery: PasswordRecovery | null } | null {
  const url = new URL(window.location.href)
  if (url.searchParams.get('mode') !== 'recovery') return null

  const userId = url.searchParams.get('userId')
  const secret = url.searchParams.get('secret')
  // Keep the one-time token in memory and remove it from the visible URL.
  window.history.replaceState(null, '', url.pathname + '?mode=recovery')
  return { recovery: userId && secret ? { userId, secret } : null }
}

const recovery = getPasswordRecovery()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {recovery
      ? <main className="min-h-screen bg-paper px-4 py-10 text-ink">
          <PasswordRecoveryPage
            recovery={recovery.recovery}
            onBack={() => window.location.replace(new URL(import.meta.env.BASE_URL + '#/account', window.location.origin))}
          />
        </main>
      : <App />}
  </React.StrictMode>,
)
