import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { formatRelativeTime } from "@/lib/format-relative-time"
import { sessionQueryOptions } from "@/lib/session"
import { canPostTweet, TWEET_MAX_LENGTH, tweetLength, tweetTextProblem } from "@/lib/tweet-draft"
import { formatHandle, getDisplayName } from "@/lib/user"
import { timelineQueryOptions, type Tweet } from "@/queries/timeline"
import {
  isPendingTweet,
  pendingTweetId,
  postTweetMutationOptions,
  repliesQueryOptions,
  updateTweet,
} from "@/queries/tweets"

interface TweetRepliesProps {
  /** The tweet on the timeline these replies belong to. */
  tweet: Tweet
  /** Whether the box to write a reply in is open. */
  formOpen: boolean
}

/**
 * What sits directly under a tweet on the timeline: its replies, oldest first, and the box to
 * write a new one. The replies load by themselves when the tweet has any, so reading a
 * conversation never needs a tap or another page.
 */
export function TweetReplies({ tweet, formOpen }: TweetRepliesProps) {
  const queryClient = useQueryClient()
  const { data: session } = useQuery(sessionQueryOptions)
  const replies = repliesQueryOptions(tweet.id)
  const { data, isError } = useQuery({
    ...replies,
    enabled: tweet.replyCount > 0 && !isPendingTweet(tweet),
  })

  const [text, setText] = useState("")
  const [problem, setProblem] = useState<string | null>(null)

  const countReplies = (change: number) => {
    queryClient.setQueryData(timelineQueryOptions.queryKey, (timeline) =>
      timeline
        ? updateTweet(timeline, tweet.id, (item) => ({
            ...item,
            replyCount: Math.max(0, item.replyCount + change),
          }))
        : timeline
    )
  }

  const { mutate, isPending } = useMutation({
    ...postTweetMutationOptions,
    // Like a new tweet, a reply shows at once, before the API has answered.
    onMutate: async (draft) => {
      await queryClient.cancelQueries({ queryKey: replies.queryKey })
      if (!session) return { draft }

      const pending: Tweet = {
        id: pendingTweetId(),
        authorId: session.user.id,
        author: { name: getDisplayName(session.user), handle: session.user.handle },
        content: draft.content.trim(),
        mediaUrls: [],
        createdAt: new Date().toISOString(),
        likeCount: 0,
        retweetCount: 0,
        replyCount: 0,
        likedByMe: false,
        retweetedByMe: false,
      }
      queryClient.setQueryData(replies.queryKey, (items) => [...(items ?? []), pending])
      countReplies(1)
      return { draft, pending }
    },
    onSuccess: (reply, _draft, context) => {
      const { pending } = context
      if (!pending) return
      queryClient.setQueryData(replies.queryKey, (items) =>
        items?.map((item) => (item.id === pending.id ? reply : item))
      )
    },
    // Not posted: take the reply away again, and give the text back with the reason.
    onError: (error, _draft, context) => {
      if (context?.pending) {
        const { pending } = context
        queryClient.setQueryData(replies.queryKey, (items) =>
          items?.filter((item) => item.id !== pending.id)
        )
        countReplies(-1)
      }
      if (context) setText((current) => current || context.draft.content)
      setProblem(error.message)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: replies.queryKey })
    },
  })

  const tooLong = tweetTextProblem(text, "reply")
  const message = tooLong ?? problem
  const canPost = canPostTweet(text, false) && !isPending

  const post = () => {
    if (!canPost) return
    mutate({ content: text, image: null, parentTweetId: tweet.id })
    setText("")
    setProblem(null)
  }

  const items = data ?? []
  if (items.length === 0 && !formOpen && !isError) return null

  return (
    <div className="ml-4 flex flex-col gap-3 border-l-2 border-border pb-2 pl-4">
      {isError && items.length === 0 ? (
        <p role="alert" className="text-sm text-destructive">
          The replies could not be loaded.
        </p>
      ) : null}

      {items.length > 0 ? (
        <ul aria-label="Replies" className="flex flex-col gap-3">
          {items.map((reply) => (
            <li key={reply.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-bold text-foreground">{reply.author.name}</span>
                <span className="text-muted-foreground">{formatHandle(reply.author.handle)}</span>
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
                <time
                  dateTime={reply.createdAt}
                  title={new Date(reply.createdAt).toLocaleString()}
                  className="text-muted-foreground"
                >
                  {formatRelativeTime(reply.createdAt)}
                </time>
              </div>
              <p className="break-words whitespace-pre-wrap text-foreground">{reply.content}</p>
            </li>
          ))}
        </ul>
      ) : null}

      {formOpen ? (
        <form
          aria-label="Write a reply"
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            post()
          }}
        >
          <Textarea
            autoFocus
            aria-label="Reply text"
            aria-invalid={tooLong ? true : undefined}
            placeholder="Post your reply"
            className="min-h-12 text-base"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                post()
              }
            }}
          />
          {message ? (
            <p
              role="alert"
              className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {message}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-3">
            <span
              aria-label="Characters used"
              className={tooLong ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
            >
              {tweetLength(text)}/{TWEET_MAX_LENGTH}
            </span>
            <Button type="submit" disabled={!canPost}>
              Reply
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  )
}
