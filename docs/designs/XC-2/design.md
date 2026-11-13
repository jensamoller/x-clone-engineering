# Design: Home timeline and posting (XC-2)

Screens:
- `home-timeline.html` — Home timeline (XC-8, XC-9)
- `compose.html` — Post a tweet (XC-9)

The v1 layout: a top bar (x-clone, the theme switch, Sign out) over one 600px column. The composer
sits at the top of the home timeline, so posting and reading are one screen.

## Home timeline (`home-timeline.html`)
- Composer, then tweets newest first: avatar, name, @handle · time, text, the image if any, and
  reply / retweet / like counts.
- Infinite scroll: a spinner at the end loads the next page when it scrolls into view.
- States: the list; loading more; **no tweets yet** (a heading and one line).
- Data: the timeline endpoint, page by page. Accessibility: tweets are `article`s; the spinner has
  `role="status"`.

## Post a tweet (`compose.html`)
- A text area, one optional image (with Remove), a counter and Post.
- States: ready (with image); **empty** (Post disabled); **too long** (counter red, message);
  **image not allowed** (message, image stays so it can be removed); **just posted** (at the top
  at once).

| Criterion | Screen · state |
|---|---|
| XC-8 AC1 all users, newest first | Home timeline · list |
| XC-8 AC2 loads more as I scroll | Home timeline · spinner + note |
| XC-8 AC3 name, handle, time, text, image | Home timeline · each tweet |
| XC-8 AC4 empty message | Home timeline · no tweets yet |
| XC-9 AC1 post with or without an image | Post · ready |
| XC-9 AC2 appears at the top straight away | Post · just posted |
| XC-9 AC3 can't post empty | Post · empty |
| XC-9 AC4 clear message, too long / image | Post · too long, image not allowed |

## Open questions
- The PRD leaves the length and image limits open; the design uses the API's: 280 characters, one
  JPEG, PNG, GIF or WebP up to 5 MB. Confirm.
- XC-8 says "from all users", but the API's timeline returns your own tweets and those of people you
  follow. The PO should decide (see the engineering track's notes).
