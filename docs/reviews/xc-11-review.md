# Review: XC-11 — Retweet and undo a retweet

- **Verdict:** APPROVE
- **Base commit reviewed:** `1f8e38a`
- **Change set:** `git diff 1f8e38a..HEAD` — one commit, `4a4093b` "XC-11: Retweet and undo a
  retweet", 6 files.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app. Unattended run (`/implement --epic 3`).
- **The reviewer's two requests to confirm:** the person's agreement to the throwaway account
  covers this story (it does: the PO comment of 2026-12-14 on XC-11), and the XC-10 spec still
  passes after the shared hook changed (it does: the whole suite, 23 tests, passed at this
  commit).

## Blocking

None.

## Non-blocking

1. `src/frontend/e2e/xc-11.spec.ts:8` — The spec runs as `throwawayAccount("xc11")`, not the
   person's saved sign-in that `CLAUDE.md` prescribes. The comment points to `./throwaway.ts`
   for the reason and the agreement, but that file is not in this diff, so the reviewer could
   not judge it (confirmed, see above).
2. `src/frontend/src/hooks/use-tweet-toggle.ts:57-59` — The failure toast is now suppressed when
   the person has already tapped back to the saved state. The hook is shared, so this also
   changes XC-10's like behaviour, and no test in this diff covers it. Reasonable, but consider
   a unit test.
3. `src/frontend/src/hooks/use-tweet-toggle.ts` — The optimistic cache update and rollback are
   outside the diff hunks, so the reviewer could not check them in code. The AC2 and AC3 tests
   exercise them for retweets end to end.
4. `src/frontend/src/queries/tweets.ts:76` — `POST`/`DELETE /api/tweets/:id/retweet` and the
   `{ retweetCount }` response are assumed to be the existing API (NF5). AC1 asserts status 200
   and count 1 against the real API, so a mismatch would show there.
5. `src/frontend/src/components/tweet-card.tsx:55-74` — The retweet button repeats the like
   button's markup almost line for line. Fine for two buttons; no change asked.
6. `src/frontend/e2e/xc-11.spec.ts:137-141` — The AC3 failure is simulated with a fixed 1500 ms
   delay before the 500. Acceptable for evidence pacing, but it adds about 3 s to the `verify`
   run.
7. Conventions, safety and non-functional requirements, no findings: the API call is in
   `src/queries/tweets.ts` as `mutationOptions` with `credentials: "include"` and a relative
   path; the `Button` primitive is reused; no generated file is edited; no secrets, debug
   leftovers or skipped or weakened tests; NF1 is met by the optimistic update, NF3 by the light
   and dark pressed colours, NF4 by the route staying under `_app`.

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: Tapping retweet once retweets the tweet; tapping again undoes it. | `AC1: tapping retweet once retweets the tweet, tapping again undoes it` | ok — button state and count, the API state and persistence after reload, for both retweet and undo |
| AC2: The retweet count and the button state update immediately, even on a slow connection. | `AC2: the count and the button update immediately, even on a slow connection` | ok — retweet calls are held; count and `aria-pressed` change while nothing has been answered and the API still says not retweeted; repeated taps and the final state after release |
| AC3: If saving my retweet fails, the count goes back to what it was and I see a message. | `AC3: if saving my retweet fails, the count goes back and I see a message` | ok — a 500 on POST puts count and button back and shows the message, with the API unchanged; a failed undo is also covered |
