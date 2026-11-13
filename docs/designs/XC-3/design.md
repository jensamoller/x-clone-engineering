# Design: Likes, retweets and replies (XC-3)

Screens:
- `like-retweet.html` — Like and retweet (XC-10, XC-11)
- `inline-replies.html` — Reply inline (XC-12)

Interactions on a tweet in the timeline. Nothing opens a new page.

## Like and retweet (`like-retweet.html`)
- Like is a heart with its count, retweet two arrows with theirs. On: filled pink heart; green
  arrows. Each button has `aria-pressed`.
- States: off; **on** (count changes on the tap, before the server answers); **saving failed**
  (back to before, a short message naming what failed).

## Reply inline (`inline-replies.html`)
- The reply count opens the replies under the tweet, indented, oldest first, with a reply box at
  the end ("Replying to @handle"). Reply is disabled while the box is empty.

| Criterion | Screen · state |
|---|---|
| XC-10 AC1 tap to like, tap to unlike | Like and retweet · off / on |
| XC-10 AC2 updates immediately | Like and retweet · on + note |
| XC-10 AC3 failure: back, with a message | Like and retweet · saving failed |
| XC-11 AC1–AC3 | the same three states, for retweet |
| XC-12 AC1 write a reply from the timeline | Reply inline · reply box |
| XC-12 AC2 replies directly under the tweet | Reply inline · replies |
| XC-12 AC3 can't post an empty reply | Reply inline · empty reply |

## Open questions
- Counts above 999: the design shows 512 and 1.2K-style counts would need a rule (the engineering
  track's send-back example asks for "1K"). Not in the criteria yet.
