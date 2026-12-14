import { createFileRoute, Link } from "@tanstack/react-router"

import { seo } from "@/lib/seo"

// Catch-all for every address the app has no page for. It sits under `_app` on purpose: that
// layout's sign-in guard runs first, so a signed-out visitor is sent to the sign-in screen
// instead of seeing anything here, and only a signed-in user gets the "not found" page.
export const Route = createFileRoute("/_app/$")({
  head: () => ({
    meta: seo({ title: "Page not found | X Clone" }),
  }),
  component: NotFoundPage,
})

function NotFoundPage() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        There's nothing at this address.{" "}
        <Link to="/" className="text-primary hover:underline">
          Back to Home
        </Link>
      </p>
    </div>
  )
}
