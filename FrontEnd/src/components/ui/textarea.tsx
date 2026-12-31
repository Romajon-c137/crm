import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-20 w-full rounded-[var(--ui-field-radius)] border border-[var(--ui-border)] bg-transparent px-3 py-2.5 text-[length:var(--ui-body)] font-[number:var(--ui-weight)] transition-colors outline-none placeholder:text-muted-foreground focus:border-[var(--ui-focus)] disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-[var(--ui-error)] dark:bg-input/30 dark:disabled:bg-input/80",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
