import { beforeEach, describe, expect, it, vi } from "vitest"

/** Loads the store the way opening the app does: fresh, reading what the browser remembers. */
async function openApp() {
  vi.resetModules()
  return import("@/stores/theme")
}

describe("theme store", () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute("data-theme")
  })

  it("starts in light mode when nothing is remembered", async () => {
    const { themeStore } = await openApp()

    expect(themeStore.state.theme).toBe("light")
    expect(document.documentElement).toHaveAttribute("data-theme", "light")
  })

  it("remembers the chosen mode the next time the app opens", async () => {
    const first = await openApp()
    first.setTheme("dark")

    expect(document.documentElement).toHaveAttribute("data-theme", "dark")
    expect(localStorage.getItem(first.THEME_STORAGE_KEY)).toBe("dark")

    document.documentElement.removeAttribute("data-theme")
    const next = await openApp()

    expect(next.themeStore.state.theme).toBe("dark")
    expect(document.documentElement).toHaveAttribute("data-theme", "dark")
  })

  it("falls back to light when what is remembered is not a mode", async () => {
    localStorage.setItem("theme", "sepia")

    const { themeStore, readStoredTheme } = await openApp()

    expect(readStoredTheme()).toBe("light")
    expect(themeStore.state.theme).toBe("light")
    expect(document.documentElement).toHaveAttribute("data-theme", "light")
  })

  it("still changes the mode when the browser refuses to remember it", async () => {
    const { setTheme, themeStore } = await openApp()
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError")
    })

    setTheme("dark")
    refuse.mockRestore()

    expect(themeStore.state.theme).toBe("dark")
    expect(document.documentElement).toHaveAttribute("data-theme", "dark")
  })
})
