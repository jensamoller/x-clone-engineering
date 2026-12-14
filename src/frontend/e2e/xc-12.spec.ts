import type { Page, Request } from "@playwright/test"

import { expect, test } from "./fixtures"
import { postOwnTweet, throwawayAccount, tweetOnApi, type Tweet } from "./throwaway"

// XC-12 — Reply to a tweet inline. Runs as a throwaway account (see ./throwaway.ts for why, and
// for the person's agreement): each test posts tweets of its own and replies to those.
test.use({ storageState: throwawayAccount("xc12") })

const isTweetPost = (request: Request) =>
  request.method() === "POST" && new URL(request.url()).pathname === "/api/tweets"

/** One tweet on the timeline with everything that belongs to it: the card, its replies, the form. */
const threadOf = (page: Page, tweet: Tweet) => page.locator(`[data-tweet-id="${tweet.id}"]`)
const cardOf = (page: Page, tweet: Tweet) => threadOf(page, tweet).getByRole("article")
const replyButton = (page: Page, tweet: Tweet) =>
  cardOf(page, tweet).getByRole("button", { name: /^Reply / })
const replyForm = (page: Page, tweet: Tweet) =>
  threadOf(page, tweet).getByRole("form", { name: "Write a reply" })
const replyBox = (page: Page, tweet: Tweet) =>
  replyForm(page, tweet).getByRole("textbox", { name: "Reply text" })
const sendButton = (page: Page, tweet: Tweet) =>
  replyForm(page, tweet).getByRole("button", { name: "Reply", exact: true })
const repliesOf = (page: Page, tweet: Tweet) =>
  threadOf(page, tweet).getByRole("list", { name: "Replies" }).getByRole("listitem")

const uniqueReply = (label: string) => `${label} · ${Math.random().toString(36).slice(2, 10)}`

async function repliesOnApi(page: Page, tweet: Tweet): Promise<string[]> {
  const response = await page.request.get(`/api/tweets/${tweet.id}/replies`)
  expect(response.status()).toBe(200)
  const { items } = (await response.json()) as { items: { content: string }[] }
  return items.map((item) => item.content)
}

async function openHome(page: Page, ...tweets: Tweet[]) {
  await page.goto("/")
  for (const tweet of tweets) await expect(cardOf(page, tweet)).toBeVisible()
}

/** Types a reply under the tweet, presses Reply, and returns the call and the API's answer. */
async function sendReply(page: Page, tweet: Tweet, text: string) {
  await replyBox(page, tweet).fill(text)
  const answer = page.waitForResponse((r) => isTweetPost(r.request()))
  await sendButton(page, tweet).click()
  return answer
}

test("AC1: I can write a reply to a tweet from the timeline", async ({ page, evidence }) => {
  const tweet = await postOwnTweet(page, "XC-12 test · reply to me")
  const text = uniqueReply("A reply written on the timeline")

  await evidence.step("Open the home timeline: the tweet has no replies", async () => {
    await openHome(page, tweet)
    await expect(replyButton(page, tweet)).toHaveAccessibleName("Reply 0")
    await expect(replyForm(page, tweet)).toHaveCount(0)
  })
  await evidence.step("Tap Reply on the tweet: a box to write in opens under it", async () => {
    await replyButton(page, tweet).click()
    await expect(replyBox(page, tweet)).toBeVisible()
    await expect(replyBox(page, tweet)).toBeFocused()
    await expect(page).toHaveURL(/\/$/)
  })
  const answer = await evidence.step("Write a reply and press Reply", () =>
    sendReply(page, tweet, text)
  )
  await evidence.step("The reply is posted, as a reply to that tweet", async () => {
    expect(answer.status()).toBe(201)
    expect(answer.request().postDataJSON()).toMatchObject({
      content: text,
      parentTweetId: tweet.id,
    })
    await expect(repliesOf(page, tweet)).toHaveText([new RegExp(text)])
    await expect(replyButton(page, tweet)).toHaveAccessibleName("Reply 1")
    await expect(replyBox(page, tweet)).toHaveValue("")
    expect(await repliesOnApi(page, tweet)).toEqual([text])
    expect((await tweetOnApi(page, tweet.id)).replyCount).toBe(1)
  })
})

test("AC2: replies appear directly under that tweet, without opening a separate page", async ({
  page,
  evidence,
}) => {
  const older = await postOwnTweet(page, "XC-12 test · the tweet below")
  const tweet = await postOwnTweet(page, "XC-12 test · the tweet replied to")
  const first = uniqueReply("First reply")
  const second = uniqueReply("Second reply")

  await evidence.step("Open the home timeline: two tweets, neither with replies", async () => {
    await openHome(page, tweet, older)
    await expect(repliesOf(page, tweet)).toHaveCount(0)
    await expect(repliesOf(page, older)).toHaveCount(0)
  })

  // From here on, any move to another page (or a reload of this one) would show here.
  const pagesOpened: string[] = []
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) pagesOpened.push(new URL(frame.url()).pathname)
  })
  await evidence.step("Reply to the upper tweet", async () => {
    await replyButton(page, tweet).click()
    expect((await sendReply(page, tweet, first)).status()).toBe(201)
  })
  await evidence.step("The reply shows right under that tweet, above the next one", async () => {
    await expect(repliesOf(page, tweet)).toHaveText([new RegExp(first)])
    await expect(repliesOf(page, older)).toHaveCount(0)
    const card = await cardOf(page, tweet).boundingBox()
    const reply = await repliesOf(page, tweet).first().boundingBox()
    const next = await cardOf(page, older).boundingBox()
    if (!card || !reply || !next) throw new Error("The tweet, its reply or the next tweet is not on screen")
    expect(reply.y).toBeGreaterThanOrEqual(card.y + card.height)
    expect(reply.y + reply.height).toBeLessThanOrEqual(next.y)
  })
  await evidence.step("Reply again: the second reply goes under the first", async () => {
    expect((await sendReply(page, tweet, second)).status()).toBe(201)
    await expect(repliesOf(page, tweet)).toHaveText([new RegExp(first), new RegExp(second)])
    await expect(replyButton(page, tweet)).toHaveAccessibleName("Reply 2")
  })
  await evidence.step("All of that happened on the timeline: no other page was opened", async () => {
    expect(pagesOpened).toEqual([])
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible()
  })
  await evidence.step("After a reload the replies are under the tweet again, without a tap", async () => {
    await page.reload()
    await expect(repliesOf(page, tweet)).toHaveText([new RegExp(first), new RegExp(second)])
    await expect(repliesOf(page, older)).toHaveCount(0)
    await expect(replyButton(page, tweet)).toHaveAccessibleName("Reply 2")
    // A reply is part of its tweet, not a tweet of its own on the timeline.
    await expect(page.getByRole("article").filter({ hasText: first })).toHaveCount(0)
  })
})

test("AC3: I cannot post an empty reply", async ({ page, evidence }) => {
  const tweet = await postOwnTweet(page, "XC-12 test · no empty replies")
  const posts: string[] = []
  page.on("request", (request) => {
    if (isTweetPost(request)) posts.push(request.url())
  })

  await evidence.step("Open the home timeline and tap Reply on the tweet", async () => {
    await openHome(page, tweet)
    await replyButton(page, tweet).click()
    await expect(replyBox(page, tweet)).toBeVisible()
  })
  await evidence.step("With nothing written, Reply cannot be pressed", async () => {
    await expect(replyBox(page, tweet)).toHaveValue("")
    await expect(sendButton(page, tweet)).toBeDisabled()
  })
  await evidence.step("Write only spaces and blank lines: still nothing to post", async () => {
    await replyBox(page, tweet).fill("   \n\n   ")
    await expect(sendButton(page, tweet)).toBeDisabled()
  })
  await evidence.step("Try anyway, with Ctrl+Enter in the box", async () => {
    await replyBox(page, tweet).press("Control+Enter")
    await replyBox(page, tweet).press("Meta+Enter")
  })
  await evidence.step("Nothing was sent, and the tweet still has no replies", async () => {
    expect(posts).toEqual([])
    await expect(repliesOf(page, tweet)).toHaveCount(0)
    await expect(replyButton(page, tweet)).toHaveAccessibleName("Reply 0")
    expect(await repliesOnApi(page, tweet)).toEqual([])
  })
  await evidence.step("Write a letter: now Reply can be pressed", async () => {
    await replyBox(page, tweet).fill("a")
    await expect(sendButton(page, tweet)).toBeEnabled()
    await replyBox(page, tweet).fill("")
    await expect(sendButton(page, tweet)).toBeDisabled()
  })
})
