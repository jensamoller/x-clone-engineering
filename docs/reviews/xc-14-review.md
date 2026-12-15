# Review: XC-14 — Use the app on desktop and mobile browsers

- **Verdict:** APPROVE
- **Base commit reviewed:** `fdd7734`
- **Change set:** `git diff fdd7734..HEAD -- src/frontend` — one commit, `6922ec9` "XC-14: Use the
  app on desktop and mobile browsers", 5 files.
- **Reviewed:** 2026-12-15, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements and out-of-scope list, `CLAUDE.md`, the diff, the commit message
  and the whole of `src/frontend/e2e/xc-14.spec.ts`. It did not run the tests or the app.
  Unattended run (`/implement --epic 4`). First review, not a rework.
- **Confirmed for the reviewer:**
  - Finding 2: a new account's first timeline page did hold only its own two tweets in every
    run of this spec today (5 runs), so `toHaveCount(2 + 12)` holds against the shared API as
    it is. The finding stands as a sturdiness point.
  - Finding 4: `./throwaway.ts` signs an account up through the API and hands back its saved
    session; it does not give the email and password, which AC1 needs to sign up and sign in
    through the screens.
  - Finding 5: no screen or component under `src/frontend/src` uses `@xbot` today (only
    `lib/xbot.ts` and the Vite plugin mention it), and no story on the board covers it, so there
    is no such action on screen for AC1 to exercise.

## Blocking

None.

## Non-blocking

1. `src/frontend/e2e/xc-14.spec.ts:360-368` — The desktop half of AC1 runs in a second context
   with plain `test.step`, so the evidence video shows only the phone half and then one static
   caption. The assertions are real, but QA and the person accepting have no video of the
   desktop pass. Consider recording that context, or say so in the QA comment.
2. `src/frontend/e2e/xc-14.spec.ts:194,203` — `toHaveCount(2 + 12)` assumes a new account's
   first timeline page holds only its own two tweets. The PRD's Out of Scope list says
   "everyone sees the same timeline". If the shared API ever returns other people's tweets, AC1
   fails for reasons unrelated to the story. A count relative to the real page would be
   sturdier.
3. `src/frontend/e2e/xc-14.spec.ts:177-207` — "Older tweets load by themselves" is answered by
   the test itself (`page.route`). It proves the app asks for and renders the next page on both
   devices, not that the real API pages. Acceptable for this story, but the caption could say
   the older tweets are the test's own.
4. `src/frontend/e2e/xc-14.spec.ts:44-48` — The spec defines its own `newAccount` although its
   header comment points to `./throwaway.ts`. If that helper already makes throwaway accounts,
   reuse it.
5. `src/frontend/e2e/xc-14.spec.ts:87-242` — "All the app's screens and actions" does not
   include the `@xbot` mention flow described in `CLAUDE.md`. If that flow is in the app today,
   it is the one action AC1 does not exercise on either device.
6. `src/frontend/e2e/xc-14.spec.ts:283` — `visualViewport.scale` is always 1 in emulation, so
   the `zoom: 1` check proves little. The real no-zoom checks are `layoutWidth`,
   `fieldsThatZoom` and `sidewaysScroll`, which are fine.
7. `src/frontend/src/routes/_app.tsx:45` — From `sm` (640px) up, the full "Sign out (name)"
   text returns next to the mode switch, which now shows full labels. With a very long name
   the header may overflow between about 640 and 780px. That range is untested (only 320, 412
   and 1280 are). Not a regression: the full text showed at every width before.

## Criteria → tests

- AC1 → `AC1: all the app's screens and actions work in desktop and mobile browsers` — ok.
  Sign-in redirect, sign-up, post, post with image, like and unlike, retweet and undo, reply,
  scrolling to older tweets, mode switch, not-found page, sign out and sign in again; once as a
  Pixel 7 with touch and once as Desktop Chrome at 1280×720, each action checked against the
  API status and the screen. "Mobile browser" means emulated mobile Chrome only, acceptable
  because NF2's browser list is "Not known yet".
- AC2 → `AC2: on a phone-sized screen, nothing is cut off and I can use it without zooming` —
  ok. 412 and 320px wide, with a long name, an unbroken long word, an image, a reply, an error
  message and dark mode; home, not-found, sign-in and sign-up with their error states. Layout
  width equals device width, no sideways scroll, nothing past the edges or clipped, text at
  least 12px, tap targets at least 24px, fields at least 16px, every control fully on screen
  once scrolled to.

## Other checks (from the diff only)

- **Scope:** layout only (`theme-switcher.tsx`, `ui/input.tsx`, `_app.tsx`, `_auth.tsx`).
  Nothing from the Out of Scope list, no backend work (NF5). NF4 untouched, and AC1 asserts the
  signed-out redirect.
- **Conventions:** the `ui/` primitive is edited in place, no new API calls, no hard-coded
  origin, no generated files edited.
- **Safety:** no secrets or debug leftovers, no tests skipped or weakened. Passwords are random
  per run. Sign out is tapped only on throwaway sessions, and the spec starts from an empty
  `storageState`, so the saved sign-in is not touched.
- **Accessibility:** the sign-out button keeps its accessible name through `sr-only`.
