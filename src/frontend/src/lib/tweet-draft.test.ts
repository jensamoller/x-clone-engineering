import { describe, expect, it } from "vitest"

import {
  canPostTweet,
  IMAGE_MAX_BYTES,
  IMAGE_SIZE_MESSAGE,
  IMAGE_TYPE_MESSAGE,
  imageProblem,
  TWEET_MAX_LENGTH,
  tweetLength,
  tweetTextProblem,
} from "@/lib/tweet-draft"

describe("tweetLength", () => {
  it("does not count the white space around the text", () => {
    expect(tweetLength("  hello\n\n")).toBe(5)
    expect(tweetLength(" \n ")).toBe(0)
  })
})

describe("tweetTextProblem", () => {
  it("accepts a text of exactly the limit", () => {
    expect(tweetTextProblem("a".repeat(TWEET_MAX_LENGTH))).toBeNull()
    expect(tweetTextProblem(`  ${"a".repeat(TWEET_MAX_LENGTH)}  `)).toBeNull()
  })

  it("says how long a too-long text is", () => {
    expect(tweetTextProblem("a".repeat(TWEET_MAX_LENGTH + 1))).toBe(
      "Your tweet is too long: 281 of 280 characters."
    )
  })
})

describe("tweetTextProblem, for a reply", () => {
  it("names the reply in its message", () => {
    expect(tweetTextProblem("a".repeat(TWEET_MAX_LENGTH + 1), "reply")).toBe(
      "Your reply is too long: 281 of 280 characters."
    )
    expect(tweetTextProblem("a".repeat(TWEET_MAX_LENGTH), "reply")).toBeNull()
  })
})

describe("imageProblem", () => {
  it("accepts JPEG, PNG, GIF and WebP up to the size limit", () => {
    for (const type of ["image/jpeg", "image/png", "image/gif", "image/webp"]) {
      expect(imageProblem({ type, size: IMAGE_MAX_BYTES })).toBeNull()
    }
  })

  it("refuses other kinds of file", () => {
    expect(imageProblem({ type: "text/plain", size: 10 })).toBe(IMAGE_TYPE_MESSAGE)
    expect(imageProblem({ type: "image/svg+xml", size: 10 })).toBe(IMAGE_TYPE_MESSAGE)
    expect(imageProblem({ type: "", size: 10 })).toBe(IMAGE_TYPE_MESSAGE)
  })

  it("refuses an image over the size limit", () => {
    expect(imageProblem({ type: "image/png", size: IMAGE_MAX_BYTES + 1 })).toBe(
      IMAGE_SIZE_MESSAGE
    )
  })
})

describe("canPostTweet", () => {
  it("needs words or an image", () => {
    expect(canPostTweet("", false)).toBe(false)
    expect(canPostTweet("  \n ", false)).toBe(false)
    expect(canPostTweet("hello", false)).toBe(true)
    expect(canPostTweet("", true)).toBe(true)
  })

  it("refuses a text that is too long, with or without an image", () => {
    const tooLong = "a".repeat(TWEET_MAX_LENGTH + 1)
    expect(canPostTweet(tooLong, false)).toBe(false)
    expect(canPostTweet(tooLong, true)).toBe(false)
  })
})
