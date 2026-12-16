import {
  createContext,
  use,
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  browserStorage,
  clearOldAppearance,
  loadTheme,
  saveTheme,
} from './themeStorage'
import { fontsHref, themeById, type ThemeDef, type ThemeId } from './themes'

interface ThemeContextValue {
  /** The chosen theme's id. The only appearance setting. */
  themeId: ThemeId
  theme: ThemeDef
  /** True when the theme is a dark page (the `dark` class is on <html>). */
  dark: boolean
  setTheme: (id: ThemeId) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

/** Adds the theme's Google Fonts stylesheet once. */
function loadFonts(def: ThemeDef) {
  const href = fontsHref(def)
  for (const link of document.head.querySelectorAll('link[rel="stylesheet"]'))
    if (link.getAttribute('href') === href) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

/** Writes the theme onto <html>. No Firestore, only the document. */
function applyToDocument(def: ThemeDef) {
  const root = document.documentElement
  root.dataset.theme = def.id
  root.classList.toggle('dark', def.dark)
  root.style.colorScheme = def.dark ? 'dark' : 'light'
  for (const [name, value] of Object.entries(def.tokens))
    root.style.setProperty(name, value)
  loadFonts(def)
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeId, setThemeId] = useState<ThemeId>(() => loadTheme(browserStorage()))
  const theme = themeById(themeId)

  // Layout effect: the colors change in the same frame as the screen.
  useLayoutEffect(() => {
    applyToDocument(theme)
  }, [theme])

  const setTheme = useCallback((id: ThemeId) => {
    setThemeId(id)
    const storage = browserStorage()
    saveTheme(storage, id)
    clearOldAppearance(storage)
  }, [])

  const value = useMemo<ThemeContextValue>(
    () => ({ themeId, theme, dark: theme.dark, setTheme }),
    [themeId, theme, setTheme],
  )

  return <ThemeContext value={value}>{children}</ThemeContext>
}

export function useTheme(): ThemeContextValue {
  const context = use(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside <ThemeProvider>')
  return context
}
