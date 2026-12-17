"use client"

import * as React from "react"
import { cn } from "cn"
import { Switch as SwitchPrimitive } from "radix-ui"

/**
 * ADR-273: nút gạt kiểu "nét path vẽ lại". Radix lo hành vi/ARIA (button role=switch, data-state);
 * hình dạng + animation ở styles/toggles.css. `size`: md (mặc định, thay h-5 w-9 cũ) | sm (bảng/hàng nhỏ).
 * Switch là một <button> nên `id` + <label htmlFor> hoạt động trực tiếp, không cần cặp input/label với useId.
 */
function Switch({
  className,
  size = "md",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & { size?: "sm" | "md" }) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn("wh-switch peer", className)}
      {...props}
    >
      <svg viewBox="0 0 212.4992 84.4688" overflow="visible" aria-hidden="true" focusable="false">
        <path
          pathLength={360}
          fill="none"
          stroke="currentColor"
          d="M 42.2496 0 A 42.24 42.24 90 0 0 0 42.2496 A 42.24 42.24 90 0 0 42.2496 84.4688 A 42.24 42.24 90 0 0 84.4992 42.2496 A 42.24 42.24 90 0 0 42.2496 0 A 42.24 42.24 90 0 0 0 42.2496 A 42.24 42.24 90 0 0 42.2496 84.4688 L 170.2496 84.4688 A 42.24 42.24 90 0 0 212.4992 42.2496 A 42.24 42.24 90 0 0 170.2496 0 A 42.24 42.24 90 0 0 128 42.2496 A 42.24 42.24 90 0 0 170.2496 84.4688 A 42.24 42.24 90 0 0 212.4992 42.2496 A 42.24 42.24 90 0 0 170.2496 0 L 42.2496 0"
        />
      </svg>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
