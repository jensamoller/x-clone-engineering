import type { Page, Response } from "@playwright/test"

import { expect, test } from "./fixtures"

// XC-8 — Scroll the home timeline. Runs signed in as the saved user, and only reads: AC1 and AC2
// use the shared API's real timeline, AC3 and AC4 need tweets this test cannot create or remove
// there (a tweet with an image, no tweets at all), so they answer the timeline call themselves.

type Tweet = {
  id: string
  author: { name: string; handle: string }
  content: string
  mediaUrls: string[]
  createdAt: string
}
type TimelinePage = { items: Tweet[]; nextCursor: string | null }

const isTimelineCall = (response: Response, page: "first" | "next") => {
  const url = new URL(response.url())
  if (url.pathname !== "/api/timeline") return false
  return url.searchParams.has("cursor") === (page === "next")
}

/** Opens the home page and returns the first timeline page exactly as the API sent it. */
async function openHome(page: Page): Promise<TimelinePage> {
  const firstPage = page.waitForResponse((r) => isTimelineCall(r, "first"))
  await page.goto("/")
  const response = await firstPage
  expect(response.status()).toBe(200)
  return (await response.json()) as TimelinePage
}

/** Makes the timeline call return these tweets instead of the shared API's. */
async function serveTimeline(page: Page, timeline: TimelinePage) {
  await page.route("**/api/timeline*", (route) => route.fulfill({ json: timeline }))
}

const handleOf = (tweet: Tweet) => `@${tweet.author.handle.replace(/^@+/, "")}`

test("AC1: tweets from all users, newest first", async ({ page, evidence }) => {
  const timeline = await evidence.step("Open the home timeline", () => openHome(page))
  const tweets = page.getByRole("article")

  await evidence.step("The timeline lists the tweets the API has, in the same order", async () => {
    expect(timeline.items.length).toBeGreaterThan(1)
    await expect(tweets.nth(timeline.items.length - 1)).toBeVisible()
    const shown = await tweets.locator("time").evaluateAll((times) =>
      times.map((time) => time.getAttribute("datetime"))
    )
    expect(shown.slice(0, timeline.items.length)).toEqual(
      timeline.items.map((tweet) => tweet.createdAt)
    )
  })

  await evidence.step("Newest first: every tweet is at least as new as the one below it", async () => {
    const shown = await tweets.locator("time").evaluateAll((times) =>
      times.map((time) => Date.parse(time.getAttribute("datetime") ?? ""))
    )
    expect(shown.every((time) => Number.isFinite(time))).toBe(true)
    expect(shown).toEqual([...shown].sort((a, b) => b - a))
  })

  await evidence.step("From all users: more than one author, not only the signed-in user", async () => {
    const session = await page.request.get("/api/auth/get-session")
    const me = ((await session.json()) as { user: { handle: string } }).user.handle.replace(/^@+/, "")
    const authors = new Set(timeline.items.map((tweet) => tweet.author.handle.replace(/^@+/, "")))
    expect(authors.size).toBeGreaterThan(1)
    const others = timeline.items.filter((tweet) => tweet.author.handle.replace(/^@+/, "") !== me)
    expect(others.length).toBeGreaterThan(0)
    await expect(
      tweets.filter({ has: page.getByText(handleOf(others[0]), { exact: true }) }).first()
    ).toBeVisible()
  })
})

test("AC2: more tweets load automatically on scroll, no next-page button", async ({
  page,
  evidence,
}) => {
  const timeline = await evidence.step("Open the home timeline", () => openHome(page))
  const tweets = page.getByRole("article")
  const pagingButton = page.getByRole("button", { name: /next|more|older/i })

  await evidence.step("The first page is shown, with more to come and no paging button", async () => {
    await expect(tweets).toHaveCount(timeline.items.length)
    expect(timeline.nextCursor).not.toBeNull()
    await expect(pagingButton).toHaveCount(0)
  })

  const nextPage = await evidence.step("Scroll down to the last tweet, and click nothing", async () => {
    const nextResponse = page.waitForResponse((r) => isTimelineCall(r, "next"))
    await tweets.last().scrollIntoViewIfNeeded()
    await page.mouse.wheel(0, 600)
    const response = await nextResponse
    expect(response.status()).toBe(200)
    return (await response.json()) as TimelinePage
  })

  await evidence.step("Older tweets appeared below by themselves", async () => {
    expect(nextPage.items.length).toBeGreaterThan(0)
    await expect
      .poll(() => tweets.count())
      .toBeGreaterThanOrEqual(timeline.items.length + nextPage.items.length)
    const shown = await tweets.locator("time").evaluateAll((times) =>
      times.map((time) => time.getAttribute("datetime"))
    )
    expect(shown.slice(0, timeline.items.length + nextPage.items.length)).toEqual(
      [...timeline.items, ...nextPage.items].map((tweet) => tweet.createdAt)
    )
    await expect(pagingButton).toHaveCount(0)
  })
})

test("AC3: each tweet shows name, handle, time, text and its image", async ({ page, evidence }) => {
  const timeline = await evidence.step("Open the home timeline", () => openHome(page))

  await evidence.step("Every tweet from the API shows its author, handle, time and text", async () => {
    const tweets = page.getByRole("article")
    for (const [index, tweet] of timeline.items.entries()) {
      const card = tweets.nth(index)
      await expect(card.getByText(tweet.author.name, { exact: true }).first()).toBeVisible()
      await expect(card.getByText(handleOf(tweet), { exact: true })).toBeVisible()
      await expect(card.locator("time")).toHaveAttribute("datetime", tweet.createdAt)
      await expect(card.locator("time")).toHaveText(/\S/)
      if (tweet.content) await expect(card.locator("p")).toHaveText(tweet.content)
      await expect(card.getByRole("img")).toHaveCount(tweet.mediaUrls.length)
    }
  })

  // A tweet with an image and one without, so both cases are proven whatever the shared
  // timeline holds today.
  const picture =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300">' +
        '<rect width="600" height="300" fill="#1d9bf0"/>' +
        '<circle cx="300" cy="150" r="90" fill="#fff"/></svg>'
    )
  const postedAt = new Date(Date.now() - 5 * 60_000).toISOString()
  const withImage: Tweet = {
    id: "11111111-1111-4111-8111-111111111111",
    author: { name: "Ada Lovelace", handle: "@ada" },
    content: "Sunrise over the engine room.",
    mediaUrls: [picture],
    createdAt: postedAt,
  }
  const withoutImage: Tweet = {
    id: "22222222-2222-4222-8222-222222222222",
    author: { name: "Grace Hopper", handle: "grace" },
    content: "Words only today.",
    mediaUrls: [],
    createdAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  }

  await evidence.step("Show a tweet that has an image, and one that has none", async () => {
    await serveTimeline(page, { items: [withImage, withoutImage], nextCursor: null })
    await page.reload()
    await expect(page.getByRole("article")).toHaveCount(2)
  })

  await evidence.step("The first shows name, handle, when it was posted, text and the image", async () => {
    const card = page.getByRole("article").nth(0)
    await expect(card.getByText("Ada Lovelace", { exact: true })).toBeVisible()
    await expect(card.getByText("@ada", { exact: true })).toBeVisible()
    await expect(card.locator("time")).toHaveAttribute("datetime", postedAt)
    await expect(card.locator("time")).toHaveText("5m")
    await expect(card.getByText("Sunrise over the engine room.", { exact: true })).toBeVisible()
    const image = card.getByRole("img")
    await expect(image).toBeVisible()
    await expect(image).toHaveAttribute("src", picture)
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600)
  })

  await evidence.step("The second shows the same details, and no image", async () => {
    const card = page.getByRole("article").nth(1)
    await expect(card.getByText("Grace Hopper", { exact: true })).toBeVisible()
    await expect(card.getByText("@grace", { exact: true })).toBeVisible()
    await expect(card.locator("time")).toHaveText("3h")
    await expect(card.getByText("Words only today.", { exact: true })).toBeVisible()
    await expect(card.getByRole("img")).toHaveCount(0)
  })
})

test("AC4: with no tweets yet, a simple empty message", async ({ page, evidence }) => {
  await evidence.step("Open the home timeline when nobody has posted", async () => {
    await serveTimeline(page, { items: [], nextCursor: null })
    await page.goto("/")
  })

  await evidence.step("A short message takes the place of the tweets", async () => {
    await expect(
      page.getByText("No tweets yet. When someone posts, it will show up here.", { exact: true })
    ).toBeVisible()
    await expect(page.getByRole("article")).toHaveCount(0)
    await expect(page.getByRole("alert")).toHaveCount(0)
  })
})
