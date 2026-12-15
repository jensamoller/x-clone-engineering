import { Store, useStore } from "@tanstack/react-store"

export type Theme = "light" | "dim" | "dark"

/** Where the browser keeps the person's choice. index.html reads the same key. */
export const THEME_STORAGE_KEY = "theme"

const THEMES: readonly Theme[] = ["light", "dim", "dark"]
const DEFAULT_THEME: Theme = "light"

interface ThemeState {
  theme: Theme
}

/** The remembered choice, or light when there is none, or one this app doesn't know. */
export function readStoredTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    return THEMES.find((theme) => theme === stored) ?? DEFAULT_THEME
  } catch {
    // Storage can be switched off in the browser: the app still works, in light mode.
    return DEFAULT_THEME
  }
}

function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.setAttribute("data-theme", theme)
  // index.html sets `color-scheme` inline for the moment before the stylesheet loads. From
  // here on index.css decides it, per theme.
  root.style.removeProperty("color-scheme")
}

export const themeStore = new Store<ThemeState>({
  theme: readStoredTheme(),
})

// index.html has already set the remembered theme before the first paint. Set it here too, so
// the page and the store always agree.
if (typeof window !== "undefined") {
  applyTheme(themeStore.state.theme)
}

export function useTheme(): Theme {
  return useStore(themeStore, (state) => state.theme)
}

export function useIsDarkTheme(): boolean {
  return useStore(themeStore, (state) => state.theme !== "light")
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Not remembered when storage is switched off, but the mode still changes now.
  }
  themeStore.setState((state) => ({ ...state, theme }))
  applyTheme(theme)
}
