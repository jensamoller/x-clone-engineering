# Review: XC-9 — Post a tweet

- **Verdict:** APPROVE (second review, after the first review's send-back)
- **Base commit reviewed:** `1dcc37e`
- **Change set:** `git diff 1dcc37e..HEAD` — two commits, `2a03ee3` and `4c69c62`, both "XC-9:
  Post a tweet".
- **Reviewed:** 2026-12-14, by a new reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit messages, not the first
  review. It did not run the tests or the app. Unattended run (`/implement XC-9`).
- **The reviewer's condition:** its approval depended on the person's acceptance of the
  throwaway-account exception being on the ticket, which it could not see. It is there: the PO
  comment of 2026-12-14 16:42 on XC-9 ("option 1").

## Blocking

None.

## Non-blocking

1. `src/frontend/e2e/xc-9.spec.ts:7-37` — The spec signs up a throwaway account through
   `/api/auth/sign-up/email` and generates a password, which departs from `CLAUDE.md`. The
   comment says the person accepted this on the XC-9 ticket; the reviewer could not see the
   ticket and asked for that to be confirmed before moving on (confirmed, see above).
2. `src/frontend/e2e/xc-9.spec.ts:15-37` — `throwawayAccount` is module state, so every worker,
   project (`verify` and `evidence`) and retry signs up a new permanent account and leaves
   permanent tweets on the shared API. Worth making sure the person's acceptance covers that
   accumulation.
3. `src/frontend/src/lib/tweet-draft.ts:5-7` — The 280-character, 5 MB and JPEG/PNG/GIF/WebP
   limits are hard-coded as "the API's own", while the story marks them "Not known yet". The
   reviewer could not confirm them from its inputs. Only the forged-PNG upload refusal is
   exercised against the real API; the 280-character boundary and the 5 MB and wrong-type
   refusals are checked client-side only.
4. `src/frontend/src/queries/tweets.ts:42` — Any non-OK answer from `POST /api/tweets` shows
   "Your tweet could not be posted. Try again." If the API's length rule differs from the
   client's, the person gets this generic message instead of a "too long" one. Consider mapping
   a 400 to a length message.
5. `src/frontend/src/lib/tweet-draft.ts:16-18` — `tweetLength` counts UTF-16 units of the
   trimmed text. Whether the API counts the same way (emoji, for example) cannot be judged from
   the inputs.
6. `src/frontend/src/lib/tweet-draft.ts:35-39` — `canPostTweet("", true)` allows a tweet with an
   image and no text. A reasonable reading of AC3, but no end-to-end test covers it, and whether
   the API accepts empty `content` with a media key cannot be judged from the inputs.
7. `src/frontend/src/components/tweet-composer.tsx:64-76` — The optimistic tweet has an id of
   `pending-…`. Whether the tweet card offers actions that would call the API with that id while
   the post is in flight cannot be judged, because the card is not in the diff.
8. `src/frontend/e2e/xc-9.spec.ts:97` — `toHaveCount(0)` on "Loading tweets…" can pass before
   the loading text has appeared. The `before` counts in AC3 and AC4 could then be taken early;
   harmless for a fresh account with an empty timeline, but slightly fragile.
9. Conventions and safety, no findings: API calls live in `src/queries/tweets.ts` as
   `mutationOptions` with `credentials: "include"`; no hard-coded API origin; `Button` and
   `Textarea` are reused; no generated file is edited; no secrets or debug leftovers; no test
   skipped or weakened; no new backend work (NF5); the composer sits under `_app` (NF4).

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: I can type a tweet and post it, with or without one image. | `AC1: type a tweet and post it, with or without one image` | ok — both variants; checks the 201 answer, the card, the image, and persistence after reload |
| AC2: My new tweet appears at the top of my timeline straight away. | `AC2: my new tweet appears at the top of my timeline straight away` | ok — API answer held back; top position before the answer, no duplicate after it, order after reload |
| AC3: I cannot post an empty tweet. | `AC3: I cannot post an empty tweet` | ok — empty and whitespace-only, button disabled, Ctrl/Meta+Enter, no API call, no new tweet |
| AC4: If the tweet is too long or the image is not allowed, I see a clear message. | `AC4: too long, or an image that is not allowed, shows a clear message` | ok — 280/281 boundary, wrong type, too large, API-refused image; exact messages, draft kept, no tweet posted |

---

# First review (superseded): CHANGES NEEDED, commit `2a03ee3`

- **Verdict:** CHANGES NEEDED
- **Base commit reviewed:** `1dcc37e`
- **Change set:** `git diff 1dcc37e..HEAD` — one commit, `2a03ee3` "XC-9: Post a tweet", 7 files,
  769 insertions.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app. Unattended run (`/implement XC-9`).

## Blocking

1. `src/frontend/e2e/xc-9.spec.ts:14-34` — The whole spec runs as a throwaway account that it
   signs up itself through `POST /api/auth/sign-up/email` with a generated password. `CLAUDE.md`
   says the e2e tests run "signed in as the person" from the saved session and "never sign in or
   handle a password yourself". It also leaves at least one new permanent account on the shared
   API per worker, per project (`verify` and `evidence`), per run, and the evidence videos will
   show "XC-9 test account" instead of the person. The reason given in the file's comment
   (tweets cannot be deleted, so they would stay on the person's timeline for good) is sensible,
   but it is an exception to a written project rule and not the change set's to make alone.
   **What must change:** either use the saved sign-in, or get the person's explicit agreement to
   this exception and record it before the story moves on.

## Non-blocking

1. `src/frontend/src/lib/tweet-draft.ts:35-39` — `canPostTweet("", true)` is true, so a tweet
   with an image and no words can be posted. Whether that counts as "an empty tweet" under AC3
   is a question for the product owner. No e2e test covers this path, and the reviewer's inputs
   don't show whether the API accepts empty `content` with a media key.
2. `src/frontend/src/lib/tweet-draft.ts:5-7` — The story marks the length and image limits "Not
   known yet"; the code fixes them at 280 characters, 5 MB and JPEG/PNG/GIF/WebP and says they
   are the API's own. The reviewer could not confirm that from its inputs. Only the API's
   refusal of a fake PNG is exercised against the real API (AC4, last step).
3. `src/frontend/src/components/tweet-composer.tsx:61-62` — `cancelQueries` runs before the
   check for timeline data. If Post is pressed while the first timeline load is still in flight
   and the post then fails, nothing refetches (`onError`, lines 94-106, does not invalidate), so
   the timeline can stay on "Loading tweets…". Invalidating the timeline in `onSettled` when
   there was no `pending` tweet would cover it.
4. `src/frontend/src/components/tweet-composer.tsx:82-91` — If the timeline refetches while the
   post is in flight (window focus, for example), the pending tweet is overwritten and
   `replaceTweet` finds nothing to swap, so the new tweet can be missing until the next refetch.
   Invalidating the timeline in `onSettled` would cover this too.
5. `src/frontend/src/components/tweet-composer.tsx:105` — A server-side message ("The image was
   not accepted…", "Your tweet could not be posted…") stays on screen until the next Post or
   image choice, including after the person removes the image or edits the text.
6. `src/frontend/src/queries/tweets.ts:28` — `keys[0]` is trusted without a check. An upload
   answer with no keys would send `mediaKeys: [undefined]`, serialised as `[null]`.
7. `src/frontend/src/components/tweet-composer.tsx:175-180` — The alert is a hand-styled
   `<p role="alert">`. The reviewer could not tell from its inputs whether `components/ui/`
   already has an alert or form-message primitive to reuse; likewise that `ui/textarea`, the
   `icon-sm` button size and `mutationOptions` exist. A typecheck would settle those.
8. `src/frontend/e2e/xc-9.spec.ts:28` — Sign-up is asserted to return 200 and leave a signed-in
   session with a usable `handle`. The reviewer could not confirm that from its inputs.
9. Conventions otherwise hold: API calls are in `src/queries/tweets.ts` with
   `credentials: "include"` and relative `/api` paths, no generated file is edited, and the
   composer sits under `_app` (NF4). The optimistic insert meets NF1, and only existing
   endpoints are used (NF5). No secrets, debug leftovers, or skipped or weakened tests.

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: I can type a tweet and post it, with or without one image. | `AC1: type a tweet and post it, with or without one image` | ok — 201 from the API for both, card on the timeline, image present and loaded from the API after a reload |
| AC2: My new tweet appears at the top of my timeline straight away. | `AC2: my new tweet appears at the top of my timeline straight away` | ok — first on the timeline while the API answer is held back, exactly once after it answers, still first after a reload |
| AC3: I cannot post an empty tweet. | `AC3: I cannot post an empty tweet` | ok — Post disabled for empty and whitespace-only text, Ctrl/Meta+Enter sends nothing, tweet count unchanged; the image-only case is not covered (see non-blocking 1) |
| AC4: If the tweet is too long or the image is not allowed, I see a clear message. | `AC4: too long, or an image that is not allowed, shows a clear message` | ok — exact messages for too long, wrong type, too large and API-refused; nothing attached, no tweet posted, text kept |
