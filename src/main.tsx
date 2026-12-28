import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AuthProvider } from './auth/AuthProvider'
import { PageErrorBoundary } from './components/PageErrorBoundary'
import './index.css'
import { registerOfflinePage } from './lib/offlinePage'
import { RouterProvider } from './router/Router'
import { ThemeProvider } from './theme/ThemeProvider'

registerOfflinePage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <RouterProvider>
        <AuthProvider>
          {/* Last line of defence: nothing outside a page should blank the app. */}
          <PageErrorBoundary>
            <App />
          </PageErrorBoundary>
        </AuthProvider>
      </RouterProvider>
    </ThemeProvider>
  </StrictMode>,
)
