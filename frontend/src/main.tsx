import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './reading-workspace.css'
import App from './App.tsx'
import { I18nProvider } from "@/i18n"
import { ThemeProvider } from "@/hooks/use-theme"
import { AuthProvider, useAuth } from "@/contexts/AuthContext"

function AccountApp() {
  const { user } = useAuth()
  return <App key={user?.id ?? "guest"} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <ThemeProvider>
        <AuthProvider>
          <AccountApp />
        </AuthProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
)
