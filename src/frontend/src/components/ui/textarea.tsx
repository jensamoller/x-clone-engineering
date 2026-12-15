import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex min-h-16 w-full rounded-md border border-transparent bg-transparent px-0 py-1 text-lg text-foreground shadow-none outline-none",
        "placeholder:text-muted-foreground",
        // No box around the text, so the focus shows as a line under it.
        "focus-visible:border-b-ring focus-visible:ring-0",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "resize-none",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
