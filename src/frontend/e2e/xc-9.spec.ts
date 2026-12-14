import { randomUUID } from "node:crypto"
import { crc32, deflateSync } from "node:zlib"
import type { BrowserContext, Page, Request } from "@playwright/test"

import { expect, test } from "./fixtures"

// XC-9 — Post a tweet. The API has no way to delete a tweet, so these tests never post as the
// saved user: every tweet would stay on that person's timeline, and their followers', for good.
// Instead the whole file runs as one throwaway account, signed up here through the API. Nobody
// follows it, so its tweets show on no one else's timeline, and the saved sign-in is untouched.
//
// This is an agreed exception to the rule in CLAUDE.md that the end-to-end tests run as the
// saved user: the person accepted it on the XC-9 ticket (2026-12-14), for this spec only.
type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>
let throwawayAccount: StorageState | undefined

test.use({
  storageState: async ({ browser }, provide, testInfo) => {
    if (!throwawayAccount) {
      const context = await browser.newContext({
        storageState: { cookies: [], origins: [] },
        baseURL: testInfo.project.use.baseURL,
      })
      const response = await context.request.post("/api/auth/sign-up/email", {
        data: {
          email: `xc9-${Date.now()}-${randomUUID().slice(0, 8)}@example.com`,
          password: `Pw-${randomUUID()}`,
          name: "XC-9 test account",
        },
      })
      expect(response.status()).toBe(200)
      throwawayAccount = await context.storageState()
      await context.close()
    }
    await provide(throwawayAccount)
  },
})

const MAX_LENGTH = 280
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const TOO_LONG = (length: number) =>
  `Your tweet is too long: ${length.toString()} of ${MAX_LENGTH.toString()} characters.`
const WRONG_TYPE = "That file can't be attached. Choose a JPEG, PNG, GIF or WebP image."
const TOO_LARGE = "That image is too large. The limit is 5 MB."
const REJECTED = "The image was not accepted. Choose a JPEG, PNG, GIF or WebP image of up to 5 MB."

/** A real, single-colour PNG: the API checks an upload's bytes, not its name. */
function png(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8 bits per channel, RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([r, g, b]))])
  const pixels = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

const uniqueText = (label: string) => `XC-9 test · ${label} · ${randomUUID().slice(0, 8)}`

const composer = (page: Page) => page.getByRole("form", { name: "Write a tweet" })
const tweetBox = (page: Page) => composer(page).getByRole("textbox", { name: "Tweet text" })
const postButton = (page: Page) => composer(page).getByRole("button", { name: "Post", exact: true })
const imageInput = (page: Page) => composer(page).locator('input[type="file"]')
const tweets = (page: Page) => page.getByRole("article")

const isCall = (request: Request, path: string) =>
  request.method() === "POST" && new URL(request.url()).pathname === path

/** Every tweet and upload call the page makes from now on. */
function watchPostCalls(page: Page) {
  const calls: string[] = []
  page.on("request", (request) => {
    if (isCall(request, "/api/tweets") || isCall(request, "/api/upload")) {
      calls.push(new URL(request.url()).pathname)
    }
  })
  return calls
}

async function openHome(page: Page) {
  await page.goto("/")
  await expect(composer(page)).toBeVisible()
  // The timeline has answered: the first load is over.
  await expect(page.getByText("Loading tweets…")).toHaveCount(0)
}

/** Presses Post and returns the API's answer to the new tweet. */
async function pressPost(page: Page) {
  const created = page.waitForResponse((r) => isCall(r.request(), "/api/tweets"))
  await postButton(page).click()
  return created
}

test("AC1: type a tweet and post it, with or without one image", async ({ page, evidence }) => {
  const plainText = uniqueText("words only")
  const imageText = uniqueText("with an image")

  await evidence.step("Open the home page", () => openHome(page))

  await evidence.step("Type a tweet", async () => {
    await tweetBox(page).fill(plainText)
  })
  const plain = await evidence.step("Press Post", () => pressPost(page))
  await evidence.step("The tweet is posted, without an image", async () => {
    expect(plain.status()).toBe(201)
    const tweet = (await plain.json()) as { content: string; mediaUrls: string[] }
    expect(tweet.content).toBe(plainText)
    expect(tweet.mediaUrls).toEqual([])
    const card = tweets(page).filter({ hasText: plainText })
    await expect(card).toHaveCount(1)
    await expect(card.getByRole("img")).toHaveCount(0)
    await expect(tweetBox(page)).toHaveValue("")
  })

  await evidence.step("Type another tweet and attach one image", async () => {
    await tweetBox(page).fill(imageText)
    await imageInput(page).setInputFiles({
      name: "blue.png",
      mimeType: "image/png",
      buffer: png(600, 300, [29, 155, 240]),
    })
    await expect(composer(page).getByRole("img", { name: "Image to attach" })).toBeVisible()
  })
  const withImage = await evidence.step("Press Post", () => pressPost(page))
  await evidence.step("The tweet is posted, with its image", async () => {
    expect(withImage.status()).toBe(201)
    const tweet = (await withImage.json()) as { content: string; mediaUrls: string[] }
    expect(tweet.content).toBe(imageText)
    expect(tweet.mediaUrls).toHaveLength(1)
    const image = tweets(page).filter({ hasText: imageText }).getByRole("img")
    await expect(image).toHaveCount(1)
    await expect(image).toBeVisible()
    await expect(composer(page).getByRole("img", { name: "Image to attach" })).toHaveCount(0)
  })
  await evidence.step("After a reload both tweets are still there, the image from the API", async () => {
    await page.reload()
    await expect(tweets(page).filter({ hasText: plainText })).toHaveCount(1)
    const image = tweets(page).filter({ hasText: imageText }).getByRole("img")
    await expect(image).toHaveAttribute("src", /^https?:\/\//)
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
  })
})

test("AC2: my new tweet appears at the top of my timeline straight away", async ({
  page,
  evidence,
}) => {
  const earlier = uniqueText("an earlier tweet")
  const newest = uniqueText("the newest tweet")

  await evidence.step("Open the home page and post a first tweet", async () => {
    await openHome(page)
    await tweetBox(page).fill(earlier)
    expect((await pressPost(page)).status()).toBe(201)
    await expect(tweets(page).first()).toContainText(earlier)
  })

  // Hold the API's answer back, as on a slow connection: "straight away" must not wait for it.
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let answered = false
  await page.route("**/api/tweets", async (route) => {
    await held
    answered = true
    await route.continue()
  })

  await evidence.step("Type a new tweet and press Post, on a slow connection", async () => {
    await tweetBox(page).fill(newest)
    await postButton(page).click()
  })
  await evidence.step("It is at the top of the timeline before the API has answered", async () => {
    await expect(tweets(page).first()).toContainText(newest)
    await expect(tweets(page).nth(1)).toContainText(earlier)
    expect(answered).toBe(false)
  })
  await evidence.step("The API answers: the tweet stays at the top, once", async () => {
    const created = page.waitForResponse((r) => isCall(r.request(), "/api/tweets"))
    release()
    expect((await created).status()).toBe(201)
    await expect(tweets(page).first()).toContainText(newest)
    await expect(tweets(page).filter({ hasText: newest })).toHaveCount(1)
  })
  await evidence.step("After a reload it is still the first tweet", async () => {
    await page.unroute("**/api/tweets")
    await page.reload()
    await expect(tweets(page).first()).toContainText(newest)
    await expect(tweets(page).nth(1)).toContainText(earlier)
  })
})

test("AC3: I cannot post an empty tweet", async ({ page, evidence }) => {
  const calls = watchPostCalls(page)

  await evidence.step("Open the home page", () => openHome(page))
  const before = await tweets(page).count()

  await evidence.step("With nothing typed, Post cannot be pressed", async () => {
    await expect(tweetBox(page)).toHaveValue("")
    await expect(postButton(page)).toBeDisabled()
  })
  await evidence.step("Type only spaces and blank lines: still nothing to post", async () => {
    await tweetBox(page).fill("   \n\n   ")
    await expect(postButton(page)).toBeDisabled()
  })
  await evidence.step("Try anyway, with Ctrl+Enter in the text box", async () => {
    await tweetBox(page).press("Control+Enter")
    await tweetBox(page).press("Meta+Enter")
  })
  await evidence.step("Nothing was sent, and the timeline has no new tweet", async () => {
    expect(calls).toEqual([])
    await expect(tweets(page)).toHaveCount(before)
  })
  await evidence.step("Type a letter: now Post can be pressed", async () => {
    await tweetBox(page).fill("a")
    await expect(postButton(page)).toBeEnabled()
    await tweetBox(page).fill("")
    await expect(postButton(page)).toBeDisabled()
  })
})

test("AC4: too long, or an image that is not allowed, shows a clear message", async ({
  page,
  evidence,
}) => {
  const calls = watchPostCalls(page)
  const alert = composer(page).getByRole("alert")

  await evidence.step("Open the home page", () => openHome(page))
  const before = await tweets(page).count()

  await evidence.step("Type a tweet of exactly 280 characters: allowed", async () => {
    await tweetBox(page).fill("a".repeat(MAX_LENGTH))
    await expect(alert).toHaveCount(0)
    await expect(postButton(page)).toBeEnabled()
  })
  await evidence.step("One character more: a message says it is too long", async () => {
    await tweetBox(page).fill("a".repeat(MAX_LENGTH + 1))
    await expect(alert).toHaveText(TOO_LONG(MAX_LENGTH + 1))
    await expect(postButton(page)).toBeDisabled()
  })
  await evidence.step("Shorten it again: the message goes away", async () => {
    await tweetBox(page).fill("A tweet of a normal length.")
    await expect(alert).toHaveCount(0)
  })

  await evidence.step("Attach a file that is not an image", async () => {
    await imageInput(page).setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("These are notes, not a picture."),
    })
  })
  await evidence.step("A message says which images are allowed, and nothing is attached", async () => {
    await expect(alert).toHaveText(WRONG_TYPE)
    await expect(composer(page).getByRole("img", { name: "Image to attach" })).toHaveCount(0)
  })

  await evidence.step("Attach an image over the 5 MB limit", async () => {
    await imageInput(page).setInputFiles({
      name: "huge.png",
      mimeType: "image/png",
      buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1),
    })
  })
  await evidence.step("A message says the image is too large, and nothing is attached", async () => {
    await expect(alert).toHaveText(TOO_LARGE)
    await expect(composer(page).getByRole("img", { name: "Image to attach" })).toHaveCount(0)
    expect(calls).toEqual([])
  })

  await evidence.step("Attach a file that only claims to be an image, and press Post", async () => {
    await imageInput(page).setInputFiles({
      name: "not-really.png",
      mimeType: "image/png",
      buffer: Buffer.from("This is text in a file named .png."),
    })
    const upload = page.waitForResponse((r) => isCall(r.request(), "/api/upload"))
    await postButton(page).click()
    expect((await upload).status()).toBe(400)
  })
  await evidence.step("The API refuses it: a clear message, the text is kept, no tweet posted", async () => {
    await expect(alert).toHaveText(REJECTED)
    await expect(tweetBox(page)).toHaveValue("A tweet of a normal length.")
    expect(calls).toEqual(["/api/upload"])
    await expect(tweets(page)).toHaveCount(before)
  })
})
