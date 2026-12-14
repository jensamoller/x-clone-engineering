import { useEffect, useRef, useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { useInfiniteQuery } from "@tanstack/react-query"

import { TweetCard } from "@/components/tweet-card"
import { TweetComposer } from "@/components/tweet-composer"
import { TweetReplies } from "@/components/tweet-replies"
import { Button } from "@/components/ui/button"
import { useTweetToggle } from "@/hooks/use-tweet-toggle"
import { timelineQueryOptions, type Tweet } from "@/queries/timeline"
import { likeMutationOptions, retweetMutationOptions } from "@/queries/tweets"

export const Route = createFileRoute("/_app/")({
  component: Home,
})

function Home() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-bold">Home</h1>
      <TweetComposer />
      <Timeline />
    </div>
  )
}

function Timeline() {
  const {
    data,
    isPending,
    isError,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery(timelineQueryOptions)

  const toggleLike = useTweetToggle({
    flag: "likedByMe",
    count: "likeCount",
    mutation: likeMutationOptions,
    failedMessage: "Your like could not be saved. Try again.",
  })
  const toggleRetweet = useTweetToggle({
    flag: "retweetedByMe",
    count: "retweetCount",
    mutation: retweetMutationOptions,
    failedMessage: "Your retweet could not be saved. Try again.",
  })

  // Infinite scroll: a sentinel below the last tweet asks for the next page as it nears the
  // viewport. The observer is rebuilt after every page, so a page too short to push the
  // sentinel out of view immediately asks for the one after it.
  const sentinelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage()
      },
      { rootMargin: "400px" }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage])

  if (isPending) {
    return (
      <p role="status" className="py-8 text-center text-sm text-muted-foreground">
        Loading tweets…
      </p>
    )
  }

  if (isError && !data) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-8 text-sm">
        <p className="text-destructive">The timeline could not be loaded.</p>
        <Button type="button" variant="outline" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  const tweets = data.pages.flatMap((page) => page.items)

  if (tweets.length === 0) {
    return (
      <p className="py-8 text-center text-muted-foreground">
        No tweets yet. When someone posts, it will show up here.
      </p>
    )
  }

  return (
    <div className="flex flex-col">
      {tweets.map((tweet) => (
        <TimelineTweet
          key={tweet.id}
          tweet={tweet}
          onToggleLike={toggleLike}
          onToggleRetweet={toggleRetweet}
        />
      ))}
      <div ref={sentinelRef} className="py-6 text-center text-sm text-muted-foreground">
        {isFetchingNextPage ? <p role="status">Loading more tweets…</p> : null}
        {isFetchNextPageError ? (
          <div role="alert" className="flex flex-col items-center gap-3">
            <p className="text-destructive">More tweets could not be loaded.</p>
            <Button type="button" variant="outline" onClick={() => void fetchNextPage()}>
              Try again
            </Button>
          </div>
        ) : null}
        {!hasNextPage ? <p>You have reached the end of the timeline.</p> : null}
      </div>
    </div>
  )
}

interface TimelineTweetProps {
  tweet: Tweet
  onToggleLike: (tweet: Tweet) => void
  onToggleRetweet: (tweet: Tweet) => void
}

/** One tweet on the timeline, with its replies and its reply box directly under it. */
function TimelineTweet({ tweet, onToggleLike, onToggleRetweet }: TimelineTweetProps) {
  const [replyOpen, setReplyOpen] = useState(false)

  return (
    <div data-tweet-id={tweet.id} className="flex flex-col border-b border-border pb-2">
      <TweetCard
        tweet={tweet}
        onToggleLike={onToggleLike}
        onToggleRetweet={onToggleRetweet}
        onToggleReply={() => setReplyOpen((open) => !open)}
        replyOpen={replyOpen}
      />
      <TweetReplies tweet={tweet} formOpen={replyOpen} />
    </div>
  )
}
