"use client"

import * as React from "react"
import { cn } from "cn"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

/**
 * ADR-273: Radix lo hành vi + ARIA (button role=checkbox, data-state checked|unchecked|indeterminate);
 * giao diện (khối chéo trượt tô đầy ô, không dấu tick) ở styles/toggles.css. Truyền `checked="indeterminate"` để khối dừng giữa chừng.
 */
function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn("wh-check peer", className)}
      {...props}
    >
      <span className="wh-check-slide" aria-hidden="true" />
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
