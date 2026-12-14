import { formatRelativeTime } from "@/lib/format-relative-time"
import { formatHandle } from "@/lib/user"
import type { Tweet } from "@/queries/timeline"

export function TweetCard({ tweet }: { tweet: Tweet }) {
  const { author, content, createdAt, mediaUrls } = tweet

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
    </article>
  )
}
