import { mutationOptions, queryOptions, type InfiniteData } from "@tanstack/react-query"

import { IMAGE_REJECTED_MESSAGE } from "@/lib/tweet-draft"
import type { TimelinePage, Tweet } from "@/queries/timeline"

export interface NewTweet {
  content: string
  image: File | null
  /** Set for a reply: the tweet on the timeline it answers. */
  parentTweetId?: string
}

const POST_FAILED_MESSAGE = "Your tweet could not be posted. Try again."
const REPLY_FAILED_MESSAGE = "Your reply could not be posted. Try again."

/** A failed post, with a message that can be shown to the person as it is. */
export class PostTweetError extends Error {}

async function uploadImage(image: File): Promise<string> {
  const body = new FormData()
  body.append("files", image)
  const response = await fetch("/api/upload", { method: "POST", body, credentials: "include" })

  // 400: not a supported image, or over the size limit. 413: far too large to even be read.
  if (response.status === 400 || response.status === 413) {
    throw new PostTweetError(IMAGE_REJECTED_MESSAGE)
  }
  if (!response.ok) throw new PostTweetError(POST_FAILED_MESSAGE)

  const { keys } = (await response.json()) as { keys: string[] }
  if (keys.length === 0) throw new PostTweetError(POST_FAILED_MESSAGE)
  return keys[0]
}

async function postTweet({ content, image, parentTweetId }: NewTweet): Promise<Tweet> {
  const failedMessage = parentTweetId ? REPLY_FAILED_MESSAGE : POST_FAILED_MESSAGE
  try {
    const mediaKeys = image ? [await uploadImage(image)] : []
    const response = await fetch("/api/tweets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: content.trim(), mediaKeys, parentTweetId }),
      credentials: "include",
    })

    if (!response.ok) throw new PostTweetError(failedMessage)

    return (await response.json()) as Tweet
  } catch (error) {
    // Anything else is the network: the same plain message.
    throw error instanceof PostTweetError ? error : new PostTweetError(failedMessage)
  }
}

async function fetchReplies(tweetId: string): Promise<Tweet[]> {
  const response = await fetch(`/api/tweets/${encodeURIComponent(tweetId)}/replies`, {
    credentials: "include",
  })

  if (!response.ok) {
    throw new Error(`Could not load the replies (${response.status.toString()})`)
  }

  const { items } = (await response.json()) as { items: Tweet[] }
  return items
}

/** The replies to one tweet, oldest first. */
export const repliesQueryOptions = (tweetId: string) =>
  queryOptions({
    queryKey: ["tweets", tweetId, "replies"] as const,
    queryFn: () => fetchReplies(tweetId),
  })

export const postTweetMutationOptions = mutationOptions({
  mutationKey: ["tweets", "post"] as const,
  mutationFn: postTweet,
})

/** Saves a like (`on: true`) or removes it, and returns the tweet's new like count. */
async function saveLike({ id, on }: { id: string; on: boolean }): Promise<number> {
  const response = await fetch(`/api/tweets/${encodeURIComponent(id)}/like`, {
    method: on ? "POST" : "DELETE",
    credentials: "include",
  })

  if (!response.ok) throw new Error(`Could not save the like (${response.status.toString()})`)

  const { likeCount } = (await response.json()) as { likeCount: number }
  return likeCount
}

export const likeMutationOptions = mutationOptions({
  mutationKey: ["tweets", "like"] as const,
  mutationFn: saveLike,
})

/** Saves a retweet (`on: true`) or undoes it, and returns the tweet's new retweet count. */
async function saveRetweet({ id, on }: { id: string; on: boolean }): Promise<number> {
  const response = await fetch(`/api/tweets/${encodeURIComponent(id)}/retweet`, {
    method: on ? "POST" : "DELETE",
    credentials: "include",
  })

  if (!response.ok) throw new Error(`Could not save the retweet (${response.status.toString()})`)

  const { retweetCount } = (await response.json()) as { retweetCount: number }
  return retweetCount
}

export const retweetMutationOptions = mutationOptions({
  mutationKey: ["tweets", "retweet"] as const,
  mutationFn: saveRetweet,
})

const PENDING_ID_PREFIX = "pending-"

/** An id for a tweet that is on the timeline while it is still being posted. */
export function pendingTweetId(): string {
  return `${PENDING_ID_PREFIX}${crypto.randomUUID()}`
}

/** True while a tweet is still being posted: the API doesn't know it yet, so it can't be liked or retweeted. */
export function isPendingTweet(tweet: { id: string }): boolean {
  return tweet.id.startsWith(PENDING_ID_PREFIX)
}

// The timeline as React Query caches it. These three keep a new tweet at the top while it is
// being posted: put it there at once, then swap in the API's tweet, or take it away again.
type Timeline = InfiniteData<TimelinePage, unknown>

export function addTweetAtTop(timeline: Timeline, tweet: Tweet): Timeline {
  const [first, ...rest] = timeline.pages
  return { ...timeline, pages: [{ ...first, items: [tweet, ...first.items] }, ...rest] }
}

export function replaceTweet(timeline: Timeline, id: string, tweet: Tweet): Timeline {
  return {
    ...timeline,
    pages: timeline.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => (item.id === id ? tweet : item)),
    })),
  }
}

export function updateTweet(
  timeline: Timeline,
  id: string,
  change: (tweet: Tweet) => Tweet
): Timeline {
  return {
    ...timeline,
    pages: timeline.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => (item.id === id ? change(item) : item)),
    })),
  }
}

export function removeTweet(timeline: Timeline, id: string): Timeline {
  return {
    ...timeline,
    pages: timeline.pages.map((page) => ({
      ...page,
      items: page.items.filter((item) => item.id !== id),
    })),
  }
}
