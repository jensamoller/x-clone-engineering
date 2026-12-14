# Review: XC-8 — Scroll the home timeline

- **Verdict:** APPROVE
- **Base commit reviewed:** `fbe56a8`
- **Change set:** `git diff fbe56a8..HEAD` — one commit, `ea14bd4` "XC-8: Scroll the home
  timeline", 7 files, 435 insertions and 9 deletions.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app.

## Blocking

None.

## Non-blocking

1. `src/frontend/src/routes/_app/index.tsx:16` — The "Welcome, <name>!" heading and its
   paragraph are replaced by "Home". The reviewer could not read earlier specs, so confirm none
   of them asserts on the welcome text; the full regression suite must be green before this
   moves on.
2. `src/frontend/e2e/xc-8.spec.ts:85` — AC2 asserts the article count equals the first page
   exactly before scrolling. With the 400px rootMargin
   (`src/frontend/src/routes/_app/index.tsx:46`), a first page too short to fill the viewport
   loads page two by itself; the assertion then fails and the wait at line 91 targets a later
   page. Fine with today's data, but it depends on the shared timeline.
3. `src/frontend/e2e/xc-8.spec.ts:45,67,86` — AC1 and AC2 need the timeline to hold more than
   one tweet, more than one author and a second page. They fail loudly rather than skip, which
   is right, but a red run may be a data problem rather than a code one.
4. `src/frontend/e2e/xc-8.spec.ts:166` — The exact "5m" label is computed from a timestamp
   taken at line 139. In the human-paced `evidence` project, about 60 seconds between that line
   and the assertion would turn it into "6m". A margin (for example 5 min 20 s ago) would remove
   the risk.
5. `src/frontend/src/components/tweet-card.tsx:32` — `key={url}` produces duplicate React keys
   if a tweet carries the same media URL twice; an index-based key would avoid it.
6. `src/frontend/src/routes/_app/index.tsx:60` — A failed background refetch with data already
   loaded shows the stale tweets and no message. Acceptable for this story.

## Criteria → tests

- AC1 → "AC1: tweets from all users, newest first" — ok. Order checked against the API response
  and as descending timestamps; more than one author, and a tweet by someone other than the
  signed-in user is visible.
- AC2 → "AC2: more tweets load automatically on scroll, no next-page button" — ok. Scroll only,
  waits for the `cursor` request, older tweets appended in order, no paging button before or
  after.
- AC3 → "AC3: each tweet shows name, handle, time, text and its image" — ok. Every real tweet
  checked for name, handle, time, text and image count; served tweets prove both the with-image
  case, including that the image actually loads, and the no-image case.
- AC4 → "AC4: with no tweets yet, a simple empty message" — ok. Empty timeline served; message
  visible, no articles, no error alert.

## Other checks (from the diff, nothing run)

- **Story:** the code does what the four criteria ask. The loading, error and end-of-timeline
  states are extra but stay within the story.
- **Out of scope:** nothing from the PRD's list is added (no likes, retweets, follow, profile or
  search UI).
- **NF4:** the route stays under `_app/`, so it is behind sign-in.
- **NF5:** it only calls the existing `GET /api/timeline`; no backend work.
- **NF2 / NF3:** the layout wraps and is full-width, and uses theme tokens.
- **Conventions:** the API call is in `src/frontend/src/queries/timeline.ts` as
  `infiniteQueryOptions` with `credentials: "include"` and a relative `/api` path. The `Button`
  primitive is reused, and `routeTree.gen.ts` is not in the diff.
- **Safety:** no secrets, no debug leftovers, no skipped or weakened tests, and no Sign out
  click in the spec.

## Note from outside the review

The reviewer was not told, and so did not weigh, that "from all users" is delivered through
`GET /api/timeline`, which returns only the caller's own tweets plus followed accounts. That
limit and the decision to go ahead are recorded in the ticket's hand-over comment.
