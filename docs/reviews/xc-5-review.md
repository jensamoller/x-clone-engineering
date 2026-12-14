# Review: XC-5 — Sign up

- **Verdict:** APPROVE
- **Base commit reviewed:** `4a28057`
- **Change set:** `git diff 4a28057..HEAD` — two commits, both "XC-5: Sign up" (`a822652`, then
  `8f18ba0`, the rework after the QA push-back on AC3), adding `src/frontend/e2e/xc-5.spec.ts`
  (140 lines). No application code changed.
- **Reviewed:** 2026-12-14, second review of this story, by a new reviewer subagent that saw only
  the story, the PRD's non-functional requirements, `CLAUDE.md`, the diff and the commit
  messages. It did not see the first review and did not run the tests.
- **First review:** APPROVE at `a822652`. QA then failed AC3 in the evidence run (a text check
  also matched the evidence caption), which `8f18ba0` fixes.

## Blocking

None.

## Non-blocking

1. `src/frontend/e2e/xc-5.spec.ts:1` — The change set is this one spec file and nothing else.
   The story's behaviour comes from sign-up code that already existed at the base commit and was
   outside the reviewer's inputs, so it could not be checked against the conventions (ui
   primitives, `src/queries`, `credentials: "include"`, no hard-coded origin) or NF2/NF3. The UI
   strings the spec asserts are unverified by the reviewer.
2. `src/frontend/e2e/xc-5.spec.ts:136` — `expect(response.ok()).toBe(false)` would also pass on
   a 500 or a network-level failure. Asserting the API's actual "email taken" status would tie
   "no account is created" to the right cause.
3. `src/frontend/e2e/xc-5.spec.ts:118-122` — The "nothing filled in" step checks only "Email is
   required"; the empty password gets no message assertion. Add one if the form shows it.
4. `src/frontend/e2e/xc-5.spec.ts:13,84` — Each run creates throwaway `xc5-…@example.com`
   accounts on the shared API and never removes them. Inherent to testing sign-up without new
   backend work (NF5), but worth knowing in a shared workshop room. (The reviewer counted four
   per run; it is three: one each in AC1 and AC2, and the pre-existing account in AC3.)
5. `src/frontend/e2e/xc-5.spec.ts:47-51` — AC1 proves the account exists only through the
   sign-up response (200 plus matching email). Acceptable; AC2 independently confirms the
   session belongs to the new email.

## Criteria → tests

- AC1 → "AC1: create an account with an email and a password" — ok.
- AC2 → "AC2: after signing up, signed in and taken into the app" — ok. Checks home URL, Sign
  out button, session email, and persistence after reload.
- AC3 → "AC3: used email or invalid details show a clear message, no account created" — ok.
  Invalid details: exact messages, zero sign-up requests, still signed out. Used email: alert
  text, failed response, stays on `/sign-up`, still signed out.

## Conventions and safety (the spec itself)

- Follows `CLAUDE.md`: one `e2e/xc-5.spec.ts`, one `AC<n>: …` test per criterion, imports from
  `./fixtures`, actions wrapped in `evidence.step`.
- Every test runs in a signed-out context (line 8) and never clicks Sign out, so the saved
  sign-in is untouched.
- No secrets (passwords are random per run), no debug leftovers, no skipped or weakened tests,
  no generated files edited, no hard-coded API origin (relative `/api/...` paths).
- Nothing from the PRD's Out of Scope list, and no backend work.
- The second commit tightens AC3 to exact text matches, which strengthens the test.
