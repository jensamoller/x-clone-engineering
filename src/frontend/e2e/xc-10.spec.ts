import type { Page, Request } from "@playwright/test"

import { expect, test } from "./fixtures"
import { postOwnTweet, throwawayAccount, tweetOnApi, type Tweet } from "./throwaway"

// XC-10 — Like and unlike a tweet. Runs as a throwaway account (see ./throwaway.ts for why, and
// for the person's agreement): each test posts a tweet of its own and likes that one.
test.use({ storageState: throwawayAccount("xc10") })

const LIKE_FAILED = "Your like could not be saved. Try again."
const LIKE_API = "**/api/tweets/*/like"

const isLikeCall = (request: Request, method: "POST" | "DELETE") =>
  request.method() === method && /\/api\/tweets\/[^/]+\/like$/.test(new URL(request.url()).pathname)

const cardOf = (page: Page, tweet: Tweet) => page.getByRole("article").filter({ hasText: tweet.content })
const likeButton = (page: Page, tweet: Tweet) => cardOf(page, tweet).getByRole("button", { name: /^Like / })

/** The button shows this state: pressed or not, with this count next to it. */
async function expectLike(page: Page, tweet: Tweet, liked: boolean, count: number) {
  const button = likeButton(page, tweet)
  await expect(button).toHaveAttribute("aria-pressed", String(liked))
  await expect(button).toHaveAccessibleName(`Like ${count.toString()}`)
}

async function openHomeWith(page: Page, label: string): Promise<Tweet> {
  const tweet = await postOwnTweet(page, label)
  await page.goto("/")
  await expect(cardOf(page, tweet)).toBeVisible()
  return tweet
}

/** Taps the like button and returns the API's answer to that tap. */
async function tapLike(page: Page, tweet: Tweet, method: "POST" | "DELETE") {
  const answer = page.waitForResponse((r) => isLikeCall(r.request(), method))
  await likeButton(page, tweet).click()
  return answer
}

/** Holds every like call back, as on a slow connection, until `release()` is called. */
async function holdLikeCalls(page: Page) {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const state = { answered: 0, release: () => release() }
  await page.route(LIKE_API, async (route) => {
    await held
    state.answered += 1
    await route.continue()
  })
  return state
}

test("AC1: tapping like once likes the tweet, tapping again removes my like", async ({
  page,
  evidence,
}) => {
  const tweet = await evidence.step("Open the home page, with a tweet nobody has liked", async () => {
    const posted = await openHomeWith(page, "XC-10 test · like me")
    await expectLike(page, posted, false, 0)
    return posted
  })

  const liked = await evidence.step("Tap like, once", () => tapLike(page, tweet, "POST"))
  await evidence.step("The tweet is liked: on screen, and on the API", async () => {
    expect(liked.status()).toBe(200)
    await expectLike(page, tweet, true, 1)
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ likedByMe: true, likeCount: 1 })
  })
  await evidence.step("After a reload it is still liked", async () => {
    await page.reload()
    await expectLike(page, tweet, true, 1)
  })

  const unliked = await evidence.step("Tap like again, once", () => tapLike(page, tweet, "DELETE"))
  await evidence.step("My like is removed: on screen, and on the API", async () => {
    expect(unliked.status()).toBe(200)
    await expectLike(page, tweet, false, 0)
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ likedByMe: false, likeCount: 0 })
  })
  await evidence.step("After a reload it is still not liked", async () => {
    await page.reload()
    await expectLike(page, tweet, false, 0)
  })
})

test("AC2: the count and the button update immediately, even on a slow connection", async ({
  page,
  evidence,
}) => {
  const tweet = await evidence.step("Open the home page, with a tweet nobody has liked", () =>
    openHomeWith(page, "XC-10 test · slow connection")
  )
  const slow = await holdLikeCalls(page)

  await evidence.step("Tap like, on a connection that does not answer", async () => {
    await likeButton(page, tweet).click()
  })
  await evidence.step("Count and button have changed already, before any answer", async () => {
    await expectLike(page, tweet, true, 1)
    expect(slow.answered).toBe(0)
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ likedByMe: false, likeCount: 0 })
  })

  await evidence.step("Tap again, still with no answer: it changes back at once", async () => {
    await likeButton(page, tweet).click()
    await expectLike(page, tweet, false, 0)
    expect(slow.answered).toBe(0)
  })
  await evidence.step("Tap once more: liked again at once", async () => {
    await likeButton(page, tweet).click()
    await expectLike(page, tweet, true, 1)
    expect(slow.answered).toBe(0)
  })

  await evidence.step("The connection answers: the screen stays as it was, and the API agrees", async () => {
    slow.release()
    await expect.poll(() => slow.answered).toBeGreaterThan(0)
    await expect
      .poll(async () => (await tweetOnApi(page, tweet.id)).likedByMe)
      .toBe(true)
    await expectLike(page, tweet, true, 1)
  })
})

test("AC3: if saving my like fails, the count goes back and I see a message", async ({
  page,
  evidence,
}) => {
  const tweet = await evidence.step("Open the home page, with a tweet nobody has liked", () =>
    openHomeWith(page, "XC-10 test · saving fails")
  )

  // The API takes a moment, then fails: long enough to see the like before it is taken back.
  let failing = true
  await page.route(LIKE_API, async (route) => {
    if (!failing) return route.continue()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({ status: 500, json: { error: "Internal Server Error" } })
  })

  const failed = await evidence.step("Tap like, while saving is broken", async () => {
    const answer = page.waitForResponse((r) => isLikeCall(r.request(), "POST"))
    await likeButton(page, tweet).click()
    await expectLike(page, tweet, true, 1)
    return answer
  })
  await evidence.step("Saving failed: the count and button go back, and a message says so", async () => {
    expect(failed.status()).toBe(500)
    await expectLike(page, tweet, false, 0)
    await expect(page.getByText(LIKE_FAILED, { exact: true })).toBeVisible()
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ likedByMe: false, likeCount: 0 })
  })

  await evidence.step("Like it for real, so there is a like to remove", async () => {
    failing = false
    expect((await tapLike(page, tweet, "POST")).status()).toBe(200)
    await expectLike(page, tweet, true, 1)
    await expect(page.getByText(LIKE_FAILED, { exact: true })).toHaveCount(0, { timeout: 15_000 })
    failing = true
  })
  const failedUnlike = await evidence.step("Tap to remove the like, while saving is broken", async () => {
    const answer = page.waitForResponse((r) => isLikeCall(r.request(), "DELETE"))
    await likeButton(page, tweet).click()
    await expectLike(page, tweet, false, 0)
    return answer
  })
  await evidence.step("Saving failed again: the like and its count come back, with the message", async () => {
    expect(failedUnlike.status()).toBe(500)
    await expectLike(page, tweet, true, 1)
    await expect(page.getByText(LIKE_FAILED, { exact: true })).toBeVisible()
    expect(await tweetOnApi(page, tweet.id)).toMatchObject({ likedByMe: true, likeCount: 1 })
  })
})
