import type { Page } from "@playwright/test"

import { expect, test } from "./fixtures"

// XC-13 — Switch between light and dark mode. The mode is kept in the browser only, so these
// tests run with the saved sign-in and create nothing on the shared API. The signed-out screens
// are reached by dropping the cookies from the test's own browser: nobody is signed out on the
// server.
//
// The story is also checked for use without a mouse and without sight (the PO's push-back of
// 2026-12-15): the mode switch works with the keyboard alone and has names a screen reader reads,
// and on every screen, in both modes, every control has a name and shows clearly when it has
// the keyboard focus.
//
// AC2 shows the home page with a timeline of its own (answered here, not by the API), so that
// every part of a tweet is on screen each time: an image, a like, a retweet, replies, and a
// message for a like that could not be saved.

type Mode = { label: "Light" | "Dark"; theme: "light" | "dark"; other: "light" | "dark" }

const LIGHT: Mode = { label: "Light", theme: "light", other: "dark" }
const DARK: Mode = { label: "Dark", theme: "dark", other: "light" }

const LIKE_FAILED = "Couldn't save your like. Try again."
const PHOTO_URL = "https://images.example/xc-13-photo.svg"

// A stand-in for a photo: light and dark areas, and writing in both.
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="#fb923c"/></linearGradient></defs>
  <rect width="600" height="300" fill="url(#sky)"/>
  <circle cx="450" cy="110" r="46" fill="#fff7ed"/>
  <path d="M0 300 L150 140 L260 240 L380 120 L600 300 Z" fill="#1f2937"/>
  <text x="24" y="44" font="600 22px sans-serif" font-size="22" fill="#1f2937">Sunset over the hills</text>
  <text x="24" y="282" font-size="18" fill="#f9fafb">XC-13 test image</text>
</svg>`

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const tweet = (id: string, name: string, handle: string, content: string, more: object = {}) => ({
  id,
  authorId: `user-${handle}`,
  author: { name, handle },
  content,
  mediaUrls: [] as string[],
  createdAt: minutesAgo(5),
  likeCount: 0,
  retweetCount: 0,
  replyCount: 0,
  likedByMe: false,
  retweetedByMe: false,
  ...more,
})

const PHOTO_TWEET = tweet("xc13-photo", "Ada Lovelace", "ada", "Evening walk. The light was perfect.", {
  mediaUrls: [PHOTO_URL],
  likeCount: 12,
  retweetCount: 3,
  replyCount: 2,
  likedByMe: true,
  retweetedByMe: true,
})
const PLAIN_TWEET = tweet("xc13-plain", "Grace Hopper", "grace", "A tweet with words only.", {
  createdAt: minutesAgo(90),
  likeCount: 4,
})
const REPLIES = [
  tweet("xc13-reply-1", "Alan Turing", "alan", "Lovely colours."),
  tweet("xc13-reply-2", "Grace Hopper", "grace", "Where was this taken?"),
]

/** The home page gets this timeline, and a like that cannot be saved. Nothing reaches the API. */
async function showOwnTimeline(page: Page) {
  await page.route(PHOTO_URL, (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: PHOTO })
  )
  await page.route("**/api/timeline*", (route) =>
    route.fulfill({ json: { items: [PHOTO_TWEET, PLAIN_TWEET], nextCursor: null } })
  )
  await page.route("**/api/tweets/*/replies", (route) => route.fulfill({ json: { items: REPLIES } }))
  await page.route("**/api/tweets/*/like", (route) =>
    route.fulfill({ status: 500, json: { error: "Internal Server Error" } })
  )
}

const modeButton = (page: Page, mode: Mode) => page.getByRole("radio", { name: mode.label, exact: true })

async function choose(page: Page, mode: Mode) {
  await modeButton(page, mode).click()
}

type Colours = { background: number; text: number; scheme: string }

/** How light the page and its text are (0 black, 1 white), and what the browser's own parts follow. */
async function pageColours(page: Page): Promise<Colours> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) throw new Error("No canvas")
    const lightness = (colour: string) => {
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, 1, 1)
      ctx.fillStyle = colour
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((value) => {
        const c = value / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const body = getComputedStyle(document.body)
    return {
      background: lightness(body.backgroundColor),
      text: lightness(body.color),
      scheme: getComputedStyle(document.documentElement).colorScheme,
    }
  })
}

/** The whole page is in this mode: the switch, the page's colours, and the browser's own parts. */
async function expectMode(page: Page, mode: Mode) {
  await expect(page.locator("html")).toHaveAttribute("data-theme", mode.theme)
  await expect(modeButton(page, mode)).toHaveAttribute("aria-checked", "true")
  await expect(modeButton(page, mode === LIGHT ? DARK : LIGHT)).toHaveAttribute("aria-checked", "false")
  const colours = await pageColours(page)
  if (mode === LIGHT) {
    expect(colours.background, "a light page").toBeGreaterThan(0.85)
    expect(colours.text, "with dark text").toBeLessThan(0.05)
  } else {
    expect(colours.background, "a dark page").toBeLessThan(0.03)
    expect(colours.text, "with light text").toBeGreaterThan(0.6)
  }
  expect(colours.scheme, "scrollbars and form controls follow the mode").toBe(mode.theme)
}

type Problem = { what: string; colour: string; on: string; contrast: number; needed: number }

/**
 * Everything on screen that is hard to read, measured the way WCAG 2 AA does: text needs a
 * contrast of 4.5 against what is behind it (3 when large), icons need 3. Looks at every text,
 * every icon, and what is typed or suggested in a field. Disabled controls are left out, as in
 * WCAG.
 */
async function hardToRead(page: Page): Promise<Problem[]> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) throw new Error("No canvas")

    // The browser mixes the colours itself, so see-through layers and any colour notation work.
    const mix = (layers: { colour: string; alpha?: number }[]) => {
      ctx.globalAlpha = 1
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, 1, 1)
      for (const { colour, alpha } of layers) {
        if (!CSS.supports("color", colour)) throw new Error(`Not a colour: ${colour}`)
        ctx.globalAlpha = alpha ?? 1
        ctx.fillStyle = colour
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b]
    }
    const lightness = (rgb: number[]) => {
      const [r, g, b] = rgb.map((value) => {
        const c = value / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const hex = (rgb: number[]) => `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`

    const behind = (element: Element) => {
      const layers: { colour: string }[] = []
      for (let node: Element | null = element; node; node = node.parentElement) {
        layers.unshift({ colour: getComputedStyle(node).backgroundColor })
      }
      return layers
    }
    const opacity = (element: Element) => {
      let total = 1
      for (let node: Element | null = element; node; node = node.parentElement) {
        total *= Number(getComputedStyle(node).opacity)
      }
      return total
    }
    const onScreen = (element: Element) => {
      if (element.closest("#__ev-caption, #__ev-cursor, [disabled], [aria-disabled='true']")) return false
      if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
      const box = element.getBoundingClientRect()
      return box.width > 1 && box.height > 1 // leaves out text meant for screen readers only
    }

    const problems = new Map<string, Problem>()
    const check = (what: string, element: Element, colour: string, needed: number) => {
      const layers = behind(element)
      const background = mix(layers)
      const shown = mix([...layers, { colour, alpha: opacity(element) }])
      const [lighter, darker] = [lightness(background), lightness(shown)].sort((a, b) => b - a)
      const contrast = Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100
      if (contrast >= needed) return
      const problem = { what, colour: hex(shown), on: hex(background), contrast, needed }
      problems.set(`${what} ${problem.colour} ${problem.on}`, problem)
    }

    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const text = texts.currentNode.textContent?.trim()
      const element = texts.currentNode.parentElement
      if (!text || !element || !onScreen(element)) continue
      if (element.closest("script, style, noscript")) continue
      const style = getComputedStyle(element)
      const size = parseFloat(style.fontSize)
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
      check(`“${text.slice(0, 40)}”`, element, style.color, large ? 3 : 4.5)
    }
    for (const icon of document.querySelectorAll("svg")) {
      if (!onScreen(icon)) continue
      const owner = icon.closest("button, a, [role]") ?? icon.parentElement
      check(`icon in “${owner?.textContent?.trim().slice(0, 40) ?? ""}”`, icon, getComputedStyle(icon).color, 3)
    }
    for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) {
      if (!onScreen(field)) continue
      const name = field.getAttribute("aria-label") ?? field.name ?? field.placeholder
      check(`what is typed in “${name}”`, field, getComputedStyle(field).color, 4.5)
      if (field.placeholder) {
        check(`the hint “${field.placeholder}”`, field, getComputedStyle(field, "::placeholder").color, 4.5)
      }
    }
    return [...problems.values()]
  })
}

/** Nothing on screen is hard to read, once it has stopped fading in or changing colour. */
async function expectEasyToRead(page: Page, screen: string) {
  await page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.allSettled(ending.map((animation) => animation.finished))
  })
  expect(await hardToRead(page), `${screen}: hard to read`).toEqual([])
}

/** Every image is shown as it is: loaded, in full, with nothing laid over it or dimming it. */
async function expectImagesClear(page: Page) {
  const image = page.getByRole("img", { name: "Image posted by Ada Lovelace" })
  await expect(image).toBeVisible()
  const shown = await image.evaluate((img: HTMLImageElement) => {
    let opacity = 1
    for (let node: Element | null = img; node; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity)
    }
    const style = getComputedStyle(img)
    const box = img.getBoundingClientRect()
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return {
      loaded: img.complete && img.naturalWidth > 0,
      opacity,
      filter: style.filter,
      blend: style.mixBlendMode,
      framed: style.borderTopWidth !== "0px" && style.borderTopStyle !== "none",
      nothingOver: top === img,
    }
  })
  expect(shown).toEqual({
    loaded: true,
    opacity: 1,
    filter: "none",
    blend: "normal",
    framed: true,
    nothingOver: true,
  })
}

/** Puts the keyboard where a page starts: nothing has the focus, and Tab goes to the first control. */
async function startAtTheTop(page: Page) {
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    window.scrollTo(0, 0)
  })
  // A click on the empty top-left corner: the browser starts its Tab order from there.
  await page.mouse.click(1, 1)
}

/**
 * Chooses a mode without a mouse or a finger: Tab to the mode switch, the arrow keys to the
 * option, Enter to choose it.
 */
async function chooseWithKeyboard(page: Page, mode: Mode) {
  const focusedOption = () =>
    page.evaluate(() => {
      const focused = document.activeElement
      return focused?.getAttribute("role") === "radio" ? focused.getAttribute("aria-label") : null
    })
  await startAtTheTop(page)
  for (let presses = 0; presses < 20 && (await focusedOption()) === null; presses += 1) {
    await page.keyboard.press("Tab")
  }
  expect(await focusedOption(), "Tab reaches the mode switch").not.toBeNull()
  for (let presses = 0; presses < 3; presses += 1) {
    const from = await focusedOption()
    if (from === mode.label) break
    await page.keyboard.press("ArrowRight")
    await expect.poll(focusedOption, "an arrow key moves to the next option").not.toBe(from)
  }
  expect(await focusedOption(), "the arrow keys reach the option").toBe(mode.label)
  await page.keyboard.press("Enter")
}

/**
 * Every button, link, switch and field on screen that a screen reader could not name: no text,
 * no label, no `aria-label`. Icon-only buttons are the usual culprits. Images need `alt` text.
 */
async function withoutAName(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const nameOf = (element: Element) => {
      const labelledBy = (element.getAttribute("aria-labelledby") ?? "")
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
      const labels = "labels" in element ? [...((element as HTMLInputElement).labels ?? [])] : []
      return (
        element.getAttribute("aria-label") ??
        (labelledBy.trim() ||
          labels.map((label) => label.textContent ?? "").join(" ").trim() ||
          (element.matches("input, textarea, select") ? "" : (element.textContent ?? "").trim()) ||
          element.getAttribute("alt") ||
          "")
      ).trim()
    }
    const controls = document.querySelectorAll(
      "button, a[href], input:not([type='hidden']), textarea, select, [role='radio'], [role='radiogroup'], img"
    )
    return [...controls]
      .filter((element) => !element.closest("#__ev-caption, #__ev-cursor, [aria-hidden='true']"))
      .filter((element) => nameOf(element) === "")
      .map((element) => element.outerHTML.slice(0, 120))
  })
}

type FocusStop = { what: string; contrast: number }

/**
 * Walks the whole screen with the Tab key, as someone without a mouse does, and measures how
 * clearly each stop shows that it has the focus: the contrast of its focus ring, outline or
 * focus-coloured edge against the page around it. WCAG 2 asks for 3.
 */
async function focusStops(page: Page): Promise<FocusStop[]> {
  const stops: FocusStop[] = []
  await startAtTheTop(page)
  // How every control looks at rest: only what changes when it gets the focus counts as showing it.
  await page.evaluate(() => {
    const resting = new WeakMap<Element, string[]>()
    for (const element of document.querySelectorAll("a, button, input, textarea, select, [tabindex], [role='radio']")) {
      const style = getComputedStyle(element)
      resting.set(element, [
        `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
        style.boxShadow,
        style.borderTopColor,
        style.borderRightColor,
        style.borderBottomColor,
        style.borderLeftColor,
      ])
    }
    ;(window as { __xc13Resting?: WeakMap<Element, string[]> }).__xc13Resting = resting
  })
  for (let presses = 0; presses < 60; presses += 1) {
    await page.keyboard.press("Tab")
    const stop = await page.evaluate(async () => {
      const element = document.activeElement
      if (!element || element === document.body) return null
      // Back at a control we have seen: the Tab key has been all the way round.
      const seen = ((window as { __xc13Seen?: WeakSet<Element> }).__xc13Seen ??= new WeakSet())
      if (seen.has(element)) return null
      seen.add(element)
      // The ring fades in: measure it once it is fully there.
      const ending = document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
      await Promise.allSettled(ending.map((animation) => animation.finished))

      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext("2d", { willReadFrequently: true })
      if (!ctx) throw new Error("No canvas")
      const lightness = (layers: string[]) => {
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, 1, 1)
        for (const colour of layers) {
          if (!CSS.supports("color", colour)) throw new Error(`Not a colour: ${colour}`)
          ctx.fillStyle = colour
          ctx.fillRect(0, 0, 1, 1)
        }
        const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((value) => {
          const c = value / 255
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      // What the focus mark is drawn on: everything behind the control, not the control itself.
      const around: string[] = []
      for (let node = element.parentElement; node; node = node.parentElement) {
        around.unshift(getComputedStyle(node).backgroundColor)
      }

      const style = getComputedStyle(element)
      const resting = (window as { __xc13Resting?: WeakMap<Element, string[]> }).__xc13Resting?.get(element)
      const [outlineAtRest, shadowAtRest, ...bordersAtRest] = resting ?? []
      const marks: string[] = []
      const outline = `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`
      if (outline !== outlineAtRest && style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 1) {
        marks.push(style.outlineColor)
      }
      // Rings are box shadows with a spread and no blur: "<colour> 0px 0px 0px 2px".
      if (style.boxShadow !== shadowAtRest) {
        for (const shadow of style.boxShadow.split(/,(?![^(]*\))/)) {
          const ring = /^\s*(\S+\([^)]*\)|\S+) 0px 0px 0px ([\d.]+)px\s*$/.exec(shadow)
          if (ring && parseFloat(ring[2]) >= 1) marks.push(ring[1])
        }
      }
      const sides = ["Top", "Right", "Bottom", "Left"] as const
      sides.forEach((side, index) => {
        const colour = style[`border${side}Color`]
        // An edge in the control's own fill colour can't be told from the fill.
        const seen = colour !== bordersAtRest[index] && colour !== style.backgroundColor
        if (seen && parseFloat(style[`border${side}Width`]) >= 1) marks.push(colour)
      })

      const background = lightness(around)
      const contrasts = marks.map((mark) => {
        const [lighter, darker] = [background, lightness([...around, mark])].sort((a, b) => b - a)
        return (lighter + 0.05) / (darker + 0.05)
      })
      const name =
        element.getAttribute("aria-label") ||
        element.getAttribute("name") ||
        element.textContent?.trim().slice(0, 30) ||
        ""
      return {
        what: `<${element.tagName.toLowerCase()}> “${name}”`,
        contrast: Math.round(Math.max(0, ...contrasts) * 100) / 100,
      }
    })
    if (!stop) break
    stops.push(stop)
  }
  await page.evaluate(() => {
    const page = window as { __xc13Seen?: unknown; __xc13Resting?: unknown }
    delete page.__xc13Seen
    delete page.__xc13Resting
  })
  return stops
}

/**
 * The screen works without a mouse and without sight: everything has a name, the Tab key
 * reaches at least this many controls, and each one shows clearly that it has the focus.
 */
async function expectAccessible(page: Page, screen: string, atLeast: number) {
  expect(await withoutAName(page), `${screen}: no name for a screen reader`).toEqual([])
  const stops = await focusStops(page)
  expect(stops.length, `${screen}: controls the Tab key reaches`).toBeGreaterThanOrEqual(atLeast)
  expect(
    stops.filter((stop) => stop.contrast < 3),
    `${screen}: focus is hard to see`
  ).toEqual([])
}

const card = (page: Page, content: string) => page.getByRole("article").filter({ hasText: content })

/** The signed-in screens, one after the other, each checked for anything hard to read. */
async function checkSignedInScreens(page: Page, mode: Mode, step: StepFn) {
  await step(`${mode.label} mode: the home page, with a tweet, its image and its replies`, async () => {
    await page.goto("/")
    await expectMode(page, mode)
    await expect(card(page, PHOTO_TWEET.content)).toBeVisible()
    await expect(page.getByRole("list", { name: "Replies" }).getByRole("listitem")).toHaveCount(2)
    await expect(page.getByRole("button", { name: "Like 12" })).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByRole("button", { name: "Retweet 3" })).toHaveAttribute("aria-pressed", "true")
    await expectImagesClear(page)
    await expectEasyToRead(page, `${mode.label}, home`)
  })
  await step(`${mode.label} mode: writing a tweet and a reply`, async () => {
    await page.getByRole("textbox").first().fill("Reading this is easy in both modes.")
    await card(page, PLAIN_TWEET.content).getByRole("button", { name: /^Reply / }).click()
    await expect(page.getByRole("textbox")).toHaveCount(2)
    await page.getByRole("textbox").nth(1).fill("So is this reply.")
    await expectEasyToRead(page, `${mode.label}, home while writing`)
  })
  await step(`${mode.label} mode: with the Tab key, every control shows clearly that it has the focus`, async () => {
    // The header's two, the composer's three, three per tweet, and the reply box's two.
    await expectAccessible(page, `${mode.label}, home`, 13)
  })
  await step(`${mode.label} mode: a message when something goes wrong`, async () => {
    await card(page, PLAIN_TWEET.content).getByRole("button", { name: /^Like / }).click()
    const message = page.getByText(LIKE_FAILED, { exact: true })
    await expect(message).toBeVisible()
    await expect(page.locator("[data-sonner-toast]")).toHaveCSS("opacity", "1")
    await expectEasyToRead(page, `${mode.label}, home with a message`)
  })
  await step(`${mode.label} mode: a page that does not exist`, async () => {
    await page.goto("/no-such-page")
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
    await expectMode(page, mode)
    await expectEasyToRead(page, `${mode.label}, page not found`)
    await expectAccessible(page, `${mode.label}, page not found`, 3)
  })
}

/** The sign-in and sign-up screens, empty and with their error messages showing. */
async function checkSignedOutScreens(page: Page, mode: Mode, step: StepFn) {
  const screens = [
    { path: "/sign-in", heading: "Sign in to X Clone", submit: "Sign in" },
    { path: "/sign-up", heading: "Create your account", submit: "Sign up" },
  ]
  for (const { path, heading, submit } of screens) {
    await step(`${mode.label} mode: the ${path.slice(1)} screen, empty and with errors`, async () => {
      await page.goto(path)
      await expect(page.getByRole("heading", { name: heading })).toBeVisible()
      await expectMode(page, mode)
      await expectEasyToRead(page, `${mode.label}, ${path}`)
      await page.getByRole("button", { name: submit }).click()
      await expect(page.getByText("Email is required")).toBeVisible()
      await expectEasyToRead(page, `${mode.label}, ${path} with errors`)
      await page.getByRole("textbox", { name: "Email" }).fill("someone@example.com")
      await expectEasyToRead(page, `${mode.label}, ${path} while typing`)
      // The mode switch, the fields, the button and the link to the other screen.
      await expectAccessible(page, `${mode.label}, ${path}`, 5)
    })
  }
}

type StepFn = <T>(caption: string, body: () => Promise<T>) => Promise<T>

test("AC1: I can choose between light mode and dark mode", async ({ page, evidence }) => {
  await evidence.step("Open the home page: Light and Dark are both there to choose", async () => {
    await page.goto("/")
    await expect(modeButton(page, LIGHT)).toBeVisible()
    await expect(modeButton(page, DARK)).toBeVisible()
  })

  await evidence.step("Choose Dark", () => choose(page, DARK))
  await evidence.step("The whole page is dark, with light text", () => expectMode(page, DARK))

  await evidence.step("Choose Light", () => choose(page, LIGHT))
  await evidence.step("The whole page is light, with dark text", () => expectMode(page, LIGHT))

  await evidence.step("My choice wins over the device's own setting, either way", async () => {
    await page.emulateMedia({ colorScheme: "dark" })
    await expectMode(page, LIGHT)
    await choose(page, DARK)
    await page.emulateMedia({ colorScheme: "light" })
    await expectMode(page, DARK)
  })

  await evidence.step("A screen reader hears a group named for the theme, with named options", async () => {
    const group = page.getByRole("radiogroup", { name: /theme/i })
    await expect(group.getByRole("radio")).toHaveCount(3)
    await expect(group.getByRole("radio", { name: "Light", exact: true })).toHaveAttribute("aria-checked", "false")
    await expect(group.getByRole("radio", { name: "Dark", exact: true })).toHaveAttribute("aria-checked", "true")
  })
  await evidence.step("With the keyboard only: Tab to the switch, arrow to Light, press Enter", async () => {
    await chooseWithKeyboard(page, LIGHT)
    await expectMode(page, LIGHT)
    await expect(modeButton(page, LIGHT)).toBeFocused()
  })
  await evidence.step("With the keyboard only again: Dark", async () => {
    await chooseWithKeyboard(page, DARK)
    await expectMode(page, DARK)
  })

  await evidence.step("Before signing in, the same choice is on the sign-in screen", async () => {
    await page.context().clearCookies()
    await page.goto("/sign-in")
    await expect(page.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
    await expectMode(page, DARK)
  })
  await evidence.step("Choose Light there, then Dark again", async () => {
    await choose(page, LIGHT)
    await expectMode(page, LIGHT)
    await choose(page, DARK)
    await expectMode(page, DARK)
  })
  await evidence.step("And on the sign-up screen", async () => {
    await page.getByRole("link", { name: "Sign up" }).click()
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible()
    await expectMode(page, DARK)
    await choose(page, LIGHT)
    await expectMode(page, LIGHT)
  })
})

test("AC2: every screen looks polished in both modes, with text and images easy to read", async ({
  page,
  evidence,
}) => {
  await showOwnTimeline(page)

  for (const mode of [LIGHT, DARK]) {
    await evidence.step(`Choose ${mode.label}, on a device set to ${mode.other}`, async () => {
      // The device prefers the other mode: nothing on screen may follow it instead of my choice.
      await page.emulateMedia({ colorScheme: mode.other })
      await page.goto("/")
      await choose(page, mode)
    })
    await checkSignedInScreens(page, mode, evidence.step)
  }

  await evidence.step("Now signed out, in this browser only", async () => {
    await page.context().clearCookies()
    await page.goto("/sign-in")
    await expect(page.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
  })
  for (const mode of [LIGHT, DARK]) {
    await evidence.step(`Choose ${mode.label}, on a device set to ${mode.other}`, async () => {
      await page.emulateMedia({ colorScheme: mode.other })
      await choose(page, mode)
    })
    await checkSignedOutScreens(page, mode, evidence.step)
  }
})

test("AC3: the app remembers my choice the next time I open it", async ({ page, browser, evidence }) => {
  // Notes which mode the page is in at the moment its content starts to load, on every load:
  // a remembered mode has to be there from the start, not arrive after a flash of the other one.
  await page.addInitScript(() => {
    const watcher = new MutationObserver(() => {
      if (!document.body) return
      const root = document.documentElement
      root.setAttribute("data-theme-at-start", root.getAttribute("data-theme") ?? "none")
      watcher.disconnect()
    })
    watcher.observe(document, { childList: true, subtree: true })
  })
  const expectFromTheStart = (mode: Mode) =>
    expect(page.locator("html")).toHaveAttribute("data-theme-at-start", mode.theme)

  await evidence.step("Open the home page and choose Dark", async () => {
    await page.goto("/")
    await choose(page, DARK)
    await expectMode(page, DARK)
  })
  await evidence.step("Leave the app", async () => {
    await page.goto("about:blank")
  })
  await evidence.step("Open it again: it is dark, from the first moment", async () => {
    await page.goto("/")
    await expectMode(page, DARK)
    await expectFromTheStart(DARK)
  })

  await evidence.step("Choose Light, and leave again", async () => {
    await choose(page, LIGHT)
    await expectMode(page, LIGHT)
    await page.goto("about:blank")
  })
  await evidence.step("Open it again: it is light, from the first moment", async () => {
    await page.goto("/")
    await expectMode(page, LIGHT)
    await expectFromTheStart(LIGHT)
  })

  await evidence.step("Choose Dark once more, then close the browser window", async () => {
    await choose(page, DARK)
    await expectMode(page, DARK)
  })
  await evidence.step("A new browser window, another day: still dark, on every screen", async () => {
    const saved = await page.context().storageState()
    const nextVisit = await browser.newContext({
      storageState: saved,
      baseURL: test.info().project.use.baseURL,
    })
    const later = await nextVisit.newPage()
    await later.goto("/")
    await expectMode(later, DARK)
    await later.goto("/no-such-page")
    await expectMode(later, DARK)
    // Signed out in that window only: the sign-in screen remembers the mode too.
    await nextVisit.clearCookies()
    await later.goto("/sign-in")
    await expect(later.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
    await expectMode(later, DARK)
    await nextVisit.close()
  })
})
