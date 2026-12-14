import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Cancel01Icon, Image01Icon } from "@hugeicons/core-free-icons"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { sessionQueryOptions } from "@/lib/session"
import {
  canPostTweet,
  IMAGE_TYPES,
  imageProblem,
  TWEET_MAX_LENGTH,
  tweetLength,
  tweetTextProblem,
} from "@/lib/tweet-draft"
import { getDisplayName } from "@/lib/user"
import { timelineQueryOptions, type Tweet } from "@/queries/timeline"
import {
  addTweetAtTop,
  pendingTweetId,
  postTweetMutationOptions,
  removeTweet,
  replaceTweet,
  type NewTweet,
} from "@/queries/tweets"

const TIMELINE_KEY = timelineQueryOptions.queryKey

type Attachment = { file: File; previewUrl: string }

export function TweetComposer() {
  const queryClient = useQueryClient()
  const { data: session } = useQuery(sessionQueryOptions)

  const [text, setText] = useState("")
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // The preview is a local object URL for the chosen file. It is released when the image is
  // changed or removed, and when the composer goes away.
  const attachmentRef = useRef<Attachment | null>(null)
  const attach = (file: File | null) => {
    if (attachmentRef.current) URL.revokeObjectURL(attachmentRef.current.previewUrl)
    attachmentRef.current = file ? { file, previewUrl: URL.createObjectURL(file) } : null
    setAttachment(attachmentRef.current)
  }
  useEffect(
    () => () => {
      if (attachmentRef.current) URL.revokeObjectURL(attachmentRef.current.previewUrl)
    },
    []
  )
  const image = attachment?.file ?? null

  const { mutate, isPending } = useMutation({
    ...postTweetMutationOptions,
    // The tweet goes to the top of the timeline at once, before the API has answered, so
    // posting feels instant on a slow connection too. The composer is cleared the same way.
    onMutate: async (draft: NewTweet) => {
      await queryClient.cancelQueries({ queryKey: TIMELINE_KEY })
      if (!session || !queryClient.getQueryData(TIMELINE_KEY)) return { draft }

      const pending: Tweet = {
        id: pendingTweetId(),
        authorId: session.user.id,
        author: { name: getDisplayName(session.user), handle: session.user.handle },
        content: draft.content.trim(),
        mediaUrls: draft.image ? [URL.createObjectURL(draft.image)] : [],
        createdAt: new Date().toISOString(),
        likeCount: 0,
        retweetCount: 0,
        replyCount: 0,
        likedByMe: false,
        retweetedByMe: false,
      }
      queryClient.setQueryData(TIMELINE_KEY, (timeline) =>
        timeline ? addTweetAtTop(timeline, pending) : timeline
      )
      return { draft, pending }
    },
    onSuccess: (tweet, _draft, context) => {
      const { pending } = context
      if (!pending) return
      queryClient.setQueryData(TIMELINE_KEY, (timeline) =>
        timeline ? replaceTweet(timeline, pending.id, tweet) : timeline
      )
    },
    // Not posted: take the tweet off the timeline again, and give the draft back with the
    // reason, unless the person has already started on something new.
    onError: (error, _draft, context) => {
      if (context?.pending) {
        const { pending } = context
        queryClient.setQueryData(TIMELINE_KEY, (timeline) =>
          timeline ? removeTweet(timeline, pending.id) : timeline
        )
      }
      if (context) {
        setText((current) => current || context.draft.content)
        if (!attachmentRef.current) attach(context.draft.image)
      }
      setProblem(error.message)
    },
    // Posted or not, ask the API for the timeline again. That covers a tweet posted before
    // the first load had finished, and a load that replaced the timeline while it was posting.
    onSettled: (_tweet, _error, _draft, context) => {
      for (const url of context?.pending?.mediaUrls ?? []) URL.revokeObjectURL(url)
      void queryClient.invalidateQueries({ queryKey: TIMELINE_KEY })
    },
  })

  const tooLong = tweetTextProblem(text)
  const message = tooLong ?? problem
  const canPost = canPostTweet(text, image !== null) && !isPending

  const post = () => {
    if (!canPost) return
    mutate({ content: text, image })
    setText("")
    attach(null)
    setProblem(null)
  }

  const chooseImage = (file: File | undefined) => {
    if (!file) return
    const refused = imageProblem(file)
    setProblem(refused)
    if (!refused) attach(file)
  }

  return (
    <form
      aria-label="Write a tweet"
      className="flex flex-col gap-3 border-b border-border pb-4"
      onSubmit={(event) => {
        event.preventDefault()
        post()
      }}
    >
      <Textarea
        aria-label="Tweet text"
        aria-invalid={tooLong ? true : undefined}
        placeholder="What's happening?"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            post()
          }
        }}
      />

      {attachment ? (
        <div className="relative self-start">
          <img
            src={attachment.previewUrl}
            alt="Image to attach"
            className="max-h-64 max-w-full rounded-lg border border-border object-contain"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            aria-label="Remove image"
            className="absolute top-2 right-2"
            onClick={() => attach(null)}
          >
            <HugeiconsIcon icon={Cancel01Icon} />
          </Button>
        </div>
      ) : null}

      {message ? (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          ref={fileInputRef}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          aria-label="Image file"
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => {
            chooseImage(event.target.files?.[0])
            // Cleared, so choosing the same file again is still a change.
            event.target.value = ""
          }}
        />
        <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
          <HugeiconsIcon icon={Image01Icon} />
          {image ? "Change image" : "Add image"}
        </Button>
        <div className="flex items-center gap-3">
          <span
            aria-label="Characters used"
            className={tooLong ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
          >
            {tweetLength(text)}/{TWEET_MAX_LENGTH}
          </span>
          <Button type="submit" disabled={!canPost}>
            Post
          </Button>
        </div>
      </div>
    </form>
  )
}
