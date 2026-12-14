# Review: XC-7 — Keep the app behind sign-in

- **Verdict:** APPROVE
- **Base commit reviewed:** `4e20540`
- **Change set:** `git diff 4e20540..HEAD` — one commit, `1dcc37e` "XC-7: Keep the app behind
  sign-in", 3 files, 153 insertions and 2 deletions.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app. Unattended run (`/implement --epic 1`).

## Blocking

None.

## Non-blocking

1. `src/frontend/e2e/xc-7.spec.ts:103` — AC2 only rules out timeline calls answered `200`, while
   AC1 (line 72) requires no timeline call at all. If the `_app` guard redirects before any
   loader runs, `expect(timelineCalls).toEqual([])` would be the stricter check here too. As
   written it still proves no tweets were loaded, so it is not weak.
2. `src/frontend/src/routes/_app/$.tsx:15` — The signed-in "Page not found" page has no test. No
   criterion asks for one, and the page is a reasonable consequence of putting the catch-all
   under the guard, so this is not scope creep; a small signed-in check would only protect it
   from regressions.
3. `src/frontend/src/routes/_app/$.tsx:21` — The "Back to Home" link is styled by hand. The
   reviewer could not judge from its inputs whether a `components/ui/` primitive already covers
   link styling; reuse it if one does.
4. `src/frontend/src/routes/_app/$.tsx:3` — `@/lib/seo` is imported but is not in the diff. It
   presumably already exists; the reviewer could not confirm from its inputs.
5. `src/frontend/src/routeTree.gen.ts:15` (and the later hunks) — A generated file is changed.
   The changes match what the generator would emit for the new `_app/$` route, with nothing that
   looks hand-written, but regeneration versus a hand edit cannot be confirmed from the diff.
6. `src/frontend/src/routes/_app.tsx` (not in the diff) — The sign-in guard that both criteria
   depend on is existing code from before this change set, so its correctness could not be
   reviewed here; only the tests' expectations of it could. The same goes for the `401` from
   `/api/timeline` (spec line 74), which is existing API behaviour, with no backend change in
   the diff (NF5 holds).
7. NF2/NF3 — The new page is a simple flex column using theme tokens (`text-muted-foreground`,
   `text-primary`), so nothing suggests a phone-width or dark-mode problem; not verifiable
   without running the app.
8. Safety — No secrets, no debug leftovers, no skipped or weakened tests. No earlier spec is
   touched. The spec runs with an empty `storageState` and never clicks Sign out, so the saved
   session is not affected. No hard-coded API origin, and no new API calls in application code.

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: When I am not signed in, I can only see the sign-in and sign-up screens. | `AC1: signed out, I can only see the sign-in and sign-up screens` | ok — confirms the session is null, both screens render, no app header, sign-out or tweets on either, the only links on each screen lead to the other, no timeline call is made, and the timeline API answers 401 |
| AC2: If I open any other page while signed out, I am sent to the sign-in screen. | `AC2: any other page, opened signed out, sends me to the sign-in screen` | ok — covers `/`, `/` with a query string, an unknown one-level path and an unknown nested path; each checks the URL, the sign-in heading and no app on screen, plus browser Back and no tweets loaded |
