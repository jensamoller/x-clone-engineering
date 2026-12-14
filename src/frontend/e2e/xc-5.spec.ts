import { randomUUID } from "node:crypto"
import type { Page } from "@playwright/test"

import { expect, test } from "./fixtures"

// XC-5 — Sign up. Every test starts signed out: sign-up is only reachable that way, and the
// saved sign-in (and its server session) is never touched.
test.use({ storageState: { cookies: [], origins: [] } })

const SIGN_UP_API = "/api/auth/sign-up/email"

// Each run signs up brand-new throwaway accounts on the shared API.
const newEmail = () => `xc5-${Date.now()}-${randomUUID().slice(0, 8)}@example.com`
const newPassword = () => `Pw-${randomUUID()}`

async function fillSignUp(page: Page, email: string, password: string, confirm = password) {
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByLabel("Confirm password").fill(confirm)
}

/** The signed-in user as the API sees this browser, or null when signed out. */
async function sessionUser(page: Page): Promise<{ email: string } | null> {
  const response = await page.request.get("/api/auth/get-session")
  expect(response.ok()).toBe(true)
  const session = (await response.json()) as { user: { email: string } } | null
  return session?.user ?? null
}

test("AC1: create an account with an email and a password", async ({ page, evidence }) => {
  const email = newEmail()

  await evidence.step("Open the sign-up page", async () => {
    await page.goto("/sign-up")
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible()
  })
  await evidence.step("Enter an email and a password", async () => {
    await fillSignUp(page, email, newPassword())
  })
  const response = await evidence.step("Press Sign up", async () => {
    const signUpResponse = page.waitForResponse(
      (r) => r.url().includes(SIGN_UP_API) && r.request().method() === "POST"
    )
    await page.getByRole("button", { name: "Sign up" }).click()
    return signUpResponse
  })
  await evidence.step("The account now exists, under the email we entered", async () => {
    expect(response.status()).toBe(200)
    const created = (await response.json()) as { user: { email: string } }
    expect(created.user.email).toBe(email)
  })
})

test("AC2: after signing up, signed in and taken into the app", async ({ page, evidence }) => {
  const email = newEmail()

  await evidence.step("Open the sign-up page, signed out", async () => {
    await page.goto("/sign-up")
    expect(await sessionUser(page)).toBeNull()
  })
  await evidence.step("Sign up with an email and a password", async () => {
    await fillSignUp(page, email, newPassword())
    await page.getByRole("button", { name: "Sign up" }).click()
  })
  await evidence.step("We land in the app, on the home page", async () => {
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole("button", { name: /^Sign out/ })).toBeVisible()
  })
  await evidence.step("We are signed in as the new account, and still are after a reload", async () => {
    expect((await sessionUser(page))?.email).toBe(email)
    await page.reload()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole("button", { name: /^Sign out/ })).toBeVisible()
  })
})

test("AC3: used email or invalid details show a clear message, no account created", async ({
  page,
  request,
  evidence,
}) => {
  // An account that already exists, made outside this browser so the page stays signed out.
  const usedEmail = newEmail()
  const existing = await request.post(SIGN_UP_API, {
    data: { email: usedEmail, password: newPassword(), name: "XC-5 existing" },
  })
  expect(existing.status()).toBe(200)

  const signUpCalls: string[] = []
  page.on("request", (r) => {
    if (r.url().includes(SIGN_UP_API)) signUpCalls.push(r.url())
  })

  await evidence.step("Open the sign-up page", async () => {
    await page.goto("/sign-up")
  })

  await evidence.step("Sign up with an invalid email, a too-short password and a mismatch", async () => {
    await fillSignUp(page, "not-an-email", "short", "different")
    await page.getByRole("button", { name: "Sign up" }).click()
  })
  await evidence.step("Each problem gets a clear message, and nothing is sent", async () => {
    // Exact matches: the evidence caption is on the page too, and must never satisfy a check.
    await expect(page.getByText("Enter a valid email", { exact: true })).toBeVisible()
    await expect(
      page.getByText("Password must be at least 8 characters", { exact: true })
    ).toBeVisible()
    await expect(page.getByText("Passwords do not match", { exact: true })).toBeVisible()
    await expect(page).toHaveURL(/\/sign-up$/)
    expect(signUpCalls).toHaveLength(0)
    expect(await sessionUser(page)).toBeNull()
  })

  await evidence.step("Sign up with nothing filled in", async () => {
    await fillSignUp(page, "", "")
    await page.getByRole("button", { name: "Sign up" }).click()
  })
  await evidence.step("The form asks for an email, and nothing is sent", async () => {
    await expect(page.getByText("Email is required", { exact: true })).toBeVisible()
    await expect(page).toHaveURL(/\/sign-up$/)
    expect(signUpCalls).toHaveLength(0)
  })

  const response = await evidence.step("Sign up with an email that is already used", async () => {
    await fillSignUp(page, usedEmail, newPassword())
    const signUpResponse = page.waitForResponse(
      (r) => r.url().includes(SIGN_UP_API) && r.request().method() === "POST"
    )
    await page.getByRole("button", { name: "Sign up" }).click()
    return signUpResponse
  })
  await evidence.step("A clear message says the email is taken, and no account is created", async () => {
    await expect(page.getByRole("alert")).toHaveText(
      "An account with this email already exists. Try signing in instead."
    )
    expect(response.ok()).toBe(false)
    await expect(page).toHaveURL(/\/sign-up$/)
    expect(await sessionUser(page)).toBeNull()
  })
})
