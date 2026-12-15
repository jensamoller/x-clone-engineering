import { randomUUID } from "node:crypto"
import { devices, type Locator, type Page, type Response } from "@playwright/test"

import { expect, test } from "./fixtures"

// XC-14 — Use the app on desktop and mobile browsers. The whole file runs as a phone: a Pixel 7
// (Chrome on Android), with touch, a phone's screen and its mobile layout. Chromium is the only
// browser engine installed for these tests, so "mobile browser" here means mobile Chrome.
//
// Every test starts signed out and makes throwaway accounts of its own, so the saved sign-in is
// never touched, and what the tests post, like, retweet and reply to is their own (the API
// cannot delete a tweet, see ./throwaway.ts). Sign out is tapped, but only ever on a throwaway
// account's own session. A new account sees only its own tweets, so the one thing the tests
// answer themselves is the older part of the timeline that AC1 scrolls to.
const PHONE = devices["Pixel 7"]
const SMALL_PHONE = { width: 320, height: 568 } // the narrowest phones still in use
const DESKTOP = { width: 1280, height: 720 }

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: PHONE.viewport,
  userAgent: PHONE.userAgent,
  deviceScaleFactor: PHONE.deviceScaleFactor,
  isMobile: true,
  hasTouch: true,
  // The evidence videos are recorded at the phone's own size, not letterboxed into a desktop one.
  // eslint-disable-next-line no-empty-pattern -- Playwright wants a destructured first argument
  video: async ({}, provide, testInfo) => {
    await provide(testInfo.project.name === "evidence" ? { mode: "on", size: PHONE.viewport } : "off")
  },
})

// A real PNG, 320 × 180: the API checks an upload's bytes, not its name.
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0CAIAAABqhmJGAAACUElEQVR42u3TtY0YAAAEQXfy8VfwyVVpZmZmZu7JietYaaSpYKU99u/4gKhjEkB54BMDogwM6YFPDogyMKQHPjUgysCQHvj0gCgDQ3rgMwOiDAzpgc8OiDIwpAc+NyDKwJAe+PyAKANDeuALA6IMDOmBLw6IMjCkB740IMrAkB748oAoA0N64CsDogwM6YGvDogyMKQHvjYgysCQHvj6gCgDQ3rgGwOiDAzpgW8OiDIwpAe+NSDKwJAe+PaAKANDeuA7A6IMDOmB7w6IMjCkB743IMrAkB74/oAoA0N64AcDogwM6YEfDogyMKQHfjQgysCQHvjxgCgDQ3rgJwOiDAzpgZ8OiDIwpAd+NiDKwJAe+PmAKANDeuAXA6IMDOmBXw6IMjCkB341IMrAkB749YAoA0N64DcDogwM6YHfDogyMKQHfjcgysCQHvj9gCgDQ3rgDwOiDAzpgT8OiDIwpAf+NCDKwJAe+POAKANDeuAvA6IMDOmBvw6IMjCkB/42IMrAkB74+4AoA0N64B8DogwM6YF/DogyMKQH/jUgysCQHvj3gCgDQ3rgPwOiDAzpgf8OiDIwlAc+ODwCogwMBgYMDBgYDAwYGDAwYGAwMGBgwMBgYMDAgIEBA4OBAQMDBgYMDAYGDAwYGAwMGBgwMGBgMDBgYMDAgIHBwICBAQODgQEDAwYGDAwGBgwMGBgMrAIYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGDAwGBgwMGBgMDBgYMDAgIHBwICBAQMDB4dH/wGus3BC0EHroAAAAABJRU5ErkJggg==",
  "base64"
)

const LIKE_FAILED = "Couldn't save your like. Try again."

type Account = { name: string; email: string; password: string }
type Step = <T>(caption: string, body: () => Promise<T>) => Promise<T>

const newAccount = (where: string): Account => ({
  name: `XC-14 ${where}`,
  email: `xc14-${Date.now()}-${randomUUID().slice(0, 8)}@example.com`,
  password: `Pw-${randomUUID()}`,
})
const unique = (label: string) => `XC-14 test · ${label} · ${randomUUID().slice(0, 8)}`

const OLDEST_TWEET = "Older tweet 105"

/** Tweets from long ago, for a timeline long enough to scroll. They exist in the test only. */
const olderTweets = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => {
    const number = from + index + 1
    return {
      id: `xc14-older-${number.toString()}`,
      authorId: "xc14-someone",
      author: { name: "Someone Else", handle: "someone" },
      content: `Older tweet ${number.toString()}`,
      mediaUrls: [],
      createdAt: new Date(Date.UTC(2026, 0, 1) - number * 3_600_000).toISOString(),
      likeCount: 0,
      retweetCount: 0,
      replyCount: 0,
      likedByMe: false,
      retweetedByMe: false,
    }
  })

const isCall = (response: Response, method: string, path: RegExp) =>
  response.request().method() === method && path.test(new URL(response.url()).pathname)

const composer = (page: Page) => page.getByRole("form", { name: "Write a tweet" })
const cardOf = (page: Page, text: string) => page.getByRole("article").filter({ hasText: text })
/** A tweet on the timeline with everything under it: its replies and its reply box. */
const tweetOf = (page: Page, text: string) =>
  page.locator("[data-tweet-id]").filter({ has: cardOf(page, text) })
const signOutButton = (page: Page) => page.getByRole("button", { name: /^Sign out/ })

/**
 * Every screen and every action of the app, once, the way a person on this device would: with
 * a finger on the phone, with the mouse on the desktop. Each action has to be accepted by the
 * API and show on screen.
 */
async function useTheWholeApp(page: Page, where: "phone" | "desktop", step: Step) {
  const touch = where === "phone"
  const press = (target: Locator) => (touch ? target.tap() : target.click())
  const account = newAccount(where)
  const plainText = unique(`words only, on the ${where}`)
  const imageText = unique(`with an image, on the ${where}`)
  const replyText = unique(`a reply, on the ${where}`)

  /** Presses the target and returns the API's answer to the call it makes. */
  const pressFor = async (target: Locator, method: string, path: RegExp) => {
    const answer = page.waitForResponse((r) => isCall(r, method, path))
    await press(target)
    return answer
  }

  await step(`On the ${where}, signed out: any page leads to the sign-in screen`, async () => {
    await page.goto("/")
    await expect(page).toHaveURL(/\/sign-in$/)
    await expect(page.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
  })
  await step("Follow the link to the sign-up screen", async () => {
    await press(page.getByRole("link", { name: "Sign up" }))
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible()
  })
  await step("Sign up with a name, an email and a password", async () => {
    await page.getByLabel("Name").fill(account.name)
    await page.getByLabel("Email").fill(account.email)
    await page.getByLabel("Password", { exact: true }).fill(account.password)
    await page.getByLabel("Confirm password").fill(account.password)
    const answer = await pressFor(page.getByRole("button", { name: "Sign up" }), "POST", /\/sign-up\/email$/)
    expect(answer.status()).toBe(200)
  })
  await step("We are in the app, on the home timeline", async () => {
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible()
    await expect(signOutButton(page)).toBeVisible()
    await expect(composer(page)).toBeVisible()
    await expect(page.getByText("Loading tweets…")).toHaveCount(0)
  })

  await step("Post a tweet", async () => {
    await composer(page).getByRole("textbox", { name: "Tweet text" }).fill(plainText)
    const answer = await pressFor(composer(page).getByRole("button", { name: "Post", exact: true }), "POST", /\/api\/tweets$/)
    expect(answer.status()).toBe(201)
    await expect(page.getByRole("article").first()).toContainText(plainText)
  })
  await step("Post a tweet with an image", async () => {
    await composer(page).getByRole("textbox", { name: "Tweet text" }).fill(imageText)
    await composer(page)
      .locator('input[type="file"]')
      .setInputFiles({ name: "hills.png", mimeType: "image/png", buffer: PHOTO })
    await expect(composer(page).getByRole("img", { name: "Image to attach" })).toBeVisible()
    const answer = await pressFor(composer(page).getByRole("button", { name: "Post", exact: true }), "POST", /\/api\/tweets$/)
    expect(answer.status()).toBe(201)
    await expect(page.getByRole("article").first()).toContainText(imageText)
    const image = cardOf(page, imageText).getByRole("img")
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  })

  const like = cardOf(page, plainText).getByRole("button", { name: /^Like / })
  await step("Like a tweet, then take the like back", async () => {
    expect((await pressFor(like, "POST", /\/like$/)).status()).toBe(200)
    await expect(like).toHaveAttribute("aria-pressed", "true")
    await expect(like).toHaveAccessibleName("Like 1")
    expect((await pressFor(like, "DELETE", /\/like$/)).status()).toBe(200)
    await expect(like).toHaveAttribute("aria-pressed", "false")
    await expect(like).toHaveAccessibleName("Like 0")
  })
  const retweet = cardOf(page, plainText).getByRole("button", { name: /^Retweet / })
  await step("Retweet it, then undo the retweet", async () => {
    expect((await pressFor(retweet, "POST", /\/retweet$/)).status()).toBe(200)
    await expect(retweet).toHaveAttribute("aria-pressed", "true")
    await expect(retweet).toHaveAccessibleName("Retweet 1")
    expect((await pressFor(retweet, "DELETE", /\/retweet$/)).status()).toBe(200)
    await expect(retweet).toHaveAttribute("aria-pressed", "false")
    await expect(retweet).toHaveAccessibleName("Retweet 0")
  })
  await step("Reply to it: the reply shows right under the tweet", async () => {
    const thread = tweetOf(page, plainText)
    await press(cardOf(page, plainText).getByRole("button", { name: /^Reply / }))
    await thread.getByRole("textbox", { name: "Reply text" }).fill(replyText)
    const answer = await pressFor(thread.getByRole("button", { name: "Reply", exact: true }), "POST", /\/api\/tweets$/)
    expect(answer.status()).toBe(201)
    await expect(thread.getByRole("list", { name: "Replies" }).getByRole("listitem")).toHaveText([
      new RegExp(replyText),
    ])
    await expect(cardOf(page, plainText).getByRole("button", { name: /^Reply / })).toHaveAccessibleName("Reply 1")
  })

  await step("Scroll down: older tweets load by themselves", async () => {
    // A new account's timeline is only as long as what it has posted, so the test adds older
    // tweets below the real ones: a screenful now, and more when the app asks for the next page.
    await page.route("**/api/timeline*", async (route) => {
      if (new URL(route.request().url()).searchParams.has("cursor")) {
        return route.fulfill({ json: { items: olderTweets(100, 5), nextCursor: null } })
      }
      const response = await route.fetch()
      const real = (await response.json()) as { items: object[] }
      return route.fulfill({
        response,
        json: { items: [...real.items, ...olderTweets(0, 12)], nextCursor: "xc-14-older" },
      })
    })
    await page.reload()
    const tweets = page.getByRole("article")
    await expect(cardOf(page, plainText)).toBeVisible()
    await expect(tweets).toHaveCount(2 + 12)
    await expect(page.getByText(OLDEST_TWEET)).toHaveCount(0)

    const older = page.waitForResponse(
      (r) => isCall(r, "GET", /\/api\/timeline$/) && new URL(r.url()).searchParams.has("cursor")
    )
    await tweets.last().scrollIntoViewIfNeeded()
    await page.mouse.wheel(0, 600)
    expect((await older).status()).toBe(200)
    await expect(tweets).toHaveCount(2 + 12 + 5)
    await expect(page.getByText(OLDEST_TWEET)).toBeVisible()
    await expect(page.getByRole("button", { name: /next|more|older/i })).toHaveCount(0)
    await page.unroute("**/api/timeline*")
  })

  await step("Switch to dark mode, and back to light", async () => {
    await page.evaluate(() => window.scrollTo(0, 0))
    await press(page.getByRole("radio", { name: "Dark", exact: true }))
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
    await press(page.getByRole("radio", { name: "Light", exact: true }))
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light")
  })

  await step("A page that does not exist says so, and leads back home", async () => {
    await page.goto("/no-such-page")
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
    await press(page.getByRole("main").getByRole("link"))
    await expect(page).toHaveURL(/\/$/)
    await expect(cardOf(page, imageText)).toBeVisible()
  })

  await step("Sign out: back on the sign-in screen", async () => {
    await press(signOutButton(page))
    await expect(page).toHaveURL(/\/sign-in$/)
    await expect(page.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
  })
  await step("Sign in again with the same email and password", async () => {
    await page.getByLabel("Email").fill(account.email)
    await page.getByLabel("Password").fill(account.password)
    const answer = await pressFor(page.getByRole("button", { name: "Sign in" }), "POST", /\/sign-in\/email$/)
    expect(answer.status()).toBe(200)
  })
  await step("We are back in the app, and the tweets from before are there", async () => {
    await expect(page).toHaveURL(/\/$/)
    await expect(signOutButton(page)).toBeVisible()
    await expect(cardOf(page, plainText)).toBeVisible()
    await expect(tweetOf(page, plainText).getByRole("list", { name: "Replies" })).toContainText(replyText)
  })
}

type Fit = {
  /** The page is laid out at the phone's own width, and shown at its real size. */
  layoutWidth: number
  zoom: number
  sidewaysScroll: number
  cutOff: string[]
  tooSmallToRead: string[]
  tooSmallToTap: string[]
  fieldsThatZoom: string[]
}

/**
 * How the page in front of us fits the screen, measured in the page itself.
 * - cut off: anything that reaches past the left or right edge of the screen, or whose text is
 *   clipped by its own box.
 * - too small to read: text under 12 px.
 * - too small to tap: a button, link, switch or field under 24 × 24 px (WCAG 2.2 AA; links inside
 *   a sentence are left out, as there).
 * - fields that zoom: a text field under 16 px, which makes a phone's browser zoom in on focus.
 */
async function measureFit(page: Page): Promise<Fit> {
  // Scrolling sideways must not be possible at all: try it.
  await page.evaluate(() => window.scrollBy(200, 0))
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const describe = (element: Element) => {
      const text = (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)
      const box = element.getBoundingClientRect()
      return `<${element.tagName.toLowerCase()}> “${text}” ${Math.round(box.left).toString()}–${Math.round(box.right).toString()} × ${Math.round(box.height).toString()}`
    }
    const onScreen = (element: Element) => {
      if (element.closest("#__ev-caption, #__ev-cursor")) return false
      if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
      const box = element.getBoundingClientRect()
      return box.width > 1 && box.height > 1 // leaves out what is there for screen readers only
    }

    const fit: Fit = {
      layoutWidth: window.innerWidth,
      zoom: window.visualViewport?.scale ?? 1,
      sidewaysScroll: Math.max(window.scrollX, document.documentElement.scrollWidth - width),
      cutOff: [],
      tooSmallToRead: [],
      tooSmallToTap: [],
      fieldsThatZoom: [],
    }

    for (const element of document.body.querySelectorAll("*")) {
      if (!onScreen(element)) continue
      const box = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      if (box.left < -0.5 || box.right > width + 0.5) fit.cutOff.push(describe(element))
      const clipsText = style.overflowX !== "visible" && element.scrollWidth > element.clientWidth + 1
      const ownText = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())
      if (ownText && clipsText) fit.cutOff.push(`clipped: ${describe(element)}`)
      if (ownText && parseFloat(style.fontSize) < 12) fit.tooSmallToRead.push(describe(element))
    }
    for (const control of document.querySelectorAll("button, a, input, textarea, select, [role='radio']")) {
      if (!onScreen(control)) continue
      const box = control.getBoundingClientRect()
      const inSentence = control.tagName === "A" && control.parentElement?.tagName === "P"
      if (!inSentence && (box.width < 24 || box.height < 24)) fit.tooSmallToTap.push(describe(control))
      if (control.matches("input, textarea, select") && parseFloat(getComputedStyle(control).fontSize) < 16) {
        fit.fieldsThatZoom.push(describe(control))
      }
    }
    return fit
  })
}

/** Nothing is cut off, and everything can be read and tapped as it is, without zooming. */
async function expectToFit(page: Page, width: number, screen: string) {
  expect(await measureFit(page), `${screen}, on a screen ${width.toString()} wide`).toEqual({
    layoutWidth: width,
    zoom: 1,
    sidewaysScroll: 0,
    cutOff: [],
    tooSmallToRead: [],
    tooSmallToTap: [],
    fieldsThatZoom: [],
  })
}

/** Scrolled to (up or down only: sideways is not possible), the control lies fully on screen. */
async function expectInReach(control: Locator) {
  await control.scrollIntoViewIfNeeded()
  // Measured in the page, to the pixel: on a phone's dense screen the browser's own "in
  // viewport" ratio comes out a fraction under 1 for a box that ends on a half pixel.
  const outside = () =>
    control.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const { clientWidth, clientHeight } = document.documentElement
      return Math.max(0, -box.left, -box.top, box.right - clientWidth, box.bottom - clientHeight)
    })
  await expect.poll(outside, "pixels of it that lie off the screen").toBeLessThan(1)
}

/** Every control on screen is within reach: scrolled to, it lies fully inside the screen. */
async function expectAllControlsInReach(page: Page) {
  const controls = page.locator("button:visible, a:visible, [role='radio']:visible, textarea:visible, input:visible:not([type='file'])")
  const count = await controls.count()
  expect(count).toBeGreaterThan(0)
  for (let index = 0; index < count; index += 1) {
    await expectInReach(controls.nth(index))
  }
}

test("AC1: all the app's screens and actions work in desktop and mobile browsers", async ({
  page,
  browser,
  evidence,
}) => {
  test.setTimeout(test.info().timeout * 2)

  await useTheWholeApp(page, "phone", evidence.step)

  await evidence.step("The same, start to finish, in a desktop browser window", async () => {
    const context = await browser.newContext({
      ...devices["Desktop Chrome"],
      viewport: DESKTOP,
      storageState: { cookies: [], origins: [] },
      baseURL: test.info().project.use.baseURL,
    })
    await useTheWholeApp(await context.newPage(), "desktop", (caption, body) => test.step(caption, body))
    await context.close()
  })
})

test("AC2: on a phone-sized screen, nothing is cut off and I can use it without zooming", async ({
  page,
  evidence,
}) => {
  test.setTimeout(test.info().timeout * 2)
  const account = newAccount("phone-sized")
  // The hardest things to fit: a long name, and a tweet that is one long word with no spaces.
  account.name = "Bartholomew Featherstonehaugh-Cholmondeley"
  const longWord = `${"Supercalifragilisticexpialidocious".repeat(6)}${randomUUID().slice(0, 8)}`
  const imageText = unique("a picture on a small screen")
  const replyText = unique("a reply on a small screen")

  await evidence.step("A new account, with a long name, a long tweet, a picture and a reply", async () => {
    const signUp = await page.request.post("/api/auth/sign-up/email", { data: account })
    expect(signUp.status()).toBe(200)
    const long = await page.request.post("/api/tweets", { data: { content: longWord } })
    expect(long.status()).toBe(201)
    const { id } = (await long.json()) as { id: string }
    const reply = await page.request.post("/api/tweets", { data: { content: replyText, parentTweetId: id } })
    expect(reply.status()).toBe(201)
    await page.goto("/")
    await composer(page).getByRole("textbox", { name: "Tweet text" }).fill(imageText)
    await composer(page)
      .locator('input[type="file"]')
      .setInputFiles({ name: "hills.png", mimeType: "image/png", buffer: PHOTO })
    const posted = page.waitForResponse((r) => isCall(r, "POST", /\/api\/tweets$/))
    await composer(page).getByRole("button", { name: "Post", exact: true }).tap()
    expect((await posted).status()).toBe(201)
    await expect(cardOf(page, imageText).getByRole("img")).toBeVisible()
  })

  for (const size of [PHONE.viewport, SMALL_PHONE]) {
    const wide = `${size.width.toString()} × ${size.height.toString()}`

    await evidence.step(`A phone screen of ${wide}: the home timeline`, async () => {
      await page.setViewportSize(size)
      await page.goto("/")
      await expect(cardOf(page, longWord)).toBeVisible()
      await expect(tweetOf(page, longWord).getByRole("list", { name: "Replies" })).toContainText(replyText)
      await expect(cardOf(page, imageText).getByRole("img")).toBeVisible()
      await expectToFit(page, size.width, "Home")
    })
    await evidence.step(`${wide}: the header, and writing a tweet with an image`, async () => {
      await page.evaluate(() => window.scrollTo(0, 0))
      await expectInReach(signOutButton(page))
      await expectInReach(page.getByRole("radio", { name: "Dark", exact: true }))
      await composer(page).getByRole("textbox", { name: "Tweet text" }).fill(`${longWord} and some more words after it`)
      await composer(page)
        .locator('input[type="file"]')
        .setInputFiles({ name: "hills.png", mimeType: "image/png", buffer: PHOTO })
      await expect(composer(page).getByRole("img", { name: "Image to attach" })).toBeVisible()
      await expectInReach(composer(page).getByRole("button", { name: "Post", exact: true }))
      await expectToFit(page, size.width, "Home while writing a tweet")
    })
    await evidence.step(`${wide}: writing a reply, and every button within reach`, async () => {
      await cardOf(page, longWord).getByRole("button", { name: /^Reply / }).tap()
      const thread = tweetOf(page, longWord)
      await thread.getByRole("textbox", { name: "Reply text" }).fill("Typing a reply with my thumbs.")
      await expectInReach(thread.getByRole("button", { name: "Reply", exact: true }))
      await expectToFit(page, size.width, "Home while writing a reply")
      await expectAllControlsInReach(page)
    })
    await evidence.step(`${wide}: a message when something goes wrong`, async () => {
      await page.route("**/api/tweets/*/like", (route) =>
        route.fulfill({ status: 500, json: { error: "Internal Server Error" } })
      )
      await cardOf(page, longWord).getByRole("button", { name: /^Like / }).tap()
      await expectInReach(page.getByText(LIKE_FAILED, { exact: true }))
      await expectToFit(page, size.width, "Home with a message")
      await page.unroute("**/api/tweets/*/like")
    })
    await evidence.step(`${wide}: in dark mode too`, async () => {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.getByRole("radio", { name: "Dark", exact: true }).tap()
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
      await expectToFit(page, size.width, "Home in dark mode")
      await page.getByRole("radio", { name: "Light", exact: true }).tap()
    })
    await evidence.step(`${wide}: a page that does not exist`, async () => {
      await page.goto("/no-such-page")
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
      await expectToFit(page, size.width, "Page not found")
      await expectAllControlsInReach(page)
    })
  }

  await evidence.step("Sign out, to see the screens from before signing in", async () => {
    await signOutButton(page).tap()
    await expect(page.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
  })
  for (const size of [PHONE.viewport, SMALL_PHONE]) {
    const wide = `${size.width.toString()} × ${size.height.toString()}`
    const screens = [
      { path: "/sign-in", heading: "Sign in to X Clone", submit: "Sign in" },
      { path: "/sign-up", heading: "Create your account", submit: "Sign up" },
    ]
    for (const { path, heading, submit } of screens) {
      await evidence.step(`${wide}: the ${path.slice(1)} screen, empty and with its error messages`, async () => {
        await page.setViewportSize(size)
        await page.goto(path)
        await expect(page.getByRole("heading", { name: heading })).toBeVisible()
        await expectToFit(page, size.width, path)
        await expectAllControlsInReach(page)
        await page.getByRole("button", { name: submit }).tap()
        await expect(page.getByText("Email is required")).toBeVisible()
        await page.getByLabel("Email").fill("a-rather-long-email-address-for-a-small-screen@example.com")
        await expectToFit(page, size.width, `${path} with errors`)
        await expectAllControlsInReach(page)
      })
    }
  }
})
