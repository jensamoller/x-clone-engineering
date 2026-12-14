# Review: XC-6 — Sign in

- **Verdict:** APPROVE
- **Base commit reviewed:** `8dd9624`
- **Change set:** `git diff 8dd9624..HEAD` — one commit, `4e20540` "XC-6: Sign in", 1 file,
  142 insertions.
- **Reviewed:** 2026-12-14, by a separate reviewer subagent that saw only the story, the PRD's
  non-functional requirements, `CLAUDE.md`, the diff and the commit message. It did not run the
  tests or the app. Unattended run (`/implement --epic 1`).

## Blocking

None.

## Non-blocking

1. Whole change set — The diff contains only `src/frontend/e2e/xc-6.spec.ts`; no application
   code changed. Whether the sign-in screen reuses `components/ui/` primitives, keeps API calls
   in `src/queries/`, avoids a hard-coded API origin, and works at phone width (NF2) cannot be
   judged from these inputs. The spec itself uses only relative `/api/...` paths and edits no
   generated files.
2. `src/frontend/e2e/xc-6.spec.ts:26` — Each test signs up a new throwaway account on the shared
   API (3 per run, per project, so 6 for `verify` plus `evidence`) and never removes it. This
   keeps the saved sign-in untouched and handles no real password, but `CLAUDE.md`'s workshop
   note says to use your own account, so a person should confirm this is acceptable on the
   shared API.
3. `src/frontend/e2e/xc-6.spec.ts:129` — The alert from the wrong-password attempt may still be
   on screen with the same text, so this assertion can pass on the stale message. The 401, URL
   and session checks still hold; asserting the alert is gone or re-rendered between the two
   attempts would make the wrong-email case prove its own message.
4. `src/frontend/e2e/xc-6.spec.ts:13` — The message "Incorrect email or password." is identical
   for a wrong email and a wrong password, which avoids revealing which accounts exist. No
   change needed.
5. Safety — No secrets (passwords are random per run), no debug leftovers, no skipped or
   weakened tests, no existing spec touched. **Sign out** is never clicked, only asserted
   visible, and the spec runs in an empty `storageState`, so the saved session is not at risk.

## Criteria → tests

| Criterion | Test | Result |
|---|---|---|
| AC1: I can sign in by entering my email and password. | `AC1: sign in with my email and password` | ok — starts signed out, the sign-in call returns 200, the Sign out control is visible, the session email matches the account |
| AC2: After signing in, I am taken to the home timeline. | `AC2: after signing in, taken to the home timeline` | ok — URL is `/`, the "Home" heading is visible, `/api/timeline` returns 200, still there after a reload |
| AC3: If my email or password is wrong, I see a clear message and stay signed out. | `AC3: wrong email or password shows a clear message, and I stay signed out` | ok — covers a wrong password and an unknown email; each checks the alert text, the 401, staying on `/sign-in` and a null session, then that `/` redirects back to sign-in (see finding 3) |
