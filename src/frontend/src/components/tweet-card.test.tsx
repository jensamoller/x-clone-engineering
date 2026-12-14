import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { TweetCard } from "@/components/tweet-card"
import type { Tweet } from "@/queries/timeline"

const tweet: Tweet = {
  id: "11111111-1111-4111-8111-111111111111",
  authorId: "user-1",
  author: { name: "Ada Lovelace", handle: "ada" },
  content: "Hello, timeline.",
  mediaUrls: [],
  createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  likeCount: 0,
  retweetCount: 0,
  replyCount: 0,
  likedByMe: false,
  retweetedByMe: false,
}

describe("TweetCard", () => {
  it("shows the author's name and handle, when it was posted, and the text", () => {
    render(<TweetCard tweet={tweet} />)

    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument()
    expect(screen.getByText("@ada")).toBeInTheDocument()
    expect(screen.getByText("Hello, timeline.")).toBeInTheDocument()

    const time = screen.getByText("5m")
    expect(time.tagName).toBe("TIME")
    expect(time).toHaveAttribute("datetime", tweet.createdAt)
  })

  it("shows no image when the tweet has none", () => {
    render(<TweetCard tweet={tweet} />)

    expect(screen.queryByRole("img")).not.toBeInTheDocument()
  })

  it("shows the image when the tweet has one", () => {
    const url = "https://example.com/picture.png"
    render(<TweetCard tweet={{ ...tweet, mediaUrls: [url] }} />)

    expect(screen.getByRole("img")).toHaveAttribute("src", url)
  })
})
