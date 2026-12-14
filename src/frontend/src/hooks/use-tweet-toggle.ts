import { useRef } from "react"
import { useQueryClient, type MutationOptions } from "@tanstack/react-query"
import { toast } from "sonner"

import { timelineQueryOptions, type Tweet } from "@/queries/timeline"
import { updateTweet } from "@/queries/tweets"

interface TweetToggle {
  /** The tweet's on/off field this toggle changes, and the count that goes with it. */
  flag: "likedByMe" | "retweetedByMe"
  count: "likeCount" | "retweetCount"
  /** Saves the new state and returns the tweet's new count. */
  mutation: MutationOptions<number, Error, { id: string; on: boolean }>
  failedMessage: string
}

interface ToggleState {
  /** What the API last confirmed, or the tweet as it was before the first tap. */
  saved: { on: boolean; count: number }
  /** What the person wants, after their latest tap. */
  wanted: boolean
  saving: boolean
}

/**
 * A one-tap, on/off action on a tweet (a like, a retweet) that feels instant: every tap shows
 * on the timeline at once, and is saved in the background.
 *
 * Taps on one tweet are saved one at a time, and only the latest matters: tapping three times
 * while the first save is still on its way sends one more call at most, never calls that could
 * arrive out of order. If a save fails, the tweet goes back to what the API last confirmed and
 * a message says so.
 */
export function useTweetToggle({ flag, count, mutation, failedMessage }: TweetToggle) {
  const queryClient = useQueryClient()
  const states = useRef(new Map<string, ToggleState>())

  const show = (id: string, on: boolean, total: number) => {
    queryClient.setQueryData(timelineQueryOptions.queryKey, (timeline) =>
      timeline
        ? updateTweet(timeline, id, (tweet) => ({ ...tweet, [flag]: on, [count]: total }))
        : timeline
    )
  }

  const save = async (id: string, state: ToggleState) => {
    state.saving = true
    while (state.wanted !== state.saved.on) {
      const on = state.wanted
      try {
        // Run through the mutation cache, not useMutation: one hook serves every tweet on the
        // timeline, and this loop decides when each tweet's next call may start.
        const total = await queryClient
          .getMutationCache()
          .build(queryClient, mutation)
          .execute({ id, on })
        state.saved = { on, count: total }
      } catch {
        // Nothing to report if the person has already tapped back to what was saved.
        if (state.wanted !== state.saved.on) toast.error(failedMessage)
        state.wanted = state.saved.on
      }
    }
    states.current.delete(id)
    show(id, state.saved.on, state.saved.count)
  }

  return (tweet: Tweet) => {
    let state = states.current.get(tweet.id)
    if (!state) {
      state = {
        saved: { on: tweet[flag], count: tweet[count] },
        wanted: tweet[flag],
        saving: false,
      }
      states.current.set(tweet.id, state)
    }

    state.wanted = !state.wanted
    const change = state.wanted === state.saved.on ? 0 : state.wanted ? 1 : -1
    show(tweet.id, state.wanted, Math.max(0, state.saved.count + change))

    if (!state.saving) void save(tweet.id, state)
  }
}
