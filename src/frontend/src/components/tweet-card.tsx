import { HugeiconsIcon } from "@hugeicons/react"
import { FavouriteIcon, RepeatIcon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { formatRelativeTime } from "@/lib/format-relative-time"
import { formatHandle } from "@/lib/user"
import { cn } from "@/lib/utils"
import type { Tweet } from "@/queries/timeline"
import { isPendingTweet } from "@/queries/tweets"

interface TweetCardProps {
  tweet: Tweet
  /** Called when the like button is tapped: like the tweet, or remove the like. */
  onToggleLike?: (tweet: Tweet) => void
  /** Called when the retweet button is tapped: retweet the tweet, or undo the retweet. */
  onToggleRetweet?: (tweet: Tweet) => void
}

export function TweetCard({ tweet, onToggleLike, onToggleRetweet }: TweetCardProps) {
  const { author, content, createdAt, mediaUrls, likedByMe, likeCount } = tweet
  const { retweetedByMe, retweetCount } = tweet

  return (
    <article
      aria-label={`Tweet by ${author.name}`}
      className="flex flex-col gap-2 border-b border-border py-4"
    >
      <header className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-bold text-foreground">{author.name}</span>
        <span className="text-muted-foreground">{formatHandle(author.handle)}</span>
        <span aria-hidden="true" className="text-muted-foreground">
          ·
        </span>
        <time
          dateTime={createdAt}
          title={new Date(createdAt).toLocaleString()}
          className="text-muted-foreground"
        >
          {formatRelativeTime(createdAt)}
        </time>
      </header>
      {content ? (
        <p className="break-words whitespace-pre-wrap text-foreground">{content}</p>
      ) : null}
      {mediaUrls.map((url) => (
        <img
          key={url}
          src={url}
          alt={`Image posted by ${author.name}`}
          loading="lazy"
          className="max-h-[512px] w-full rounded-lg border border-border object-cover"
        />
      ))}
      <footer className="-ml-2 flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={retweetedByMe}
          disabled={isPendingTweet(tweet)}
          className={cn(
            "text-muted-foreground tabular-nums",
            retweetedByMe &&
              "text-green-600 hover:text-green-600 dark:text-green-400 dark:hover:text-green-400"
          )}
          onClick={() => onToggleRetweet?.(tweet)}
        >
          <HugeiconsIcon
            icon={RepeatIcon}
            aria-hidden="true"
            strokeWidth={retweetedByMe ? 2.5 : 1.5}
          />
          <span className="sr-only">Retweet</span> {retweetCount}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={likedByMe}
          disabled={isPendingTweet(tweet)}
          className={cn(
            "text-muted-foreground tabular-nums",
            likedByMe && "text-pink-600 hover:text-pink-600 dark:text-pink-400 dark:hover:text-pink-400"
          )}
          onClick={() => onToggleLike?.(tweet)}
        >
          <HugeiconsIcon
            icon={FavouriteIcon}
            aria-hidden="true"
            className={cn(likedByMe && "fill-current")}
          />
          <span className="sr-only">Like</span> {likeCount}
        </Button>
      </footer>
    </article>
  )
}
