# Review: XC-13 — Switch between light and dark mode

## Rework review, 2026-12-15 (second review)

- **Combined verdict:** APPROVE
- **Code reviewer:** APPROVE, nothing blocking.
- **Accessibility reviewer:** APPROVE, nothing blocking.
- **Answers the send-back:** the product owner's push-back of 2026-12-15 15:29, "Review
  Accessibility" (after the story had been accepted).
- **Base commit reviewed:** `6922ec9`
- **Change set:** `git diff 6922ec9..HEAD` — one commit, `4b7f6fa` "XC-13: Switch between light
  and dark mode" (the rework), 6 files.
- **Reviewed by:** two separate reviewer subagents, side by side, neither seeing the other's
  answer. Each saw only the story, the PRD's non-functional requirements and out-of-scope list,
  `CLAUDE.md`, the diff, the commit message, the whole of `src/frontend/e2e/xc-13.spec.ts` and
  the send-back comment. Neither ran the tests or the app. Unattended run (`/implement XC-13`).
- **Send-back point:** both reviewers find it fixed in the code (`button.tsx`, `input.tsx`,
  `textarea.tsx`, `toggle-group.tsx`, `index.css`), not by easing a test. The spec diff only
  adds checks; nothing is removed, skipped or loosened.

### Blocking

None, from either reviewer.

### Non-blocking

Both reviewers:

1. (code, accessibility) `src/frontend/src/components/ui/textarea.tsx:13` — The tweet and reply
   boxes show focus only as a 1px line under the text. It passes the 3:1 contrast check and
   WCAG 2.4.7, but it is the weakest mark in the set; 2px (`border-b-2`) would match the other
   controls.
2. (code, accessibility) `src/frontend/src/components/ui/button.tsx:8` —
   `aria-invalid:ring-destructive/20` and the new `focus-visible:ring-ring` both set the ring
   colour, so a focused invalid button gets whichever the stylesheet orders last, possibly the
   faint one. `input.tsx:15-17` solved this explicitly; no button uses `aria-invalid` today.
3. (code, accessibility) `src/frontend/src/components/ui/toggle-group.tsx:10`, `button.tsx:8` —
   The ring's offset colour is fixed (`ring-offset-card`, `ring-offset-background`). On a
   surface of another colour the gap shows as a mismatched band. Cosmetic: the ring itself
   stays visible.

Accessibility reviewer:

4. (accessibility) `button.tsx:8`, `toggle-group.tsx:10`, `input.tsx:12`, `textarea.tsx:10` —
   `outline-none` (left alone by the diff) is `outline-style: none` in Tailwind v4, and the
   replacement rings are box shadows, which Windows forced-colours mode removes. Those users
   get no focus mark; `outline-hidden` keeps one for them.
5. (accessibility) `src/frontend/src/index.css:93` — Links rely on the browser's default
   `:focus-visible` outline, with only its colour set. Fine in Chromium, where the spec runs;
   nothing guarantees the style or width in other browsers.
6. (accessibility) `src/frontend/e2e/xc-13.spec.ts:493-503` — The name and focus check runs
   before the failed-like message appears, so the toast and any close button it has are never
   checked for a name or a focus mark.
7. (accessibility) `src/frontend/e2e/xc-13.spec.ts:299-310` — The focus walk measures only the
   one mode option that Tab lands on; the other two are reached by arrow keys but their rings
   are not measured (same class, so low risk). Only Enter is tried, not Space, the usual key
   for a radio.
8. (accessibility) `src/frontend/e2e/xc-13.spec.ts:317-341` — `withoutAName` counts text inside
   `aria-hidden` children as a name, and does not check that icons inside named buttons are
   `aria-hidden="true"`.
9. (accessibility) `src/frontend/e2e/xc-13.spec.ts:285` — `startAtTheTop` clicks blind at
   (1,1). If a control ever sits in that corner the click activates it; a way to reset the
   focus that cannot activate anything would be safer.
10. (accessibility) `src/frontend/e2e/xc-13.spec.ts:501` — `[data-sonner-toast]` is a CSS
    selector. Acceptable: the message is found by its visible text first, and the selector
    only waits for the fade-in.

Code reviewer:

11. (code) `src/frontend/e2e/xc-13.spec.ts:409-436` — The focus check reads computed styles,
    not pixels, so a ring clipped by an `overflow: hidden` parent or covered by a neighbour
    would still pass. The evidence video is the only check that the new ring is fully drawn
    everywhere.
12. (code) `src/frontend/e2e/xc-13.spec.ts:357, 411` — A control that isn't in the "at rest"
    snapshot (rendered after it was taken) has no resting values, so every resting border
    counts as a focus mark. Treat a missing snapshot as a failure instead.
13. (code) `src/frontend/e2e/xc-13.spec.ts:462` — "Review Accessibility" names no specific
    points, and NF8 is "Not known yet". The rework covers keyboard use, names and focus
    visibility, on top of the existing contrast check. It does not check that the like-failure
    message is announced (live region), reduced motion, or touch-target size. The product
    owner should confirm that scope at acceptance.

### Criteria → tests (both reviewers agree)

- AC1 → `AC1: I can choose between light mode and dark mode` — ok. Mouse and keyboard-only, the
  radio group's and options' names and checked state, wins over the device setting, signed-in
  and signed-out screens.
- AC2 → `AC2: every screen looks polished in both modes, with text and images easy to read` —
  ok. Home, writing, error message, not-found, sign-in, sign-up, in both modes: WCAG AA contrast
  of text, icons and fields, image undimmed, and now a name for every control plus a focus
  contrast of at least 3 on every Tab stop.
- AC3 → `AC3: the app remembers my choice the next time I open it` — ok. Reload, new browser
  context, mode present from the first paint, signed-out screen too.

---

## First review, 2026-12-15

- **Verdict:** APPROVE
- **Base commit reviewed:** `aaf72d7`
- **Change set:** `git diff aaf72d7..HEAD` — one commit, `fdd7734` "XC-13: Switch between light
  and dark mode", 9 files.
- **Reviewed:** 2026-12-15, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements and out-of-scope list, `CLAUDE.md`, the diff, the commit message
  and the whole of `src/frontend/e2e/xc-13.spec.ts`. It did not run the tests or the app.
  Unattended run (`/implement --epic 4`).
- **First review, not a rework.** The ticket has two `Started` comments, both from `aaf72d7`:
  the first build stopped when the saved sign-in expired, and no review or QA sent it back.
- **Confirmed for the reviewer, on finding 2:** no file under `src/frontend/src` uses a solid
  `bg-destructive`. The destructive button variant draws `text-destructive` on
  `bg-destructive/10` (20% in dark), so the lighter red in dim and dark has no white text on it.

## Blocking

None.

## Non-blocking

1. `src/frontend/src/index.css:10` — The comment says the spec measures the contrast of "each
   pair below", but the spec only runs in light and dark. The dim values changed at lines 43–46
   (accent-foreground, destructive, like, retweet) are not measured by any test. Either narrow
   the comment to light and dark, or measure dim too.
2. `src/frontend/src/index.css:44` — `--destructive` is now a light red (`#ff7a7f`) in dim and
   dark. That suits destructive text, but a `components/ui` primitive that draws white text on
   `bg-destructive` would be low-contrast there. No screen in the spec shows such a control.
   (See "Confirmed for the reviewer" above: there is none today.)
3. `src/frontend/src/index.css:18` — `dark:` now follows the chosen mode, which changes every
   existing `dark:` class in the `components/ui/` primitives at once. AC2 covers the resting,
   typing, error and toast states with the device set to the opposite mode; hover and focus
   states are not measured.
4. `src/frontend/e2e/xc-13.spec.ts:68` — AC2 answers the timeline, replies and like from the
   test itself, not the shared API. Acceptable here (the content is the same every run, and
   nothing is written to the API) and the header comment says so, but the real API response
   shape is not exercised by this spec.
5. `src/frontend/e2e/xc-13.spec.ts:354` — The signed-out screens are reached with
   `clearCookies()` on the test's own context, not the fresh context `CLAUDE.md` describes.
   Nobody is signed out on the server and Sign out is never clicked, so the rule's purpose is
   kept.
6. `src/frontend/index.html:12` — The storage key `"theme"` and the allowed values are repeated
   from `stores/theme.ts`; only a comment keeps them in step. Fine for now.

## Criteria → tests

- AC1 → `AC1: I can choose between light mode and dark mode` — ok. Both options present; each
  choice changes the attribute, the switch state, the measured page and text colours and
  `color-scheme`; the choice beats the device setting; also on sign-in and sign-up.
- AC2 → `AC2: every screen looks polished in both modes, with text and images easy to read` —
  ok. Home with image, replies, liked and retweeted states, composer and reply box, error
  toast, not-found, sign-in and sign-up (empty, with errors, while typing); WCAG AA contrast for
  all text, icons, field text and placeholders in both modes; image loaded, not dimmed or
  covered.
- AC3 → `AC3: the app remembers my choice the next time I open it` — ok. Both directions after
  leaving and reopening, the mode is set before the body loads, and a new browser context with
  the saved storage is still dark on home, not-found and sign-in.

## Other checks (from the diff only)

- **Scope:** nothing from the PRD's Out of Scope list is touched. Frontend-only, no API calls
  added (NF5). The mode switch on the signed-out screens exposes nothing behind sign-in (NF4).
- **Conventions:** the existing `ThemeSwitcher` is reused in `src/frontend/src/routes/_auth.tsx`,
  no generated file is edited, no hard-coded API origin.
- **Safety:** no secrets, no debug leftovers, no skipped or weakened tests.
  `src/frontend/src/stores/theme.test.ts` is new.
