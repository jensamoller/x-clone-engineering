import { infiniteQueryOptions } from "@tanstack/react-query"

export interface Tweet {
  id: string
  authorId: string
  author: { name: string; handle: string }
  content: string
  /** Fully-resolved, publicly fetchable media URLs. */
  mediaUrls: string[]
  /** ISO 8601 timestamp. */
  createdAt: string
  likeCount: number
  retweetCount: number
  replyCount: number
  likedByMe: boolean
  retweetedByMe: boolean
}

export interface TimelinePage {
  items: Tweet[]
  /** Pass as `cursor` to fetch the next page; null once the timeline is exhausted. */
  nextCursor: string | null
}

async function fetchTimelinePage(cursor: string | null): Promise<TimelinePage> {
  const query = cursor ? `?${new URLSearchParams({ cursor }).toString()}` : ""
  const response = await fetch(`/api/timeline${query}`, { credentials: "include" })

  if (!response.ok) {
    throw new Error(`Could not load the timeline (${response.status.toString()})`)
  }

  return (await response.json()) as TimelinePage
}

export const timelineQueryOptions = infiniteQueryOptions({
  queryKey: ["timeline"] as const,
  queryFn: ({ pageParam }) => fetchTimelinePage(pageParam),
  initialPageParam: null as string | null,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
})
