import type { Page, Request } from "@playwright/test"

import { expect, test } from "./fixtures"
import { postOwnTweet, throwawayAccount, tweetOnApi, type Tweet } from "./throwaway"

// XC-11 — Retweet and undo a retweet. Runs as a throwaway account (see ./throwaway.ts for why, and
// for the person's agreement): each test posts a tweet of its own and retweets that one.
test.use({ storageState: throwawayAccount("xc11") })

const RETWEET_FAILED = "Your retweet could not be saved. Try again."
const RETWEET_API = "**/api/tweets/*/retweet"

const isRetweetCall = (request: Request, method: "POST" | "DELETE") =>
  request.method() === method && /\/api\/tweets\/[^/]+\/retweet$/.test(new URL(request.url()).pathname)

const cardOf = (page: Page, tweet: Tweet) => page.getByRole("article").filter({ hasText: tweet.content })
const retweetButton = (page: Page, tweet: Tweet) => cardOf(page, tweet).getByRole("button", { name: /^Retweet / })

/** The button shows this state: pressed or not, with this count next to it. */
async function expectRetweet(page: Page, tweet: Tweet, retweeted: boolean, count: number) {
  const button = retweetButton(page, tweet)
  await expect(button).toHaveAttribute("aria-pressed", String(retweeted))
  await expect(button).toHaveAccessibleName(`Retweet ${count.toString()}`)
}

async function openHomeWith(page: Page, label: string): Promise<Tweet> {
  const tweet = await postOwnTweet(page, label)
  await page.goto("/")
  await expect(cardOf(page, tweet)).toBeVisible()
  return tweet
}

/** Taps the retweet button and returns the API's answer to that tap. */
async function tapRetweet(page: Page, tweet: Tweet, method: "POST" | "DELETE") {
  const answer = page.waitForResponse((r) => isRetweetCall(r.request(), method))
  await retweetButton(page, tweet).click()
  return answer
}

/** Holds every retweet call back, as on a slow connection, until `release()` is called. */
async function holdRetweetCalls(page: Page) {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const state = { answered: 0, release: () => release() }
  await page.route(RETWEET_API, async (route) => {
    await held
    state.answered += 1
    await route.continue()
  })
  return state
}

test("AC1: tapping retweet once retweets the tweet, tapping again undoes it", async ({
  page,
  evidence,
}) => {
  const tweet = await evidence.step("Open the home page, with a tweet nobody has retweeted", async () => {
    const posted = await openHomeWith(page, "XC-11 test · retweet me")
    await expectRetweet(page, posted, false, 0)
    return posted
  })

  const retweeted = await evidence.step("Tap retweet, once", () => tapRetweet(page, tweet, "POST"))
  await evidence.step("The tweet is retweeted: on screen, and on the API", async () => {
    expect(retweeted.status()).toBe(200)
    await expectRetweet(page, tweet, true, 1)
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ retweetedByMe: true, retweetCount: 1 })
  })
  await evidence.step("After a reload it is still retweeted", async () => {
    await page.reload()
    await expectRetweet(page, tweet, true, 1)
  })

  const undone = await evidence.step("Tap retweet again, once", () => tapRetweet(page, tweet, "DELETE"))
  await evidence.step("My retweet is undone: on screen, and on the API", async () => {
    expect(undone.status()).toBe(200)
    await expectRetweet(page, tweet, false, 0)
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ retweetedByMe: false, retweetCount: 0 })
  })
  await evidence.step("After a reload it is still not retweeted", async () => {
    await page.reload()
    await expectRetweet(page, tweet, false, 0)
  })
})

test("AC2: the count and the button update immediately, even on a slow connection", async ({
  page,
  evidence,
}) => {
  const tweet = await evidence.step("Open the home page, with a tweet nobody has retweeted", () =>
    openHomeWith(page, "XC-11 test · slow connection")
  )
  const slow = await holdRetweetCalls(page)

  await evidence.step("Tap retweet, on a connection that does not answer", async () => {
    await retweetButton(page, tweet).click()
  })
  await evidence.step("Count and button have changed already, before any answer", async () => {
    await expectRetweet(page, tweet, true, 1)
    expect(slow.answered).toBe(0)
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ retweetedByMe: false, retweetCount: 0 })
  })

  await evidence.step("Tap again, still with no answer: it changes back at once", async () => {
    await retweetButton(page, tweet).click()
    await expectRetweet(page, tweet, false, 0)
    expect(slow.answered).toBe(0)
  })
  await evidence.step("Tap once more: retweeted again at once", async () => {
    await retweetButton(page, tweet).click()
    await expectRetweet(page, tweet, true, 1)
    expect(slow.answered).toBe(0)
  })

  await evidence.step("The connection answers: the screen stays as it was, and the API agrees", async () => {
    slow.release()
    await expect.poll(() => slow.answered).toBeGreaterThan(0)
    await expect
      .poll(async () => (await tweetOnApi(page, tweet.id)).retweetedByMe)
      .toBe(true)
    await expectRetweet(page, tweet, true, 1)
  })
})

test("AC3: if saving my retweet fails, the count goes back and I see a message", async ({
  page,
  evidence,
}) => {
  const tweet = await evidence.step("Open the home page, with a tweet nobody has retweeted", () =>
    openHomeWith(page, "XC-11 test · saving fails")
  )

  // The API takes a moment, then fails: long enough to see the retweet before it is taken back.
  let failing = true
  await page.route(RETWEET_API, async (route) => {
    if (!failing) return route.continue()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({ status: 500, json: { error: "Internal Server Error" } })
  })

  const failed = await evidence.step("Tap retweet, while saving is broken", async () => {
    const answer = page.waitForResponse((r) => isRetweetCall(r.request(), "POST"))
    await retweetButton(page, tweet).click()
    await expectRetweet(page, tweet, true, 1)
    return answer
  })
  await evidence.step("Saving failed: the count and button go back, and a message says so", async () => {
    expect(failed.status()).toBe(500)
    await expectRetweet(page, tweet, false, 0)
    await expect(page.getByText(RETWEET_FAILED, { exact: true })).toBeVisible()
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ retweetedByMe: false, retweetCount: 0 })
  })

  await evidence.step("Retweet it for real, so there is a retweet to undo", async () => {
    failing = false
    expect((await tapRetweet(page, tweet, "POST")).status()).toBe(200)
    await expectRetweet(page, tweet, true, 1)
    await expect(page.getByText(RETWEET_FAILED, { exact: true })).toHaveCount(0, { timeout: 15_000 })
    failing = true
  })
  const failedUndo = await evidence.step("Tap to undo the retweet, while saving is broken", async () => {
    const answer = page.waitForResponse((r) => isRetweetCall(r.request(), "DELETE"))
    await retweetButton(page, tweet).click()
    await expectRetweet(page, tweet, false, 0)
    return answer
  })
  await evidence.step("Saving failed again: the retweet and its count come back, with the message", async () => {
    expect(failedUndo.status()).toBe(500)
    await expectRetweet(page, tweet, true, 1)
    await expect(page.getByText(RETWEET_FAILED, { exact: true })).toBeVisible()
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ retweetedByMe: true, retweetCount: 1 })
  })
})
