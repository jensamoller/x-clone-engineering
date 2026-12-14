import type { Page } from "@playwright/test"

import { expect, test } from "./fixtures"

// XC-7 — Keep the app behind sign-in. Every test runs signed out, in a browser with no saved
// sign-in, so the saved session is never touched. Nothing is created on the shared API.
test.use({ storageState: { cookies: [], origins: [] } })

const SIGN_IN_HEADING = "Sign in to X Clone"
const SIGN_UP_HEADING = "Create your account"

// Pages that are not the sign-in or sign-up screen: the home timeline, the same page with a
// query string, and addresses the app has no page for (one level deep and nested).
const OTHER_PAGES = ["/", "/?from=bookmark", "/settings", "/profile/someone/likes"]

/** Collects every timeline call the page makes, with the status the API answered. */
function watchTimelineCalls(page: Page) {
  const statuses: number[] = []
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/api/timeline") statuses.push(response.status())
  })
  return statuses
}

/** Nothing of the signed-in app is on screen: no header, no sign-out, no timeline. */
async function expectNoAppOnScreen(page: Page) {
  await expect(page.getByRole("button", { name: /^Sign out/ })).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toHaveCount(0)
  await expect(page.getByRole("article")).toHaveCount(0)
}

test("AC1: signed out, I can only see the sign-in and sign-up screens", async ({
  page,
  evidence,
}) => {
  const timelineCalls = watchTimelineCalls(page)

  await evidence.step("Signed out, open the sign-in screen", async () => {
    await page.goto("/sign-in")
    const session = await page.request.get("/api/auth/get-session")
    expect(await session.json()).toBeNull()
  })
  await evidence.step("The sign-in screen shows, and nothing of the app", async () => {
    await expect(page).toHaveURL(/\/sign-in$/)
    await expect(page.getByRole("heading", { name: SIGN_IN_HEADING })).toBeVisible()
    await expectNoAppOnScreen(page)
  })

  await evidence.step("Follow the link to the sign-up screen", async () => {
    await page.getByRole("link", { name: "Sign up" }).click()
  })
  await evidence.step("The sign-up screen shows, and nothing of the app", async () => {
    await expect(page).toHaveURL(/\/sign-up$/)
    await expect(page.getByRole("heading", { name: SIGN_UP_HEADING })).toBeVisible()
    await expectNoAppOnScreen(page)
  })

  await evidence.step("Every link on these two screens leads to the other one", async () => {
    const signUpLinks = await page.getByRole("link").evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href).pathname)
    )
    expect(signUpLinks).toEqual(["/sign-in"])
    await page.getByRole("link", { name: "Sign in" }).click()
    await expect(page.getByRole("heading", { name: SIGN_IN_HEADING })).toBeVisible()
    const signInLinks = await page.getByRole("link").evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href).pathname)
    )
    expect(signInLinks).toEqual(["/sign-up"])
  })

  await evidence.step("The app's data stays private too: the timeline refuses us", async () => {
    expect(timelineCalls).toEqual([])
    const timeline = await page.request.get("/api/timeline")
    expect(timeline.status()).toBe(401)
  })
})

test("AC2: any other page, opened signed out, sends me to the sign-in screen", async ({
  page,
  evidence,
}) => {
  const timelineCalls = watchTimelineCalls(page)

  for (const path of OTHER_PAGES) {
    await evidence.step(`Signed out, open ${path}`, async () => {
      await page.goto(path)
    })
    await evidence.step("We are sent to the sign-in screen, and see nothing of the app", async () => {
      await expect(page).toHaveURL(/\/sign-in$/)
      await expect(page.getByRole("heading", { name: SIGN_IN_HEADING })).toBeVisible()
      await expectNoAppOnScreen(page)
    })
  }

  await evidence.step("Go back in the browser: still the sign-in screen", async () => {
    await page.goBack()
    await expect(page.getByRole("heading", { name: SIGN_IN_HEADING })).toBeVisible()
    await expect(page).toHaveURL(/\/sign-in$/)
    await expectNoAppOnScreen(page)
  })

  await evidence.step("No tweets were ever loaded along the way", async () => {
    expect(timelineCalls.filter((status) => status === 200)).toEqual([])
  })
})
