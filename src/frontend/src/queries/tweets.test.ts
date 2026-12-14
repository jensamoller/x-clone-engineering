import { describe, expect, it } from "vitest"

import type { TimelinePage, Tweet } from "@/queries/timeline"
import {
  addTweetAtTop,
  isPendingTweet,
  pendingTweetId,
  removeTweet,
  replaceTweet,
  updateTweet,
} from "@/queries/tweets"

const tweet = (id: string): Tweet => ({
  id,
  authorId: "user-1",
  author: { name: "Ada Lovelace", handle: "ada" },
  content: `Tweet ${id}`,
  mediaUrls: [],
  createdAt: "2026-12-14T12:00:00.000Z",
  likeCount: 0,
  retweetCount: 0,
  replyCount: 0,
  likedByMe: false,
  retweetedByMe: false,
})

const timeline = () => ({
  pages: [
    { items: [tweet("a"), tweet("b")], nextCursor: "cursor-1" },
    { items: [tweet("c")], nextCursor: null },
  ],
  pageParams: [null, "cursor-1"],
})

const ids = (data: { pages: TimelinePage[] }) =>
  data.pages.map((page) => page.items.map((item) => item.id))

describe("addTweetAtTop", () => {
  it("puts the tweet first on the first page, and leaves the paging alone", () => {
    const before = timeline()
    const after = addTweetAtTop(before, tweet("new"))

    expect(ids(after)).toEqual([["new", "a", "b"], ["c"]])
    expect(after.pages[0].nextCursor).toBe("cursor-1")
    expect(after.pageParams).toEqual([null, "cursor-1"])
    expect(ids(before)).toEqual([["a", "b"], ["c"]])
  })

  it("works on a timeline with no tweets yet", () => {
    const empty = { pages: [{ items: [], nextCursor: null }], pageParams: [null] }

    expect(ids(addTweetAtTop(empty, tweet("new")))).toEqual([["new"]])
  })
})

describe("replaceTweet", () => {
  it("swaps one tweet for another, in the same place", () => {
    const after = replaceTweet(timeline(), "a", tweet("real"))

    expect(ids(after)).toEqual([["real", "b"], ["c"]])
  })
})

describe("updateTweet", () => {
  it("changes one tweet and leaves the others as they are", () => {
    const before = timeline()
    const after = updateTweet(before, "c", (item) => ({
      ...item,
      likedByMe: true,
      likeCount: item.likeCount + 1,
    }))

    expect(after.pages[1].items[0]).toMatchObject({ id: "c", likedByMe: true, likeCount: 1 })
    expect(after.pages[0].items).toEqual(before.pages[0].items)
    expect(before.pages[1].items[0]).toMatchObject({ likedByMe: false, likeCount: 0 })
  })
})

describe("isPendingTweet", () => {
  it("is true only for a tweet that is still being posted", () => {
    expect(isPendingTweet({ id: pendingTweetId() })).toBe(true)
    expect(isPendingTweet({ id: "11111111-1111-4111-8111-111111111111" })).toBe(false)
  })
})

describe("removeTweet", () => {
  it("takes the tweet away, on whichever page it is", () => {
    expect(ids(removeTweet(timeline(), "a"))).toEqual([["b"], ["c"]])
    expect(ids(removeTweet(timeline(), "c"))).toEqual([["a", "b"], []])
  })
})
