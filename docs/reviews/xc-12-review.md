# Review: XC-12 — Reply to a tweet inline

- **Verdict:** APPROVE
- **Base commit reviewed:** `4a4093b`
- **Change set:** `git diff 4a4093b..HEAD` — one commit, `1360533` "XC-12: Reply to a tweet
  inline", 8 files.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app. Unattended run (`/implement --epic 3`).
- **Confirmed for the reviewer:** the person's agreement to the throwaway account covers this
  spec (the PO comment of 2026-12-14 on XC-12); `pnpm exec tsc -b` and `pnpm lint` pass at this
  commit; `TweetCard` is rendered in one place only, the timeline.
- **On finding 1:** the reviewer assumed a `staleTime` of 0, which it could not see. The app's
  QueryClient sets 5 minutes (`src/main.tsx`), so the replies query does not refetch the moment
  it is enabled with the optimistic reply already in the cache. The suggestion still makes the
  code safer.

## Blocking

None.

## Non-blocking

1. `src/frontend/src/components/tweet-replies.tsx:37, 57-84` — The first reply to a tweet with
   no replies can flicker: the optimistic `countReplies(1)` enables the replies query, and its
   GET can come back before the POST is stored, overwriting the pending reply until the
   `onSettled` refetch. Assumes the default `staleTime` of 0 (see above). Suggest having
   `onSuccess` append the reply when the pending item is no longer in the list.
2. `src/frontend/src/components/tweet-replies.tsx:59` — With no session in the cache the post
   still goes out, but nothing is added and the count is not raised, so for a tweet with 0
   replies the posted reply does not show until a reload. Unlikely under `_app`; a
   `countReplies(1)` in `onSuccess` for this path would cover it.
3. `src/frontend/src/components/tweet-replies.tsx:37` — Every timeline tweet with
   `replyCount > 0` makes its own `GET /api/tweets/:id/replies` on render. Acceptable for the
   story as written, but worth knowing for long timelines (NF7 targets are "Not known yet").
4. `src/frontend/src/queries/tweets.ts:56-66` — `fetchReplies` reads only `items`. If the
   endpoint is paginated, replies past the first page would never show. Cannot be judged from
   the inputs.
5. `src/frontend/src/components/tweet-card.tsx:36` — The bottom border moved from the
   `<article>` to the timeline wrapper. Any other place that renders `TweetCard` loses its
   separator (there is none, see above).
6. `src/frontend/src/components/tweet-card.tsx:65-76` — The Reply button renders enabled even
   when no `onToggleReply` is passed, so it would do nothing there.
7. `src/frontend/e2e/xc-12.spec.ts:8` — The spec runs as a throwaway account, while `CLAUDE.md`
   says e2e runs signed in as the person; the helper with the agreement is not in this diff
   (confirmed, see above).
8. `src/frontend/e2e/xc-12.spec.ts:81` — The AC2 test name drops "in the timeline" from the
   criterion text. Cosmetic.
9. `src/frontend/src/components/tweet-replies.tsx` — No Vitest coverage for the failure path
   (roll back the optimistic reply, restore the text, show the message). Not required by the
   story.
10. Other checks that passed: NF4 (under `_app`), NF5 (existing endpoints, no new backend),
    NF2/NF3 (wrapping layout, theme tokens), `Button`/`Textarea` reuse, API calls in
    `src/queries/tweets.ts` with `credentials: "include"`, no hard-coded origin, no generated
    file edited, no secrets or debug leftovers, no test skipped or weakened, no Sign out click.

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: I can write a reply to a tweet from the timeline. | `AC1: I can write a reply to a tweet from the timeline` | ok — opens the box on the timeline with the URL unchanged, posts, and checks the 201, `parentTweetId` in the request, the reply under the tweet, the count going 0 → 1, and the API's replies list and `replyCount` |
| AC2: Replies appear directly under that tweet in the timeline, without opening a separate page. | `AC2: replies appear directly under that tweet, without opening a separate page` | ok — the reply sits between its tweet and the next one, the other tweet has none, two replies in order, no main-frame navigation, replies show after a reload without a tap, a reply is not a timeline article of its own |
| AC3: I cannot post an empty reply. | `AC3: I cannot post an empty reply` | ok — Reply is disabled for empty and whitespace-only text, Ctrl/Meta+Enter sends nothing, UI and API still show 0 replies, the button enables once a letter is typed |
