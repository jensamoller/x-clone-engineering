import { randomUUID } from "node:crypto"
import type { Browser, BrowserContext, Page, TestInfo } from "@playwright/test"

import { expect } from "./fixtures"

// A throwaway account for specs that have to leave something behind on the shared API (a like,
// a retweet, a reply): one account per spec file and run, signed up here through the API.
// Nobody follows it, so what it does shows on no one else's timeline, and the saved sign-in
// and its session are never touched.
//
// This is an agreed exception to the rule in CLAUDE.md that the end-to-end tests run as the
// saved user. The person accepted it for XC-10, XC-11 and XC-12 (recorded on those tickets,
// 2026-12-14), as for XC-9 before: the API cannot delete a tweet or a reply, and likes and
// retweets as the saved user would show under that person's name.

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>

export type Tweet = {
  id: string
  content: string
  likeCount: number
  retweetCount: number
  replyCount: number
  likedByMe: boolean
  retweetedByMe: boolean
}

/**
 * Use as `test.use({ storageState: throwawayAccount("xc10") })`: every test in the file then
 * runs signed in as the same new account.
 */
export function throwawayAccount(label: string) {
  let saved: StorageState | undefined
  return async (
    { browser }: { browser: Browser },
    provide: (state: StorageState) => Promise<void>,
    testInfo: TestInfo
  ) => {
    if (!saved) {
      const context = await browser.newContext({
        storageState: { cookies: [], origins: [] },
        baseURL: testInfo.project.use.baseURL,
      })
      const response = await context.request.post("/api/auth/sign-up/email", {
        data: {
          email: `${label}-${Date.now()}-${randomUUID().slice(0, 8)}@example.com`,
          password: `Pw-${randomUUID()}`,
          name: `${label.toUpperCase()} test account`,
        },
      })
      expect(response.status()).toBe(200)
      saved = await context.storageState()
      await context.close()
    }
    await provide(saved)
  }
}

/** Posts a tweet as the signed-in account, through the API, so a test has one of its own. */
export async function postOwnTweet(page: Page, label: string): Promise<Tweet> {
  const response = await page.request.post("/api/tweets", {
    data: { content: `${label} · ${randomUUID().slice(0, 8)}` },
  })
  expect(response.status()).toBe(201)
  return (await response.json()) as Tweet
}

/** The tweet as the API has it now, read from the account's own timeline. */
export async function tweetOnApi(page: Page, id: string): Promise<Tweet> {
  const response = await page.request.get("/api/timeline")
  expect(response.status()).toBe(200)
  const { items } = (await response.json()) as { items: Tweet[] }
  const tweet = items.find((item) => item.id === id)
  if (!tweet) throw new Error(`Tweet ${id} is not on the first page of the timeline`)
  return tweet
}
