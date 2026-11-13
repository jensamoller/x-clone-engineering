# X clone design kit

The app's look for mockups, in plain CSS, so a screen can be drawn before any code exists — by
`/design`, in Claude Code or in the Claude app. The same files are in every track; change them in
all of them together (the master copy is in `x-clone-program/tools/design/`).

- `x-clone-kit.css` — colours (the app's light, dim and dark themes), layout and components.
- `screen-template.html` — a starter screen: nav rail, main column, sidebar.

A mockup is one HTML file per screen in `docs/designs/<KEY>/`, linking
`../../../design/x-clone-kit.css`. Leave `data-theme` off `<html>`: the screen then follows the
system's light or dark mode, so one file gives both pictures. Use realistic content, never lorem
ipsum. Icons are small inline SVGs with `stroke="currentColor"` inside `.xc-icon`.

| Area | Classes |
|---|---|
| Layout (full app) | `xc-app` › `xc-nav` (`xc-nav-items`, `xc-logo`, `xc-nav-item` [`active`], `xc-label`, `xc-nav-footer`) · `xc-main` (`xc-header`, `xc-back`, `xc-sub`) · `xc-aside` — the large codebase's app |
| Layout (v1) | `xc-page` › `xc-topbar` (`xc-brand`) · `xc-column` · `xc-hide-phone` · `xc-long` / `xc-short` (a label and its phone version) — the engineering starter's app: a top bar over one column |
| v1 parts | `xc-segmented` (Light / Dim / Dark, `on`) · `xc-auth-card` · `xc-alert` [`info`] · `xc-composer`, `xc-composer-tools`, `xc-counter` [`over`] · `xc-replies` |
| Lists | `xc-tweet` (`xc-tweet-body`, `xc-byline`, `xc-name`, `xc-handle`, `xc-text`, `xc-media`, `xc-actions` with `on-like`/`on-retweet`) · `xc-row` [`unread`] · `xc-tabs`/`xc-tab` [`active`] |
| Controls | `xc-btn` [`lg`, `outline`, `dark`, `ghost`, `danger`, `disabled`] · `xc-field`, `xc-label`, `xc-input` [`focus`, `invalid`], `xc-textarea`, `xc-hint`, `xc-error` |
| Bits | `xc-avatar` [`sm`, `lg`, `bot`] · `xc-count` · `xc-pill` · `xc-card` · `xc-icon` [`sm`] · `xc-divider` |
| States | `xc-empty` · `xc-banner` · `xc-toast` · `xc-skeleton` · `xc-spinner` |
| Helpers | `xc-stack` · `xc-inline` · `xc-grow` · `xc-truncate` · `xc-pad` · `xc-center` › `xc-panel` (sign-in style pages) |
| Designer only | `xc-note` (an annotation) · `xc-frames` › `xc-frame` [`phone`] with an `xc-frame-label` (states side by side) |

Draw in the layout of the app you're designing for: `xc-page` with a top bar while the app is
the small v1 (no nav rail exists yet), `xc-app` with the nav rail once it has one. A `data-theme`
on any element (a frame, say) themes just that part: handy to show light and dark side by side.

Below 1260px the rail shows icons only; below 1000px the sidebar goes; below 700px the rail
becomes a bottom tab bar, as in the app.
