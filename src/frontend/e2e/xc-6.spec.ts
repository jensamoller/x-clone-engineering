import { randomUUID } from "node:crypto"
import type { APIRequestContext, Page } from "@playwright/test"

import { expect, test } from "./fixtures"

// XC-6 — Sign in. Every test starts signed out, and signs in as a throwaway account it has
// just made through the API: the saved sign-in (and its server session) is never touched, and
// no real password is ever handled.
test.use({ storageState: { cookies: [], origins: [] } })

const SIGN_UP_API = "/api/auth/sign-up/email"
const SIGN_IN_API = "/api/auth/sign-in/email"
const WRONG_DETAILS = "Incorrect email or password."

type Account = { email: string; password: string }

const newEmail = () => `xc6-${Date.now()}-${randomUUID().slice(0, 8)}@example.com`
const newPassword = () => `Pw-${randomUUID()}`

/**
 * A returning user: an account that already exists on the shared API. It is made outside the
 * browser, so the page itself stays signed out.
 */
async function existingAccount(request: APIRequestContext): Promise<Account> {
  const account = { email: newEmail(), password: newPassword() }
  const response = await request.post(SIGN_UP_API, {
    data: { ...account, name: "XC-6 returning user" },
  })
  expect(response.status()).toBe(200)
  return account
}

async function fillSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(password)
}

/** Presses Sign in and returns the API's answer to the sign-in call. */
async function pressSignIn(page: Page) {
  const signInResponse = page.waitForResponse(
    (r) => r.url().includes(SIGN_IN_API) && r.request().method() === "POST"
  )
  await page.getByRole("button", { name: "Sign in" }).click()
  return signInResponse
}

/** The signed-in user as the API sees this browser, or null when signed out. */
async function sessionUser(page: Page): Promise<{ email: string } | null> {
  const response = await page.request.get("/api/auth/get-session")
  expect(response.ok()).toBe(true)
  const session = (await response.json()) as { user: { email: string } } | null
  return session?.user ?? null
}

test("AC1: sign in with my email and password", async ({ page, request, evidence }) => {
  const account = await existingAccount(request)

  await evidence.step("Open the sign-in page, signed out", async () => {
    await page.goto("/sign-in")
    await expect(page.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
    expect(await sessionUser(page)).toBeNull()
  })
  await evidence.step("Enter the account's email and password", async () => {
    await fillSignIn(page, account.email, account.password)
  })
  const response = await evidence.step("Press Sign in", () => pressSignIn(page))
  await evidence.step("The sign-in is accepted, and we are signed in as that account", async () => {
    expect(response.status()).toBe(200)
    await expect(page.getByRole("button", { name: /^Sign out/ })).toBeVisible()
    expect((await sessionUser(page))?.email).toBe(account.email)
  })
})

test("AC2: after signing in, taken to the home timeline", async ({ page, request, evidence }) => {
  const account = await existingAccount(request)

  await evidence.step("Open the sign-in page", async () => {
    await page.goto("/sign-in")
  })
  const timeline = await evidence.step("Sign in with the email and password", async () => {
    await fillSignIn(page, account.email, account.password)
    const timelineResponse = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/timeline"
    )
    await pressSignIn(page)
    return timelineResponse
  })
  await evidence.step("We land on the home page, and the timeline loads", async () => {
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible()
    expect(timeline.status()).toBe(200)
    await expect(page.getByRole("button", { name: /^Sign out/ })).toBeVisible()
  })
  await evidence.step("After a reload we are still on the home timeline", async () => {
    await page.reload()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible()
    expect((await sessionUser(page))?.email).toBe(account.email)
  })
})

test("AC3: wrong email or password shows a clear message, and I stay signed out", async ({
  page,
  request,
  evidence,
}) => {
  const account = await existingAccount(request)

  await evidence.step("Open the sign-in page", async () => {
    await page.goto("/sign-in")
  })

  const wrongPassword = await evidence.step("Sign in with the right email, wrong password", async () => {
    await fillSignIn(page, account.email, `${account.password}-wrong`)
    return pressSignIn(page)
  })
  await evidence.step("A clear message appears, and we are still signed out", async () => {
    await expect(page.getByRole("alert")).toHaveText(WRONG_DETAILS)
    expect(wrongPassword.status()).toBe(401)
    await expect(page).toHaveURL(/\/sign-in$/)
    expect(await sessionUser(page)).toBeNull()
  })

  const wrongEmail = await evidence.step("Sign in with an email that has no account", async () => {
    await fillSignIn(page, newEmail(), account.password)
    return pressSignIn(page)
  })
  await evidence.step("The same clear message appears, and we are still signed out", async () => {
    await expect(page.getByRole("alert")).toHaveText(WRONG_DETAILS)
    expect(wrongEmail.status()).toBe(401)
    await expect(page).toHaveURL(/\/sign-in$/)
    expect(await sessionUser(page)).toBeNull()
  })

  await evidence.step("Try to open the home page anyway", async () => {
    await page.goto("/")
  })
  await evidence.step("We are sent back to the sign-in page: still signed out", async () => {
    await expect(page).toHaveURL(/\/sign-in$/)
    await expect(page.getByRole("heading", { name: "Sign in to X Clone" })).toBeVisible()
  })
})
