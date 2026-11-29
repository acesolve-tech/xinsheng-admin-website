"use client"

import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/** Row of tabs (scrolls sideways on phones). The chosen tab is black, the others outlined. */
export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string; icon?: LucideIcon }[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="tablist" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={cn(
            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
            t.value === value ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted"
          )}
        >
          {t.icon && <t.icon />}
          {t.label}
        </button>
      ))}
    </div>
  )
}
