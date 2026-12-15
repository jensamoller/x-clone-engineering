# Review: XC-10 — Like and unlike a tweet

- **Verdict:** APPROVE (review of the rework after the product owner's push-back)
- **Base commit reviewed:** `c51ccb5`
- **Change set:** `git diff c51ccb5..HEAD` — one commit, `3d17083` "XC-10: Like and unlike a
  tweet", 2 files, the wording of the failed-like message only.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app. Unattended run (`/implement XC-10`).
- **Scope:** the three test bodies are unchanged and outside this diff; they were judged in the
  first review, kept below.

## Blocking

None.

## Non-blocking

1. `src/frontend/e2e/xc-10.spec.ts:10` — The only spec change is the `LIKE_FAILED` constant, now
   "Couldn't save your like. Try again.", which matches the app string exactly. The test bodies
   are outside the diff, so whether AC3 asserts it together with the count rolling back rests on
   the earlier review.
2. `src/frontend/src/routes/_app/index.tsx:43` — Copy-only change to the like toggle's
   `failedMessage`; no convention or non-functional requirement is affected. If the retweet
   message keeps the old "Your … could not be saved" wording, the two may now read
   inconsistently. That is a product-owner question, not a change to make under this story.
3. `src/frontend/e2e/xc-10.spec.ts:8` — The spec runs as a throwaway account, where `CLAUDE.md`
   says e2e runs signed in as the person. Unchanged here, and covered by the person's agreement
   on the ticket.
4. Commit `3d17083` — The subject repeats the story title; a subject naming the copy change
   would be easier to find in the log.
5. Safety — No secrets, no debug leftovers, and no test skipped, deleted or weakened; the
   asserted string was updated in step with the app, not loosened.

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: Tapping like once likes the tweet; tapping again removes my like. | not in this diff | unchanged by the rework; ok in the first review |
| AC2: The like count and the button state update immediately, even on a slow connection. | not in this diff | unchanged by the rework; ok in the first review |
| AC3: If saving my like fails, the count goes back to what it was and I see a message. | `AC3: if saving my like fails, the count goes back and I see a message` | ok for the changed part: the message it checks now matches the app's |

---

# First review: APPROVE, base `4c69c62`, commit `1f8e38a`

- **Verdict:** APPROVE
- **Base commit reviewed:** `4c69c62`
- **Change set:** `git diff 4c69c62..HEAD` — one commit, `1f8e38a` "XC-10: Like and unlike a
  tweet", 9 files.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app. Unattended run (`/implement --epic 3`).
- **The reviewer's condition:** it asked for the person's agreement to the throwaway-account
  exception to be confirmed on the ticket, which it could not see. It is there: the PO comment
  of 2026-12-14 on XC-10.

## Blocking

None.

## Non-blocking

1. `src/frontend/e2e/throwaway.ts:11-14, 44-50` — The spec signs up a new account through the
   API with a generated password on every run, which contradicts `CLAUDE.md`. The comment says
   the person agreed to this exception for XC-10 to XC-12 on the tickets; the reviewer could not
   see them (confirmed, see above). The exception would be better recorded in `CLAUDE.md` by the
   person than only in a code comment.
2. `src/frontend/e2e/throwaway.ts:44-50, 60-66` — Every run leaves one more account and three
   tweets on the shared API. The claim that nobody else sees them cannot be checked from the
   diff.
3. `src/frontend/src/hooks/use-tweet-toggle.ts:78` — The optimistic write does not cancel or
   guard against a timeline fetch already in flight (refetch or next page). If one lands while a
   save is pending, it can briefly show the old state on a slow connection. Line 62 corrects it
   once the save ends, so the final state is right; consider `queryClient.cancelQueries` on the
   timeline key before the first `show`.
4. `src/frontend/src/hooks/use-tweet-toggle.ts:51-54` —
   `getMutationCache().build(queryClient, mutation).execute(…)` is a low-level route into
   TanStack Query rather than `useMutation`. It works, but a one-line comment on why would help
   the next reader.
5. `src/frontend/src/hooks/use-tweet-toggle.ts:56-59` — If the person taps back to the saved
   state while a save is in flight and that save then fails, the error toast still shows
   although nothing they wanted was lost.
6. `src/frontend/src/hooks/use-tweet-toggle.ts:10-11` — The `retweetedByMe` / `retweetCount`
   options, and the XC-11/XC-12 mentions in `throwaway.ts`, anticipate later stories. Small and
   harmless, but not part of XC-10.
7. `src/frontend/src/queries/tweets.ts:56-66` — `saveLike` trusts that the response body has
   `likeCount`. AC1 would catch a mismatch.
8. `src/frontend/src/components/tweet-card.tsx:52-54` — `size="sm"` may be a small tap target at
   phone width (NF2). Worth a look in the QA video.
9. `src/frontend/e2e/xc-10.spec.ts:139` — The fixed 1500 ms delay runs twice, adding about 3 s
   to the fast `verify` run. Acceptable: the point is to see the optimistic state before the
   rollback.
10. Conventions and safety, no findings: the `Button` primitive is reused, the API call is in
    `src/queries/` with `credentials: "include"` and a relative URL, no generated file is
    touched, and there are no secrets, debug leftovers or skipped tests.

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: Tapping like once likes the tweet; tapping again removes my like. | `AC1: tapping like once likes the tweet, tapping again removes my like` | ok — button state and count, the API state, and a reload, for both like and unlike |
| AC2: The like count and the button state update immediately, even on a slow connection. | `AC2: the count and the button update immediately, even on a slow connection` | ok — like calls are held; count and button change while no call has been answered and the API still shows unliked; repeated taps; the final state agrees with the API |
| AC3: If saving my like fails, the count goes back to what it was and I see a message. | `AC3: if saving my like fails, the count goes back and I see a message` | ok — a 500 on like and on unlike; the optimistic state is seen first, then count and button are restored, the message is visible and the API is unchanged |
