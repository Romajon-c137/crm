import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-[var(--ui-button-radius)] border border-transparent bg-clip-padding text-[length:var(--ui-label)] font-[number:var(--ui-medium)] whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-[var(--ui-primary)] text-[color:var(--ui-ink)] hover:bg-[var(--ui-hover)] active:bg-[var(--ui-active)] disabled:bg-[var(--ui-disabled)] disabled:opacity-100",
        outline:
          "border-[var(--ui-border)] bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-[var(--ui-error)] text-white hover:brightness-95 active:brightness-90",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-[var(--ui-button)] gap-1.5 px-[var(--ui-inset)]",
        xs: "h-[var(--ui-xs)] gap-1 px-2.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-[var(--ui-sm)] gap-1 px-3 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-[var(--ui-lg)] gap-1.5 px-[var(--ui-inset)]",
        icon: "size-[var(--ui-icon-md)]",
        "icon-xs": "size-[var(--ui-icon-xs)] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-[var(--ui-icon-sm)]",
        "icon-lg": "size-[var(--ui-icon-lg)]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
