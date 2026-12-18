
import * as React from "react"
import { cn } from "@/lib/utils"
import { CheckIcon } from "lucide-react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer size-4 shrink-0 rounded-[4px] border border-input shadow-xs transition-shadow outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground dark:bg-input/30 dark:aria-invalid:ring-destructive/40 dark:data-[state=checked]:bg-primary",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none"
      >
        <CheckIcon className="size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }

/**
 * A row's tick box with a hit area as large as a finger (44px), filling its table cell. Clicks on it never open the
 * row.
 */
function RowCheck({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean | "indeterminate"
  onChange: (on: boolean) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-muted/80 has-disabled:cursor-not-allowed has-disabled:hover:bg-transparent",
        className
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <Checkbox className="size-[18px]" checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} aria-label={label} />
    </label>
  )
}

export { RowCheck }
