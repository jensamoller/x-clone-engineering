# Design: Accounts and sign-in (XC-1)

Screens:
- `sign-up.html` — Sign up (XC-5, XC-7)
- `sign-in.html` — Sign in (XC-6, XC-7)

Two screens in the v1 layout (no top bar until you're signed in): a centred card, as the starter's
sign-in page already is.

## Sign up (`sign-up.html`)
- Email and password, one primary button. The password hint is visible before any error.
- States: the form; **email already used** (alert above the fields with a link to Sign in, no account
  created); **invalid details** (each field's own message under it, red border).
- Success: signed in and on the home timeline.
- Accessibility: one `h1`; each input has a visible label; errors are `role="alert"` and linked to
  their field; Enter submits.

## Sign in (`sign-in.html`)
- Email and password; the same card. States: the form; **wrong email or password** (one message,
  never saying which); **sent here while signed out** (an info line, "Sign in to continue").
- Success: the home timeline. Every other page redirects here while signed out.

| Criterion | Screen · state |
|---|---|
| XC-5 AC1 create an account | Sign up · form |
| XC-5 AC2 signed in, into the app | Sign up · note (lands on Home) |
| XC-5 AC3 clear message, no account | Sign up · email already used / invalid details |
| XC-6 AC1 sign in | Sign in · form |
| XC-6 AC2 taken to the timeline | Sign in · note |
| XC-6 AC3 wrong details, stay signed out | Sign in · wrong email or password |
| XC-7 AC1 only sign-in and sign-up visible | Sign up, Sign in · notes |
| XC-7 AC2 other pages send you to sign-in | Sign in · sent here while signed out |

## Open questions
- Password rules (NF4 says Not known yet): the design shows "at least 8 characters"; confirm.
- Session length: not shown; nothing to design until it's known.
