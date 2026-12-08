# Design: Theming and device support (XC-4)

Screens:
- `themes.html` — Light, dim and dark (XC-13)
- `phone.html` — On a phone (XC-14)

How every screen looks in each theme, and at phone width.

## Light, dim and dark (`themes.html`)
- The top bar's switch (Light / Dim / Dark) changes the whole app at once; the choice is kept for
  next time. The three palettes are the app's own (`design/x-clone-kit.css`).

## On a phone (`phone.html`)
- Under 700px: the top bar shortens, the column fills the width, the composer's image and buttons
  stay reachable with a thumb. Sign in and Sign up already fit.

| Criterion | Screen · state |
|---|---|
| XC-13 AC1 choose light or dark | Themes · switch |
| XC-13 AC2 every screen polished in both | Themes · all three |
| XC-13 AC3 remembered | Themes · note |
| XC-14 AC1 works on desktop and mobile | every screen at both widths |
| XC-14 AC2 nothing cut off, no zooming | On a phone · all three |

## Open questions
- The story says light and dark; the app also has "dim". The design keeps all three.
- Which phone browsers must work (NF2 says Not known yet): the design targets 390px wide.
