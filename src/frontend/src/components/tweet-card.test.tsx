import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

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

  it("shows the like count on a button that says whether I liked the tweet", () => {
    const { rerender } = render(<TweetCard tweet={{ ...tweet, likeCount: 3 }} />)

    const button = screen.getByRole("button", { name: "Like 3" })
    expect(button).toHaveAttribute("aria-pressed", "false")

    rerender(<TweetCard tweet={{ ...tweet, likeCount: 4, likedByMe: true }} />)
    expect(screen.getByRole("button", { name: "Like 4" })).toHaveAttribute("aria-pressed", "true")
  })

  it("hands the tweet to onToggleLike when the like button is tapped", () => {
    const onToggleLike = vi.fn()
    render(<TweetCard tweet={tweet} onToggleLike={onToggleLike} />)

    fireEvent.click(screen.getByRole("button", { name: "Like 0" }))

    expect(onToggleLike).toHaveBeenCalledExactlyOnceWith(tweet)
  })

  it("cannot be liked or retweeted while it is still being posted", () => {
    render(<TweetCard tweet={{ ...tweet, id: "pending-1" }} />)

    expect(screen.getByRole("button", { name: "Like 0" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Retweet 0" })).toBeDisabled()
  })

  it("shows the retweet count on a button that says whether I retweeted the tweet", () => {
    const { rerender } = render(<TweetCard tweet={{ ...tweet, retweetCount: 2 }} />)

    const button = screen.getByRole("button", { name: "Retweet 2" })
    expect(button).toHaveAttribute("aria-pressed", "false")

    rerender(<TweetCard tweet={{ ...tweet, retweetCount: 3, retweetedByMe: true }} />)
    expect(screen.getByRole("button", { name: "Retweet 3" })).toHaveAttribute(
      "aria-pressed",
      "true"
    )
  })

  it("hands the tweet to onToggleRetweet when the retweet button is tapped", () => {
    const onToggleLike = vi.fn()
    const onToggleRetweet = vi.fn()
    render(
      <TweetCard tweet={tweet} onToggleLike={onToggleLike} onToggleRetweet={onToggleRetweet} />
    )

    fireEvent.click(screen.getByRole("button", { name: "Retweet 0" }))

    expect(onToggleRetweet).toHaveBeenCalledExactlyOnceWith(tweet)
    expect(onToggleLike).not.toHaveBeenCalled()
  })

  it("shows the reply count on a button that says whether the reply box is open", () => {
    const onToggleReply = vi.fn()
    const { rerender } = render(
      <TweetCard tweet={{ ...tweet, replyCount: 2 }} onToggleReply={onToggleReply} />
    )

    const button = screen.getByRole("button", { name: "Reply 2" })
    expect(button).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(button)
    expect(onToggleReply).toHaveBeenCalledOnce()

    rerender(<TweetCard tweet={{ ...tweet, replyCount: 2 }} replyOpen />)
    expect(screen.getByRole("button", { name: "Reply 2" })).toHaveAttribute(
      "aria-expanded",
      "true"
    )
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
